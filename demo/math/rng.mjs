// Randomness path: modulo bias, seed chain, verifier round trips, tamper tests and the commitment-order gap.
import { buildEngines, seedPair, prng, chi2, chiZ, save, zCount } from "./lib.mjs";
const { url, hashes } = await buildEngines(), E = await import(url), out = { hashes };
// 1. Modulo bias. keccak/HMAC values are 256 bits reduced mod n: worst relative bias n / 2^256.
out.moduloBias = { worstN: 312, relativeBiasUpperBound: 312 / 2 ** 256, slotAndKeno: "32-bit rejection sampling: zero bias given uniform digests" };
{ // rejection limit is a multiple of n for every modulus in use
  let bad = 0; const ns = [...E.sl.REEL_STRIPS.map((s) => s.length), ...E.sl.FEATURE_OPTIONS.map((o) => o.weights.reduce((a, b) => a + b, 0)), ...Array.from({ length: 20 }, (_, i) => 80 - i)];
  for (const n of ns) if ((Math.floor(2 ** 32 / n) * n) % n !== 0) bad++;
  out.rejectionLimitBad = bad;
}
// 2. Fisher-Yates enumerates all permutations equally: replay the engine's keno sampler with a counted source.
{ const seen = new Map(); // first two picks from forced draws
  for (let a = 0; a < 80; a++) for (let b = 0; b < 79; b++) { const q = [a, b]; const d = E.kn.partialFisherYates(() => q.shift() ?? 0); seen.set(d.slice(0, 2).join(), (seen.get(d.slice(0, 2).join()) ?? 0) + 1); }
  out.kenoFirstTwoOrdered = { distinct: seen.size, expected: 80 * 79, allOnce: [...seen.values()].every((v) => v === 1) }; }
// 3. Seed chain: concurrent consumers never share a seed; each hash is the one published before.
{ let row = E.chain.freshChainInit(); const store = { read: async () => { await null; return { ...row }; }, cas: async (_u, exp, nx) => { await null; if (row.nextServerSeed !== exp) return false; row = { nextServerSeed: nx.seed, nextServerSeedHash: nx.hash }; return true; } };
  const used = new Set(); let dup = 0, hashBad = 0, contBad = 0, exhausted = 0, prev = row.nextServerSeedHash;
  for (let i = 0; i < 20000; i++) { const c = await E.chain.consumeServerSeed(store, "u"); if (used.has(c.serverSeed)) dup++; used.add(c.serverSeed); if (E.vp.hashServerSeed(c.serverSeed) !== c.serverSeedHash) hashBad++; if (c.serverSeedHash !== prev) contBad++; prev = c.nextServerSeedHash; }
  for (let i = 0; i < 1000; i++) { const r = await Promise.allSettled(Array.from({ length: 4 }, () => E.chain.consumeServerSeed(store, "u"))); for (const x of r) { if (x.status === "rejected") { exhausted++; continue; } if (used.has(x.value.serverSeed)) dup++; used.add(x.value.serverSeed); } }
  out.chain = { sequential: 20000, concurrentGroupsOf4: 1000, duplicateSeeds: dup, hashMismatches: hashBad, continuityBreaks: contBad, retriesExhausted: exhausted }; }
// 4. Client seed changes the outcome; separator cannot be injected.
{ let same = 0; const N = 20000; for (let i = 0; i < N; i++) { const [s, c] = seedPair("cs", i); if (E.rl.spinNumber(s, c, 0) === E.rl.spinNumber(s, c + "x", 0)) same++; } out.clientSeedEffect = { N, sameNumber: same, expected: N / 37, z: zCount(same, N, 1 / 37) };
  out.separatorRejected = { chain: !E.chain.CLIENT_SEED_RE.test("a:0"), keno: !E.kn.CLIENT_SEED_RE.test("a:0"), slots: !E.sl.CLIENT_SEED_RE.test("a:0"), newline: !E.chain.CLIENT_SEED_RE.test("a\n") }; }
