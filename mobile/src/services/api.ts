import { useDemoStore } from "@/stores/demoStore";
import { useUiStore } from "@/stores/uiStore";
import { useWalletStore } from "@/stores/walletStore";
import { verifyAndExtractBalance, type SignedBalanceResponse } from "./balanceVerification";
import type { BaccaratBet, BaccaratHand } from "./baccaratFair";
import type { DerbyBet } from "./derbyFair";
import { withClientSeed } from "./clientSeed";
import { expecting, withCommitment } from "./commitment";
import { rememberBet, type PokerHand, type PokerResult } from "./pokerFair";
import type { Play } from "./videoPoker/engine";

export async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = useWalletStore.getState().jwtToken;
  const res = await fetch(`${useDemoStore.getState().apiBase}${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...options.headers,
    },
  });

  if (!res.ok) {
    // 401 = token rejected by backend (expired, invalidated, or backend's JWT_SECRET rotated).
    // Force-disconnect so the user lands back at the connect screen instead of seeing
    // a cryptic error and a stale "authenticated" state that can't make any API calls.
    // Skip during the auth flow itself (nonce + verify) — those have their own 401 semantics
    // ("nonce expired" doesn't mean the user's session is dead, just that they need a new nonce).
    if (res.status === 401 && !path.startsWith("/auth/")) {
      // Fire-and-forget: don't block the throw on the disconnect promise.
      void useWalletStore.getState().disconnect();
      throw new Error("Session expired. Please sign in again.");
    }
    const body = await res.json().catch(() => ({}));
    const msg = (body as { error?: string }).error ?? `HTTP ${res.status}`;
    // Message unchanged for existing callers; machine-readable fields (e.g. RG
    // `code`/`until`) ride along for screens that need them (see ApiError).
    const { code, until } = body as { code?: unknown; until?: unknown };
    // Licence gates: whatever screen hit them, open the simulated checks.
    if (code === "COMPLIANCE_REQUIRED" || code === "REGION_NOT_LICENSED") useUiStore.getState().openCompliance();
    throw Object.assign(new Error(msg), {
      status: res.status,
      ...(typeof code === "string" ? { code } : {}),
      ...(typeof until === "string" ? { until } : {}),
      body,
    });
  }
  return res.json() as Promise<T>;
}

// Verify a signed balance response and extract the coin balance.
// Throws if signature is invalid or expired — prevents showing untrusted balance.
export function extractVerifiedBalance(response: SignedBalanceResponse): number {
  const balance = verifyAndExtractBalance(response);
  if (balance === null) {
    throw new Error("Balance signature verification failed — please reconnect.");
  }
  return balance;
}

// Auth
const COMMITMENT_PATH = "/fairness/commitment";

export const authApi = {
  nonce: (address: string) =>
    request<{ nonce: string; message?: string; expiresAt?: string }>(`/auth/nonce?address=${address}`),

  verify: (address: string, signature: string, message?: string) =>
    request<{ token: string; userId: string; serverSeedChainHash: string | null }>(
      "/auth/verify",
      {
        method: "POST",
        body: JSON.stringify({ address, signature, ...(message ? { message } : {}) }),
      },
    ),

  /** The seed hash the server has published for this account's next session. */
  commitment: async (): Promise<string | null> => {
    const r = await request<{ nextServerSeedHash?: string | null; serverSeedChainHash?: string | null }>(COMMITMENT_PATH);
    return r.nextServerSeedHash ?? r.serverSeedChainHash ?? null;
  },

  /** Revokes the current JWT server-side. */
  logout: () => request<{ loggedOut: boolean; revoked: boolean }>("/auth/logout", { method: "POST" }),

};

// Balance — returns verified balance only
export const balanceApi = {
  get: async (): Promise<number> => {
    const resp = await request<SignedBalanceResponse>("/balance");
    return extractVerifiedBalance(resp);
  },
};

// Game
/** Every start-session goes through the commitment check (provably fair). */
export const committed = <T extends { serverSeedHash: string; nextServerSeedHash?: string | null }>(
  start: (expected: string | undefined) => Promise<T>,
): Promise<T> =>
  withCommitment(useWalletStore.getState().userId ?? "anonymous", authApi.commitment, start);

export const gameApi = {
  /** The pay table each game uses now, and whether it is open. */
  tables: async () => (await request<{ games: Record<string, PokerChoice> }>("/game/poker")).games,

  /** Carry X: multipliers waiting for the next hand of this game. */
  carry: async (bet: Pick<Play, "game" | "lines" | "coinValue">) =>
    (await request<{ times: number[] }>(`/game/carry?game=${bet.game}&lines=${bet.lines}&coinValue=${bet.coinValue}`)).times,

  /** A hand that was dealt but never drawn, to finish it. */
  open: async (): Promise<PokerHand | null> => {
    const { hand } = await request<{ hand: (Play & Omit<PokerHand, "bet">) | null }>("/game/open");
    if (!hand) return null;
    const { game, table, mode, lines, coins, coinValue, ...rest } = hand;
    return { ...rest, bet: { game, table, mode, lines, coins, coinValue } };
  },

  startSession: async (bet: Play, clientSeed?: string) => {
    const s = await committed((expected) => withClientSeed("Video poker", clientSeed, (seed) =>
      request<{
        sessionId: string;
        gameType: string;
        stake: number;
        serverSeedHash: string;
        clientSeed: string;
        nextServerSeedHash?: string; // H-2 chain commitment for the next session
      }>("/game/start-session", { method: "POST", body: JSON.stringify({ ...bet, clientSeed: seed, ...expecting(expected) }) }),
    ));
    rememberBet(s.serverSeedHash, bet, s.clientSeed); // the echo was compared with the seed sent
    return s;
  },

  deal: (sessionId: string) =>
    request<{ dealtCards: number[]; times: number[] }>("/game/deal", { method: "POST", body: JSON.stringify({ sessionId }) }),

  draw: async (sessionId: string, holds: boolean[]): Promise<PokerResult & { newBalance: number }> => {
    const r = await request<SignedBalanceResponse & PokerResult>("/game/draw", { method: "POST", body: JSON.stringify({ sessionId, holds }) });
    return { holds, lines: r.lines, window: r.window, payout: r.payout, serverSeed: r.serverSeed, newBalance: extractVerifiedBalance(r) };
  },

  /** A finished hand once more, when the answer to the draw never came. */
  settled: async (sessionId: string): Promise<PokerResult & { newBalance: number }> => {
    const r = await request<SignedBalanceResponse & PokerResult>(`/game/settled/${sessionId}`);
    return { holds: r.holds, lines: r.lines, window: r.window, payout: r.payout, serverSeed: r.serverSeed, newBalance: extractVerifiedBalance(r) };
  },
};

// Operator controls. The server checks the account's administrator flag on every call.
export interface PokerChoice { table: string; open: boolean }
export interface PokerChange { at: string; by: string; game: string; from: PokerChoice; to: PokerChoice }
export const adminApi = {
  isAdmin: async () => (await request<{ isAdmin: boolean }>("/admin/me")).isAdmin,
  poker: () => request<{ games: Record<string, PokerChoice>; history: PokerChange[] }>("/admin/video-poker"),
  setPoker: (game: string, change: Partial<PokerChoice>) =>
    request<{ games: Record<string, PokerChoice> }>(`/admin/video-poker/${game}`, { method: "PUT", body: JSON.stringify(change) }),
  setPokerReturn: (target: number) =>
    request<{ games: Record<string, PokerChoice> }>("/admin/video-poker/return", { method: "POST", body: JSON.stringify({ target }) }),
};

// Wallet — session-less cashout (POST /wallet/cashout). Same server gates as
// /game/cashout. idempotencyKey ([A-Za-z0-9_-]{8,64}) makes a retry of the same
// request return the original voucher instead of cashing out twice.
export function newIdempotencyKey(): string {
  return `co-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

export const walletApi = {
  cashout: async (
    coinsToCashout: number,
    idempotencyKey?: string,
  ): Promise<{ voucherId: string; mintStatus: string; newBalance: number }> => {
    const resp = await request<SignedBalanceResponse & { voucherId: string; mintStatus: string }>(
      "/wallet/cashout",
      {
        method: "POST",
        body: JSON.stringify(idempotencyKey ? { coinsToCashout, idempotencyKey } : { coinsToCashout }),
      },
    );
    const newBalance = extractVerifiedBalance(resp);
    return { voucherId: resp.voucherId, mintStatus: resp.mintStatus, newBalance };
  },
};

// Roulette
export type RouletteBetType =
  | "straight" | "split" | "street" | "corner" | "line"
  | "dozen" | "column" | "red" | "black" | "odd" | "even" | "high" | "low";

export interface RouletteBet {
  type: RouletteBetType;
  amount: number;
  numbers?: number[]; // inside bets
  value?: number;     // dozen/column selector (1|2|3)
}

export interface RouletteBetResult extends RouletteBet {
  won: boolean;
  payout: number;
}

export interface RouletteSpinResult {
  winningNumber: number;
  color: "red" | "black" | "green";
  totalWagered: number;
  totalReturn: number;
  netProfit: number;
  results: RouletteBetResult[];
  serverSeed: string;
  serverSeedHash: string;
  clientSeed: string;
  nonce: number;
  newBalance: number;
}

export const rouletteApi = {
  startSession: (clientSeed?: string) =>
    committed((expected) => withClientSeed("Roulette", clientSeed, (seed) =>
      request<{
        sessionId: string;
        gameType: string;
        serverSeedHash: string;
        clientSeed: string;
        nextServerSeedHash?: string;
      }>("/roulette/start-session", { method: "POST", body: JSON.stringify({ clientSeed: seed, ...expecting(expected) }) }),
    )),

  spin: async (sessionId: string, bets: RouletteBet[]): Promise<RouletteSpinResult> => {
    const resp = await request<
      SignedBalanceResponse & Omit<RouletteSpinResult, "newBalance">
    >("/roulette/spin", {
      method: "POST",
      body: JSON.stringify({ sessionId, bets }),
    });
    const newBalance = extractVerifiedBalance(resp);
    return {
      winningNumber: resp.winningNumber,
      color: resp.color,
      totalWagered: resp.totalWagered,
      totalReturn: resp.totalReturn,
      netProfit: resp.netProfit,
      results: resp.results,
      serverSeed: resp.serverSeed,
      serverSeedHash: resp.serverSeedHash,
      clientSeed: resp.clientSeed,
      nonce: resp.nonce,
      newBalance,
    };
  },
};

// One-shot table games (backend/src/routes/oneShotGame.ts): place bets, get the settled round back.
export interface OneShotSession {
  sessionId: string;
  gameType: string;
  serverSeedHash: string;
  clientSeed: string;
  nextServerSeedHash?: string;
  nonce: number;
}
export interface OneShotResult {
  totalWagered: number;
  totalReturn: number;
  netProfit: number;
  serverSeed: string;
  serverSeedHash: string;
  clientSeed: string;
  nonce: number;
  results: { payout: number }[];
  newBalance: number;
}

export const oneShotApi = <Bet, Outcome>(name: string, path: string) => ({
  startSession: (clientSeed?: string) =>
    committed((expected) => withClientSeed(name, clientSeed, (seed) =>
      request<OneShotSession>(`${path}/start-session`, { method: "POST", body: JSON.stringify({ clientSeed: seed, ...expecting(expected) }) }),
    )),
  play: async (sessionId: string, bets: Bet[]): Promise<OneShotResult & Outcome> => {
    const resp = await request<SignedBalanceResponse & Omit<OneShotResult, "newBalance"> & Outcome>(`${path}/play`, {
      method: "POST",
      body: JSON.stringify({ sessionId, bets }),
    });
    return { ...resp, newBalance: extractVerifiedBalance(resp) };
  },
});

export const baccaratApi = oneShotApi<BaccaratBet, BaccaratHand>("Baccarat", "/baccarat");
export const derbyApi = oneShotApi<DerbyBet, { weights: number[]; finish: number[] }>("Horse racing", "/derby");

// Blackjack
export type BlackjackActionName = "hit" | "stand" | "double" | "split";
export type BlackjackPhase = "insurance" | "player" | "dealer" | "settled";

export interface BlackjackHandView {
  cards: number[];
  value: number;
  soft: boolean;
  bet: number;
  busted: boolean;
  done: boolean;
  isSplitAces: boolean;
}

export interface BlackjackRound {
  phase: BlackjackPhase;
  dealer: number[];
  dealerValue: number;
  dealerHoleHidden: boolean;
  hands: BlackjackHandView[];
  active: number;
  insurance: number;
  legalActions: BlackjackActionName[];
  results?: { outcome: string; bet: number; ret: number }[];
  totalWagered: number;
  totalReturn?: number;
  netProfit?: number;
  serverSeedHash: string;
  clientSeed: string;
  serverSeed?: string; // revealed only when settled
  numDecks?: number;
  newBalance: number;
}

type RawRound = SignedBalanceResponse & Omit<BlackjackRound, "newBalance">;

function toRound(resp: RawRound): BlackjackRound {
  const newBalance = extractVerifiedBalance(resp); // verifies the signed balance
  const { coinBalance: _c, balanceSig: _b, sigTimestamp: _t, sigAlg: _a, ...rest } = resp;
  return { ...(rest as Omit<BlackjackRound, "newBalance">), newBalance };
}

export const blackjackApi = {
  startSession: (clientSeed?: string) =>
    committed((expected) => withClientSeed("Blackjack", clientSeed, (seed) =>
      request<{
        sessionId: string;
        gameType: string;
        serverSeedHash: string;
        clientSeed: string;
        nextServerSeedHash?: string;
        numDecks: number;
        dealerHitsSoft17: boolean;
      }>("/blackjack/start-session", { method: "POST", body: JSON.stringify({ clientSeed: seed, ...expecting(expected) }) }),
    )),

  deal: async (sessionId: string, bet: number): Promise<BlackjackRound> =>
    toRound(await request<RawRound>("/blackjack/deal", { method: "POST", body: JSON.stringify({ sessionId, bet }) })),

  action: async (sessionId: string, action: BlackjackActionName): Promise<BlackjackRound> =>
    toRound(await request<RawRound>("/blackjack/action", { method: "POST", body: JSON.stringify({ sessionId, action }) })),

  insurance: async (sessionId: string, take: boolean): Promise<BlackjackRound> =>
    toRound(await request<RawRound>("/blackjack/insurance", { method: "POST", body: JSON.stringify({ sessionId, take }) })),
};

// Vouchers
export interface Voucher {
  id: string;
  coinBalance: number;
  mintStatus: string;
  tokenId: string | null;
  txHash: string | null;
  gameType: string;
  createdAt: string;
  recordHash?: string | null;
  /** pending | live | transferred | redeemed | voided | frozen | refunded | chain_reset (from chain events). */
  status?: string | null;
  statusError?: { code: string; message: string } | null;
  /** True when another demo wallet sent it to this one. */
  received?: boolean;
}

export const nftApi = {
  list: () => request<Voucher[]>("/nfts"),
  getById: (id: string) => request<Voucher>(`/nfts/${id}`),
};

export interface VoucherRecordResponse {
  record: unknown;
  recordHash: string;
  canonical: string;
}

export const voucherApi = {
  record: (tokenId: string) => request<VoucherRecordResponse>(`/vouchers/${encodeURIComponent(tokenId)}/record`),
};

// Simulated purchase (no payment of any kind)
export const demoApi = {
  purchase: async (packId: string, idempotencyKey: string): Promise<{ coinsGranted: number; newBalance: number }> => {
    const resp = await request<SignedBalanceResponse & { coinsGranted: number }>("/demo/purchase", {
      method: "POST",
      body: JSON.stringify({ packId, idempotencyKey }),
    });
    return { coinsGranted: resp.coinsGranted, newBalance: extractVerifiedBalance(resp) };
  },
};

// Licence gates (simulated)
export type ComplianceStep = "identity" | "age" | "region";

export interface ComplianceStatus {
  identity: boolean;
  age: boolean;
  /** Selected region code, or null. */
  region: string | null;
  regionLicensed: boolean;
}

type Raw = Record<string, unknown>;

export function normalizeCompliance(raw: unknown): ComplianceStatus {
  const r = (raw ?? {}) as Raw;
  const src = (r.status && typeof r.status === "object" ? r.status : r) as Raw;
  const done = (v: unknown) =>
    !!(v && typeof v === "object" ? ((v as Raw).passed ?? (v as Raw).verified ?? (v as Raw).done) : v);
  const region = src.region;
  const regionObj = (region && typeof region === "object" ? region : {}) as Raw;
  const code = typeof region === "string" ? region : typeof regionObj.code === "string" ? regionObj.code : null;
  const licensed = src.regionLicensed ?? src.licensed ?? regionObj.licensed;
  const configured = useDemoStore.getState().config?.regions.find((x) => x.code === code)?.licensed;
  return {
    identity: done(src.identity ?? src.identityVerified),
    age: done(src.age ?? src.ageVerified),
    region: code,
    // Fail closed: a region counts only when it is known to be licensed.
    regionLicensed: !!code && (typeof licensed === "boolean" ? licensed : configured === true),
  };
}

export const complianceApi = {
  status: async (): Promise<ComplianceStatus> => normalizeCompliance(await request<Raw>("/compliance/status")),
  simulate: async (step: ComplianceStep, region?: string): Promise<void> => {
    await request("/compliance/simulate", { method: "POST", body: JSON.stringify(region ? { step, region } : { step }) });
  },
};

/** Shape of errors thrown by `request` (an Error with optional server fields). */
export type ApiError = Error & { status?: number; code?: string; until?: string; body?: unknown };

// Responsible gaming (GET/POST /rg). Limits are whole coins per UTC day; null = no limit.
export interface RgLimits {
  dailyDepositLimitCoins: number | null;
  dailyLossLimitCoins: number | null;
}

export interface RgStatus {
  limits: RgLimits;
  /** Queued increases/removals; a key is present only for a limit that is changing. */
  pending: (Partial<RgLimits> & { effectiveAt: string }) | null;
  coolOffUntil: string | null;
  selfExcludedUntil: string | null;
  selfExclusionPermanent: boolean;
  today: { depositsCoins: number; netLossCoins: number; resetsAt: string };
  options: { coolOffHours: number[]; selfExcludeMonths: number[] };
}

export type CoolOffHours = 24 | 72 | 168 | 720;
export type SelfExcludeMonths = 6 | 12 | 60 | "permanent";
export const SELF_EXCLUDE_CONFIRM = "SELF-EXCLUDE";

export const rgApi = {
  get: () => request<RgStatus>("/rg"),
  setLimits: (limits: Partial<RgLimits>) =>
    request<RgStatus & { applied: string[]; queued: string[] }>("/rg/limits", {
      method: "POST",
      body: JSON.stringify(limits),
    }),
  coolOff: (hours: CoolOffHours) =>
    request<RgStatus>("/rg/cool-off", { method: "POST", body: JSON.stringify({ hours }) }),
  selfExclude: (months: SelfExcludeMonths) =>
    request<RgStatus>("/rg/self-exclude", {
      method: "POST",
      body: JSON.stringify({ months, confirm: SELF_EXCLUDE_CONFIRM }),
    }),
};
