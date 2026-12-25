import type { ChainStatus, Prisma } from "@prisma/client";
import { prisma } from "../db/client.js";
import { DEMO_CHAIN_ID } from "../config/index.js";
import type { ChainReader, VoucherEvent } from "./mintOrchestrator.js";

// Keeps voucher status and ownership in step with the chain.
//
// Events say WHICH vouchers changed; statusOf() on the contract says WHAT their
// status is now. Ownership comes from transfer events in log order. Applying the
// same events twice changes nothing: status is re-read, and an ownership event is
// ignored unless it is newer than the last one applied to that voucher.
//
// The local chain lives in memory, so restarting it creates a different chain on
// which token ids start again at 0. Every voucher therefore belongs to a
// ChainDeployment (genesis hash + contract address). After a reset the old
// vouchers are reported as "chain_reset", never as live or under a stranger's id.

export type ChainHealthCode = "CHAIN_NOT_CONFIGURED" | "CHAIN_UNREACHABLE" | "WRONG_CHAIN" | "CONTRACT_NOT_FOUND" | "SYNC_FAILED";

export interface ChainHealth {
  ok: boolean;
  code: ChainHealthCode | null;
  message: string | null;
  lastSyncAt: string | null;
  lastBlock: number | null;
  /** When this process last saw the chain replaced or rewound. */
  resetDetectedAt: string | null;
}

const MESSAGES: Record<ChainHealthCode, string> = {
  CHAIN_NOT_CONFIGURED: "No local demo chain is configured. Voucher status is not being tracked.",
  CHAIN_UNREACHABLE: "The local demo chain is not reachable. Voucher status may be out of date.",
  WRONG_CHAIN: `The configured RPC is not the local demo chain (${DEMO_CHAIN_ID}).`,
  CONTRACT_NOT_FOUND: "The voucher contract is not deployed on the local demo chain. If the chain was restarted, deploy the contracts again.",
  SYNC_FAILED: "Voucher status could not be updated. The server log has the cause.",
};

const BLOCK_CHUNK = 5_000;
const STATUS: ChainStatus[] = ["NONE", "LIVE", "REDEEMED", "VOIDED", "FROZEN"];

const initialHealth = (): ChainHealth => ({
  ok: false,
  code: "CHAIN_NOT_CONFIGURED",
  message: MESSAGES.CHAIN_NOT_CONFIGURED,
  lastSyncAt: null,
  lastBlock: null,
  resetDetectedAt: null,
});

let health = initialHealth();
let deploymentId: string | null = null;
let running: Promise<ChainHealth> | null = null;

export function chainHealth(): ChainHealth {
  return health;
}

export function currentDeploymentId(): string | null {
  return deploymentId;
}

export function resetChainSyncForTest(): void {
  health = initialHealth();
  deploymentId = null;
}

function unhealthy(code: ChainHealthCode, err?: unknown): ChainHealth {
  if (health.code !== code) console.error(`[ALERT][chain] ${code}: ${MESSAGES[code]}`, err instanceof Error ? err.message : "");
  health = { ...health, ok: false, code, message: MESSAGES[code] };
  return health;
}

/** Bring the database up to the chain head. Never throws; one run at a time. */
export function syncChain(chain: ChainReader): Promise<ChainHealth> {
  running ??= doSync(chain).finally(() => (running = null));
  return running;
}

/** Sync only if the last one is older than maxAgeMs, and wait at most budgetMs for it. */
export async function syncChainIfStale(chain: ChainReader, maxAgeMs: number, budgetMs: number): Promise<void> {
  if (health.ok && health.lastSyncAt && Date.now() - Date.parse(health.lastSyncAt) < maxAgeMs) return;
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<void>((r) => (timer = setTimeout(r, budgetMs)));
  await Promise.race([syncChain(chain), timeout]);
  clearTimeout(timer);
}

async function doSync(chain: ChainReader): Promise<ChainHealth> {
  try {
    const id = await chain.identity();
    if (id.chainId !== DEMO_CHAIN_ID) return unhealthy("WRONG_CHAIN");
    if (!id.hasContract) return unhealthy("CONTRACT_NOT_FOUND");

    const deployment = await selectDeployment(chain, `${id.genesisHash}:${id.contractAddress}`);
    deploymentId = deployment.id;

    const head = await chain.blockNumber();
    let cursor = deployment.lastBlock;
    while (cursor < head) {
      const to = Math.min(cursor + BLOCK_CHUNK, head);
      // Hash first: if the chain is swapped while we read, the next pass sees a mismatch.
      const hash = await chain.blockHash(to);
      if (!hash) throw new Error(`block ${to} disappeared`);
      await applyEvents(chain, deployment.id, await chain.events(cursor + 1, to));
      const moved = await prisma.chainDeployment.updateMany({
        where: { id: deployment.id, lastBlock: cursor },
        data: { lastBlock: to, lastBlockHash: hash },
      });
      if (moved.count !== 1) break; // another instance is ahead of us
      cursor = to;
    }
    health = { ...health, ok: true, code: null, message: null, lastSyncAt: new Date().toISOString(), lastBlock: cursor };
    return health;
  } catch (err) {
    return unhealthy((err as Error)?.name?.startsWith("PrismaClient") ? "SYNC_FAILED" : "CHAIN_UNREACHABLE", err);
  }
}

