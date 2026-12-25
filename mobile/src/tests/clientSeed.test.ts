import { newClientSeed, assertClientSeedEcho } from "@/services/clientSeed";
import { gameApi, rouletteApi, blackjackApi } from "@/services/api";
import { kenoApi } from "@/services/kenoApi";
import { slotApi } from "@/services/slotApi";

jest.mock("@/stores/walletStore", () => ({
  useWalletStore: { getState: () => ({ jwtToken: "jwt", userId: "u1", disconnect: jest.fn() }) },
}));

type Body = Record<string, unknown>;
const fetchMock = jest.fn();
let echo: (body: Body) => unknown = (b) => b.clientSeed;

beforeEach(() => {
  echo = (b) => b.clientSeed;
  fetchMock.mockReset();
  fetchMock.mockImplementation(async (_url: string, init: RequestInit) => {
    if (_url.includes("/fairness/commitment")) return { ok: true, status: 200, json: async () => ({ nextServerSeedHash: "0xabc" }) };
    const body = JSON.parse(String(init.body)) as Body;
    return {
      ok: true,
      status: 201,
      json: async () => ({ sessionId: "s1", gameType: "g", serverSeedHash: "0xabc", clientSeed: echo(body) }),
    };
  });
  (globalThis as { fetch: unknown }).fetch = fetchMock;
});

const startCall = () => fetchMock.mock.calls.find((c) => !String(c[0]).includes("/fairness/commitment"))!;

function sentBody(): Body {
  return JSON.parse(String(startCall()[1].body)) as Body;
}

describe("newClientSeed", () => {
  it("returns 32 lowercase hex chars accepted by the backend regex", () => {
    const s = newClientSeed();
    expect(s).toMatch(/^[0-9a-f]{32}$/);
    expect(s).toMatch(/^[A-Za-z0-9_-]{1,64}$/);
  });

  it("is unique across calls", () => {
    const seen = new Set(Array.from({ length: 200 }, () => newClientSeed()));
    expect(seen.size).toBe(200);
  });

  it("uses crypto.getRandomValues", () => {
    const spy = jest.spyOn(globalThis.crypto, "getRandomValues").mockImplementation(((a: Uint8Array) => a.fill(0xab)) as never);
    expect(newClientSeed()).toBe("ab".repeat(16));
    spy.mockRestore();
  });

  it("throws instead of falling back to Math.random when no CSPRNG is available", () => {
    const desc = Object.getOwnPropertyDescriptor(globalThis, "crypto");
    Object.defineProperty(globalThis, "crypto", { value: undefined, configurable: true });
    try {
      expect(() => newClientSeed()).toThrow(/Secure random source unavailable/);
    } finally {
      if (desc) Object.defineProperty(globalThis, "crypto", desc);
    }
  });
});

describe("assertClientSeedEcho", () => {
  it("passes on exact echo and throws otherwise", () => {
    expect(() => assertClientSeedEcho("a1", "a1", "X")).not.toThrow();
    expect(() => assertClientSeedEcho("a1", "server-picked", "X")).toThrow(/did not honour the client seed/);
    expect(() => assertClientSeedEcho("a1", undefined, "X")).toThrow(/did not honour/);
  });
});

const POKER = { game: "jacks-or-better", table: "9-6", mode: "hands", lines: 1, coins: 5, coinValue: 1 } as const;
const starters: [string, string, () => Promise<{ clientSeed: string }>, (seed: string) => Promise<{ clientSeed: string }>][] = [
  ["video poker", "/game/start-session", () => gameApi.startSession(POKER), (s) => gameApi.startSession(POKER, s)],
  ["roulette", "/roulette/start-session", () => rouletteApi.startSession(), (s) => rouletteApi.startSession(s)],
  ["blackjack", "/blackjack/start-session", () => blackjackApi.startSession(), (s) => blackjackApi.startSession(s)],
  ["keno", "/keno/start-session", () => kenoApi.startSession("single"), (s) => kenoApi.startSession("single", s)],
  ["slots", "/slots/start-session", () => slotApi.startSession(), (s) => slotApi.startSession(s)],
];

describe.each(starters)("%s startSession", (_name, path, startDefault, startWith) => {
  it("generates and sends a device client seed when the caller passes none", async () => {
    const resp = await startDefault();
    expect(String(startCall()[0])).toContain(path);
    // The published commitment is read before the client seed leaves the device.
    expect(String(fetchMock.mock.calls[0]![0])).toContain("/fairness/commitment");
    const body = sentBody();
    expect(body.clientSeed).toMatch(/^[0-9a-f]{32}$/);
    expect(resp.clientSeed).toBe(body.clientSeed);
  });

  it("sends the caller's seed unchanged", async () => {
    const resp = await startWith("player_seed-1");
    expect(sentBody().clientSeed).toBe("player_seed-1");
    expect(resp.clientSeed).toBe("player_seed-1");
  });

  it("rejects a session whose clientSeed was replaced by the server", async () => {
    echo = () => "deadbeefdeadbeefdeadbeefdeadbeef";
    await expect(startDefault()).rejects.toThrow(/did not honour the client seed/);
  });

  it("rejects a session that omits clientSeed", async () => {
    echo = () => undefined;
    await expect(startDefault()).rejects.toThrow(/did not honour the client seed/);
  });
});

