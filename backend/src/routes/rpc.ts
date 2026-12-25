import express, { Router } from "express";
import type { ErrorRequestHandler, Response } from "express";
import rateLimit from "express-rate-limit";
import { config } from "../config/index.js";

// JSON-RPC proxy to the local demo chain, so a browser or phone needs only the
// API's address and the chain itself can stay on loopback.
//
//  * Method allowlist, applied to every item of a batch. Nothing that uses the
//    node's unlocked accounts or its developer controls is on it.
//  * The upstream is config.CHAIN_RPC, validated as loopback at startup. Nothing
//    in a request can change it, and redirects are not followed.
//  * Requests are rebuilt from the checked fields, never forwarded as received.
//  * Fee suggestions are answered as zero. Gas is free on the demo chain, but the
//    node suggests 1 gwei, which a wallet holding no ETH could not pay.
//  * Upstream errors are reduced to code, a short known message and revert data.

export const RPC_METHODS: ReadonlySet<string> = new Set([
  "eth_blockNumber",
  "eth_call",
  "eth_chainId",
  "eth_estimateGas",
  "eth_feeHistory",
  "eth_gasPrice",
  "eth_getBalance",
  "eth_getBlockByHash",
  "eth_getBlockByNumber",
  "eth_getCode",
  "eth_getLogs",
  "eth_getTransactionByHash",
  "eth_getTransactionCount",
  "eth_getTransactionReceipt",
  "eth_maxPriorityFeePerGas",
  "eth_sendRawTransaction",
  "net_version",
]);

export const RPC_MAX_BATCH = 20;
const RPC_BODY_LIMIT = "64kb"; // DemoPlayVoucher calls are well under 1 kB
const UPSTREAM_TIMEOUT_MS = 10_000;

const zeros = (v: unknown): unknown => (Array.isArray(v) ? v.map(zeros) : "0x0");
const FREE_GAS: Record<string, (result: unknown) => unknown> = {
  eth_gasPrice: () => "0x0",
  eth_maxPriorityFeePerGas: () => "0x0",
  eth_feeHistory: (r) => {
    const h = r as { baseFeePerGas?: unknown; reward?: unknown };
    return { ...h, baseFeePerGas: zeros(h.baseFeePerGas ?? []), ...(h.reward ? { reward: zeros(h.reward) } : {}) };
  },
};

type RpcId = string | number | null;
interface RpcError {
  code: number;
  message: string;
  data?: string;
}
interface RpcCall {
  id: RpcId;
  method: string;
  params: unknown[];
}

const fail = (id: RpcId, code: number, message: string, data?: string) => ({
  jsonrpc: "2.0" as const,
  id,
  error: { code, message, ...(data ? { data } : {}) },
});

const isId = (v: unknown): v is RpcId => v === null || typeof v === "string" || (typeof v === "number" && Number.isFinite(v));

/** A checked call, or the error to answer in its place. */
function checkCall(raw: unknown): RpcCall | ReturnType<typeof fail> {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return fail(null, -32600, "Invalid request");
  const { jsonrpc, id, method, params } = raw as Record<string, unknown>;
  if (jsonrpc !== "2.0" || !isId(id) || typeof method !== "string") return fail(isId(id) ? id : null, -32600, "Invalid request");
  if (!RPC_METHODS.has(method)) return fail(id, -32601, "Method not allowed on the demo RPC");
  if (params !== undefined && !Array.isArray(params)) return fail(id, -32602, "params must be an array");
  return { id, method, params: params ?? [] };
}