async function selectDeployment(chain: ChainReader, id: string) {
  const known = await prisma.chainDeployment.findUnique({ where: { id } });
  if (known?.current) {
    if (known.lastBlock < 0) return known;
    const hash = await chain.blockHash(known.lastBlock);
    if (hash === known.lastBlockHash) return known;
    // Same genesis, different history (e.g. evm_revert): replay from the start.
    // Vouchers are detached first; the replayed mint events re-attach survivors.
    noteReset(`history changed at block ${known.lastBlock}`);
    return prisma.$transaction(async (tx) => {
      await requeueInFlight(tx);
      await tx.nFTVoucher.updateMany({ where: { deploymentId: id }, data: { deploymentId: null, eventBlock: -1, eventLogIndex: -1 } });
      return tx.chainDeployment.update({ where: { id }, data: { lastBlock: -1, lastBlockHash: null } });
    });
  }

  return prisma.$transaction(async (tx) => {
    const replaced = await tx.chainDeployment.updateMany({ where: { current: true }, data: { current: false } });
    if (replaced.count > 0) {
      noteReset("a different chain or contract is running; vouchers minted before are no longer on it");
      await requeueInFlight(tx);
    }
    return tx.chainDeployment.upsert({ where: { id }, create: { id }, update: { current: true } });
  });
}

function noteReset(detail: string): void {
  console.error(`[ALERT][chain] CHAIN_RESET: ${detail}`);
  health = { ...health, resetDetectedAt: new Date().toISOString() };
}

// Transactions sent to the old chain are gone, and their nonces mean nothing on
// the new one. Queue the jobs again; the contract's single-use session id still
// prevents a double mint.
async function requeueInFlight(tx: Prisma.TransactionClient): Promise<void> {
  await tx.nFTVoucher.updateMany({
    where: { mintStatus: { in: ["PENDING", "MINTING", "FAILED"] } },
    data: { mintStatus: "PENDING", txHash: null, mintNonce: null, txSentAt: null, nextAttemptAt: new Date() },
  });
  await tx.simulatedPurchase.updateMany({
    where: { commitStatus: { in: ["PENDING", "SENT"] } },
    data: { commitStatus: "PENDING", onChainTxHash: null, commitNonce: null, commitTxHashes: [], commitSentAt: null, commitNextAttemptAt: new Date() },
  });
}

async function applyEvents(chain: ChainReader, deployment: string, events: VoucherEvent[]): Promise<void> {
  const touched = new Set<string>();
  for (const e of [...events].sort((a, b) => a.block - b.block || a.logIndex - b.logIndex)) {
    if (e.kind === "statusRange") {
      const rows = await prisma.nFTVoucher.findMany({ where: { deploymentId: deployment, tokenId: { not: null } }, select: { tokenId: true } });
      for (const { tokenId } of rows) if (Number(tokenId) >= e.from && Number(tokenId) < e.toExclusive) touched.add(tokenId!);
      continue;
    }
    if (e.kind === "minted") await applyMint(deployment, e);
    else if (e.kind === "transfer") await applyOwner(deployment, e, { ownerAddress: e.to, transferredAt: e.at });
    else if (e.kind === "redeemed") await applyOwner(deployment, e, { ownerAddress: e.redeemer, redeemedAt: e.at, redeemTxHash: e.txHash });
    touched.add(e.tokenId);
  }
  for (const tokenId of touched) {
    const chainStatus = STATUS[await chain.statusOf(tokenId)] ?? "NONE";
    await prisma.nFTVoucher.updateMany({ where: { deploymentId: deployment, tokenId }, data: { chainStatus } });
  }
}

async function applyOwner(deployment: string, e: VoucherEvent & { tokenId: string }, data: Prisma.NFTVoucherUpdateManyMutationInput): Promise<void> {
  await prisma.nFTVoucher.updateMany({
    where: {
      deploymentId: deployment,
      tokenId: e.tokenId,
      OR: [{ eventBlock: { lt: e.block } }, { eventBlock: e.block, eventLogIndex: { lt: e.logIndex } }],
    },
    data: { ...data, eventBlock: e.block, eventLogIndex: e.logIndex },
  });
}

// The mint event ties a token id to our voucher. Handling it here, and not only
// in the mint worker, means a transfer or redemption can never be read before the
// voucher knows its token id.
async function applyMint(deployment: string, e: Extract<VoucherEvent, { kind: "minted" }>): Promise<void> {
  const v = await prisma.nFTVoucher.findFirst({ where: { onChainSessionId: e.sessionId }, include: { record: { select: { recordHash: true } } } });
  if (!v) return; // not from this database
  if (v.record?.recordHash !== e.recordHash) {
    console.error("[ALERT][chain] on-chain record hash differs from the stored record", { voucherId: v.id, tokenId: e.tokenId });
  }
  if (v.mintStatus === "FAILED_REFUNDED") {
    console.error("[ALERT][chain] CRITICAL: a refunded voucher is minted on-chain", { voucherId: v.id, tokenId: e.tokenId });
    return;
  }
  await prisma.nFTVoucher.update({
    where: { id: v.id },
    data: { mintStatus: "MINTED", tokenId: e.tokenId, txHash: e.txHash, deploymentId: deployment, lastMintError: null },
  });
  await applyOwner(deployment, e, { ownerAddress: e.to });
}
