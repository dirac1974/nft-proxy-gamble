import { readFileSync } from "fs";
import path from "path";
import { keccak256, stringToBytes } from "viem";
import { readSlotGame } from "@/services/slotGameEngine";
import { getSlot, replaySlot, verifySlot } from "@/services/slotGames";
import { hashServerSeed } from "@/services/provablyFair";

const config = readFileSync(path.join(__dirname, "../../../games/tidepool_treasure/game_config.json"), "utf8");
const slot = { game: readSlotGame(JSON.parse(config)), configHash: keccak256(stringToBytes(config)) };
const bets = [{ amount: 40 }];

function honest(serverSeed = "server-seed") {
  const seeds = { serverSeed, serverSeedHash: hashServerSeed(serverSeed), clientSeed: "client", nonce: 0 };
  const round = replaySlot(slot.game, 40, seeds);
  return { ...seeds, round, totalWagered: 40, totalReturn: round.total, netProfit: round.total - 40, results: [{ payout: round.total }] };
}

describe("a round of a slot folder", () => {
  const ok = { seedHashMatches: true, outcomeMatches: true, payoutMatches: true };

  it("verifies when it was played by the published rules", () => {
    for (let i = 0; i < 40; i++) expect(verifySlot(slot, slot.configHash, honest(`seed-${i}`), bets)).toEqual(ok);
  });

  it("fails when a reel, the payout, the seed or the rules were changed", () => {
    const r = honest();
    const moved = { ...r, round: { ...r.round, base: { ...r.round.base, stops: [r.round.base.stops[0]! + 1, ...r.round.base.stops.slice(1)] } } };
    expect(verifySlot(slot, slot.configHash, moved, bets).outcomeMatches).toBe(false);
    expect(verifySlot(slot, slot.configHash, { ...r, totalReturn: r.totalReturn + 1 }, bets).payoutMatches).toBe(false);
    expect(verifySlot(slot, slot.configHash, { ...r, serverSeed: "other" }, bets).seedHashMatches).toBe(false);
    expect(verifySlot(slot, "0xother", r, bets).outcomeMatches).toBe(false);
    expect(verifySlot(slot, undefined, r, bets).outcomeMatches).toBe(false);
  });
});

it("refuses rules that do not match their fingerprint", async () => {
  const reply = (configHash: string) => jest.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({ id: "x", config, configHash }) });
  const real = global.fetch;
  try {
    global.fetch = reply(slot.configHash) as unknown as typeof fetch;
    expect((await getSlot("x")).game.id).toBe("tidepool_treasure");
    global.fetch = reply("0xother") as unknown as typeof fetch;
    await expect(getSlot("x")).rejects.toThrow("fingerprint");
  } finally {
    global.fetch = real;
  }
});
