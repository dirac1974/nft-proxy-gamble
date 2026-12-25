import type { Prisma } from "@prisma/client";
import { prisma } from "../db/client.js";
import { AppError } from "../middleware/errorHandler.js";
import { chainHealth, syncChainIfStale } from "./chainSync.js";
import { getMinterChain } from "./mintOrchestrator.js";
import { toPublicRecord, type PublicRecord } from "./playRecord.js";

// What a wallet shows for a voucher.
//   pending      cash-out accepted, not minted yet
//   live         minted and held by the viewer
//   transferred  minted and live, but held by someone else now
//   redeemed / voided / frozen   as reported by the contract
//   refunded     could not be minted; the coins went back to the balance
//   chain_reset  minted on a local chain that no longer exists
export type VoucherStatus = "pending" | "live" | "transferred" | "redeemed" | "voided" | "frozen" | "refunded" | "chain_reset";

const INCLUDE = { record: { select: { recordHash: true } } } as const satisfies Prisma.NFTVoucherInclude;
type Row = Prisma.NFTVoucherGetPayload<{ include: typeof INCLUDE }>;

function statusFor(v: Row, viewerAddress: string, deploymentId: string | null): VoucherStatus {
  if (v.mintStatus === "FAILED_REFUNDED") return "refunded";
  if (v.mintStatus !== "MINTED") return "pending";
  if (v.deploymentId !== deploymentId || v.chainStatus === "NONE") return "chain_reset";
  if (v.chainStatus === "REDEEMED") return "redeemed";
  if (v.chainStatus === "VOIDED") return "voided";
  if (v.chainStatus === "FROZEN") return "frozen";
  return v.ownerAddress === null || v.ownerAddress === viewerAddress ? "live" : "transferred";
}

async function currentDeployment(): Promise<string | null> {
  return (await prisma.chainDeployment.findFirst({ where: { current: true }, select: { id: true } }))?.id ?? null;
}

/** Vouchers this user cashed out, plus vouchers other demo wallets sent to them. */
export async function vouchersFor(userId: string, walletAddress: string, id?: string) {
  const chain = getMinterChain();
  if (chain) await syncChainIfStale(chain, 250, 2_000);
  const viewer = walletAddress.toLowerCase();
  const [rows, deployment] = await Promise.all([
    prisma.nFTVoucher.findMany({
      where: { ...(id ? { id } : {}), OR: [{ userId }, { ownerAddress: viewer }] },
      orderBy: { createdAt: "desc" },
      include: INCLUDE,
    }),
    currentDeployment(),
  ]);
  const health = chainHealth();
  return rows.map((v) => {
    const status = statusFor(v, viewer, deployment);
    // Say so when a chain-derived status could not be refreshed.
    const stale = !health.ok && v.mintStatus === "MINTED" && status !== "chain_reset";
    const statusError =
      status === "chain_reset"
        ? { code: "CHAIN_RESET", message: "The local demo chain was reset after this voucher was minted, so the voucher no longer exists on it." }
        : stale
          ? { code: health.code!, message: health.message! }
          : null;
    return {
      id: v.id,
      tokenId: v.tokenId,
      coinBalance: v.coinBalance,
      gameType: v.gameType,
      mintStatus: v.mintStatus,
      txHash: v.txHash,
      createdAt: v.createdAt,
      recordHash: v.record?.recordHash ?? null,
      status,
      statusError,
      owner: v.ownerAddress,
      received: v.userId !== userId,
      transferredAt: v.transferredAt,
      redeemedAt: v.redeemedAt,
      redeemTxHash: v.redeemTxHash,
    };
  });
}

/** Public play record, by token id on the current chain or by record hash. */
export async function findPublicRecord(ref: string): Promise<PublicRecord> {
  if (/^0x[0-9a-fA-F]{64}$/.test(ref)) {
    const row = await prisma.voucherRecord.findUnique({ where: { recordHash: ref.toLowerCase() } });
    if (row) return toPublicRecord(row);
    throw new AppError(404, "No play record has this hash", { code: "RECORD_NOT_FOUND" });
  }
  if (!/^(0|[1-9]\d{0,77})$/.test(ref)) throw new AppError(400, "tokenId must be a whole number");
  const rows = await prisma.nFTVoucher.findMany({
    where: { tokenId: ref, mintStatus: "MINTED" },
    select: { deploymentId: true, record: true },
  });
  const deployment = await currentDeployment();
  const row = rows.find((r) => r.deploymentId === deployment)?.record;
  if (row) return toPublicRecord(row);
  // Token ids restart with the chain. Never answer with another chain's voucher.
  if (rows.length > 0) {
    throw new AppError(410, "The local demo chain was reset. This token id belonged to an earlier chain; look the record up by its hash instead.", {
      code: "CHAIN_RESET",
    });
  }
  throw new AppError(404, "Voucher not found", { code: "RECORD_NOT_FOUND" });
}