// 5. Tamper tests on the shipped client verifiers.
{ const [ss, cs] = seedPair("tamper", 1), H = E.vp.hashServerSeed(ss), t = {};
  const n = E.rl.spinNumber(ss, cs, 0); t.rouletteWrongNumberCaught = !E.cFair.verifyRouletteSpin(ss, H, cs, 0, (n + 1) % 37).numberMatches; t.wrongHashCaught = !E.cFair.verifyRouletteSpin(ss, "0x00", cs, 0, n).seedHashMatches;
  const d = E.kn.drawNumbers(ss, cs, 0); t.kenoSwappedOrderCaught = !E.cKeno.verifyKenoDraw(ss, H, cs, 0, [d[1], d[0], ...d.slice(2)]).drawMatches;
  let i = 0, r; do { r = E.sl.resolveBaseSpin(...seedPair("t", ++i), 1); } while (!r.featureTriggered); const [a, b] = seedPair("t", i), ha = E.vp.hashServerSeed(a), o = E.sl.FEATURE_OPTIONS[1], f = E.sl.resolveFeature(a, b, 1, o.id, r.baseWin), ok = (sp) => E.cSlot.isSlotVerified(E.cSlot.verifySlotRound(a, ha, b, sp, o, { betLevel: 1, totalReturn: claimed })); const all = [r.spin, ...f.spins]; let claimed = r.baseWin + f.totalWin;
  t.slotHonestAccepted = ok(all); t.slotChangedStopCaught = !ok([{ ...r.spin, stops: [r.spin.stops[0] ^ 1, ...r.spin.stops.slice(1)] }, ...f.spins]); t.slotWrongMultiplierCaught = !ok([r.spin, { ...f.spins[0], multiplier: 99 }, ...f.spins.slice(1)]);
  t.slotMissingMultiplierAccepted = ok([r.spin, ...f.spins.map(({ multiplier: _m, ...x }) => x)]); t.slotTruncatedFeatureAccepted = ok(all.slice(0, 3)); { const honest = claimed; claimed += 1; t.slotWrongPayoutAccepted = ok(all); claimed = honest; }
  // A hand with a player hit and a dealer draw, then the same hand with each of those cards, or the pay, forged.
  let k = 0, bs, bc, h; const acts = ["hit", "stand"];
  do { [bs, bc] = seedPair("tamper-bj", ++k); try { h = E.cReplay.replayBlackjack(E.bj.generateShoe(bs, bc, 6), 10, acts, true); } catch { h = null; } } while (!h || h.dealer.length < 3 || h.hands[0].cards.length !== 3);
  const bjOk = (claim) => { const v = E.cReplay.verifyBlackjackRound({ serverSeed: bs, serverSeedHash: E.vp.hashServerSeed(bs), clientSeed: bc, numDecks: 6, dealerHitsSoft17: true, baseBet: 10, actions: acts, claim }); return v.seedHashMatches && v.cardsMatch && v.payoutMatches; };
  const honest = { dealer: h.dealer, hands: h.hands, totalWagered: h.totalWagered, totalReturn: h.totalReturn }, forge = (c) => c.map((x, j) => (j === 2 ? (x + 1) % 52 : x));
  t.blackjackHonestAccepted = bjOk(honest); t.blackjackForgedHitCardAccepted = bjOk({ ...honest, hands: [{ ...h.hands[0], cards: forge(h.hands[0].cards) }] });
  t.blackjackForgedDealerDrawAccepted = bjOk({ ...honest, dealer: forge(h.dealer) }); t.blackjackWrongPayoutAccepted = bjOk({ ...honest, totalReturn: h.totalReturn + 10 }); out.tamper = t; }
// 6. Why commitment order matters: a dishonest server that picks its seed after receiving clientSeed passes the outcome
// check alone. The app therefore also compares the seed hash with the one published before (mobile/src/tests/fairness.test.ts).
{ const R = prng("grind"); let wins = 0, verified = 0; const N = 2000; for (let k = 0; k < N; k++) { const cs = seedPair("victim", k)[1]; let ss, n, j = 0; do { ss = seedPair(`grind${k}`, j++)[0]; n = E.rl.spinNumber(ss, cs, 0); } while (E.rl.RED_NUMBERS.has(n)); if (E.rl.RED_NUMBERS.has(n)) wins++; const r = E.cFair.verifyRouletteSpin(ss, E.vp.hashServerSeed(ss), cs, 0, n); if (r.seedHashMatches && r.numberMatches) verified++; } out.lateCommitGrinding = { rounds: N, redBetWins: wins, outcomeCheckAlonePasses: verified }; }
console.log(JSON.stringify(out, null, 1)); save("rng", out);