// Messages a wallet needs to explain a failure. Anything else is replaced: node
// errors can carry file paths, stack traces and account details.
const KNOWN_MESSAGES: [RegExp, string][] = [
  [/nonce too low/i, "nonce too low"],
  [/nonce too high/i, "nonce too high"],
  [/already known|known transaction/i, "already known"],
  [/underpriced/i, "replacement transaction underpriced"],
  [/insufficient funds|doesn't have enough funds/i, "insufficient funds"],
  [/out of gas|gas required exceeds|intrinsic gas/i, "out of gas"],
];
const REVERT_REASON = /reverted with reason string '([\x20-\x7e]{1,120})'/;

export function sanitizeRpcError(raw: unknown): RpcError {
  const e = (typeof raw === "object" && raw !== null ? raw : {}) as { code?: unknown; message?: unknown; data?: unknown };
  const code = Number.isSafeInteger(e.code) ? (e.code as number) : -32603;
  const message = typeof e.message === "string" ? e.message : "";
  // Hardhat nests revert data one level down; geth-style nodes put it in `data`.
  const nested = typeof e.data === "object" && e.data !== null ? (e.data as { data?: unknown }).data : e.data;
  const data = typeof nested === "string" && /^0x[0-9a-fA-F]*$/.test(nested) ? nested : undefined;
  if (/revert/i.test(message)) {
    const reason = REVERT_REASON.exec(message)?.[1];
    return { code, message: reason ? `execution reverted: ${reason}` : "execution reverted", ...(data ? { data } : {}) };
  }
  return { code, message: KNOWN_MESSAGES.find(([re]) => re.test(message))?.[1] ?? "The demo chain rejected the request" };
}

async function callUpstream(calls: RpcCall[]): Promise<Map<number, { result: unknown } | { error: unknown }>> {
  // Our own ids: the reply is matched by position whatever ids the client chose.
  const res = await fetch(config.CHAIN_RPC, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(calls.map((c, i) => ({ jsonrpc: "2.0", id: i + 1, method: c.method, params: c.params }))),
    redirect: "error",
    signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
  });
  const body = (await res.json()) as unknown;
  if (!Array.isArray(body)) throw new Error("upstream did not answer the batch");
  return new Map(body.map((r: { id: number; result?: unknown; error?: unknown }) => [r.id - 1, r.error !== undefined ? { error: r.error } : { result: r.result }]));
}

const router = Router();

router.use(
  rateLimit({
    windowMs: 60_000,
    // Roomy: a wallet polls receipts twice a second and reads five values per voucher.
    max: 1_200,
    skip: () => config.NODE_ENV === "test",
    standardHeaders: true,
    legacyHeaders: false,
    validate: { xForwardedForHeader: false }, // see app.ts: the header is ignored on purpose
    message: fail(null, -32005, "Too many requests"),
  }),
);
router.use(express.json({ limit: RPC_BODY_LIMIT }));

router.post("/", async (req, res) => {
  const body = req.body as unknown;
  const batch = Array.isArray(body);
  const items: unknown[] = batch ? body : [body];
  if (items.length === 0) return void res.status(400).json(fail(null, -32600, "Empty batch"));
  if (items.length > RPC_MAX_BATCH) return void res.status(400).json(fail(null, -32600, `At most ${RPC_MAX_BATCH} calls per batch`));

  const checked = items.map(checkCall);
  const allowed = checked.filter((c): c is RpcCall => !("error" in c));
  let replies: Awaited<ReturnType<typeof callUpstream>> = new Map();
  if (allowed.length > 0) {
    try {
      replies = await callUpstream(allowed);
    } catch (err) {
      console.error("[rpc] upstream request failed", err);
      const down = checked.map((c) => fail(c.id, -32000, "The local demo chain is not reachable"));
      return void res.status(502).json(batch ? down : down[0]);
    }
  }
  const out = checked.map((c) => {
    if ("error" in c) return c;
    const r = replies.get(allowed.indexOf(c));
    if (!r) return fail(c.id, -32603, "The demo chain did not answer this call");
    if ("error" in r) return { jsonrpc: "2.0", id: c.id, error: sanitizeRpcError(r.error) };
    const free = r.result == null ? undefined : FREE_GAS[c.method];
    return { jsonrpc: "2.0", id: c.id, result: free ? free(r.result) : r.result ?? null };
  });
  res.json(batch ? out : out[0]);
});

router.use((_req, res: Response) => void res.status(405).set("Allow", "POST").json(fail(null, -32600, "Use POST")));

const onError: ErrorRequestHandler = (err: { type?: string }, _req, res, _next) => {
  if (err.type === "entity.too.large") return void res.status(413).json(fail(null, -32600, "Request too large"));
  if (err.type === "entity.parse.failed") return void res.status(400).json(fail(null, -32700, "Parse error"));
  console.error("[rpc]", err);
  res.status(500).json(fail(null, -32603, "Internal error"));
};
router.use(onError);

export default router;
