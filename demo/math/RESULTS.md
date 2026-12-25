# Game maths and fairness: results

Run on 2026-12-22 against the engines in `backend/src/services` and their client copies in `mobile/src`.
Rerun in full the same day after M1 to M6 were fixed; the figures below are from the rerun unless marked. Each JSON file in
`results/` stores the hashes of the sources it was run on. The database, routes and UI were read, not run.

RTP is return per coin of the initial bet. Hit frequency counts any return above zero, including pushes. SD is per coin bet, per round. z = (simulated - exact) / SE.
Rule used: |z| > 3 is a flag, > 4 a defect. One event passed 3 and was followed up with new samples; see "One flag, resolved".

**Video poker since 2026-12-24.** The three poker games below were replaced by 23 games with 117 pay tables, whose code is new.
Every return is now computed exactly and compared with published figures by the backend tests; see `docs/VIDEO_POKER.md`. The
poker rows and sections here are the record of the older check, and `poker.mjs` is in the git history.

## Summary

| Game | Exact RTP | Simulated RTP | SE | z | Rounds | Hit frequency | SD | Stated RTP | Verdict |
|---|---|---|---|---|---|---|---|---|---|
| Jacks or Better 9/6, bet 5 | 99.5439% | 99.5850% | 0.0312% | 1.32 | 200M | 45.46% | 4.42 | 99.54% | Correct |
| Jacks or Better 9/6, bets 1-4 | 98.3735% | not simulated | | | | about the same | 2.22 | 98.37% | Correct (was M4) |
| Bonus Poker 8/5, bet 5 | 99.1660% | 99.2000% | 0.0323% | 1.05 | 200M | 45.51% | 4.57 | 99.17% | Correct |
| Bonus Poker 8/5, bets 1-4 | 97.9315% | not simulated | | | | about the same | 2.51 | 97.93% | Correct (was M4) |
| Deuces Wild NSUD, bet 5 | 99.7283% | 99.7498% | 0.0359% | 0.60 | 200M | 44.28% | 5.08 | 99.73% | Correct |
| Deuces Wild NSUD, bets 1-4 | 98.5018% | not simulated | | | | about the same | 3.53 | 98.50% | Correct (was M4) |
| Blackjack, even bets | 99.3819% | 99.3773% | 0.0067% | -0.68 | 302M | 52.22% | 1.16 | up to 99.38% | Correct (was M3) |
| Blackjack, 1 coin | 97.1157% | rounding checked at every bet | | | | same | | up to 99.38% | Correct (was M3) |
| Roulette, all 157 bets | 97.2973% (36/37) | table below | | | 20M | 2.7% to 48.6% | 1.00 to 5.84 | 97.3% | Correct |
| Keno, 1 to 10 spots | 92.500% to 94.352% | table below | | | 30M | 6.0% to 25.9% | 1.6 to 33.2 | 92.5 to 94.4% | Correct |
| Keno x4, bets 10 | same as keno | same engine path | | | | | | 92.5 to 94.4% | Correct |
| Keno x4, overlapping cards, bets 20 and 50 | same as keno | exact only | | | | | | 92.5 to 94.4% | Correct (was M2) |
| Baccarat, banker | 98.9817% | 99.0011% | 0.0383% | 0.51 | 6M | 55.38% | 0.94 | up to 98.98% | Correct |
| Baccarat, player | 98.7649% | 98.7408% | 0.0388% | -0.62 | 6M | 54.14% | 0.95 | 98.76% | Correct |
| Baccarat, tie | 85.6404% | 85.5790% | 0.1078% | -0.57 | 6M | 9.52% | 2.64 | 85.64% | Correct |
| Baccarat, either pair | 89.6386% | 89.56%, 89.75% | 0.1288% | -0.61, 0.88 | 6M | 7.47% | 3.15 | 89.64% | Correct |
| Derby, win | 96.0000% | 95.9073% | 0.1113% | -0.83 | 6M | 16.67% | 2.73 | 96% | Correct |
| Derby, quinella | 94.16% to 95.98%, mean 95.6269% | 95.7610% | 0.2218% | 0.60 | 6M | 6.67% | 5.43 | 94 to 96% | Correct |
| Derby, exacta | 95.49% to 96.00%, mean 95.9139% | 95.6743% | 0.3174% | -0.75 | 6M | 3.33% | 7.77 | 94 to 96% | Correct |
| Slot, base game | 74.2944% | 74.3914% | 0.0839% | 1.16 | 7.06M | 31.12% | 2.23 | 74.294% | Correct |
| Slot, Jade | 95.4993% | 95.56% | 0.156% | 0.41 | 7.06M | 31.12% | 4.15 | 95.499% | Correct |
| Slot, Ruby | 95.5075% | 95.56% | 0.162% | 0.33 | 7.06M | 31.12% | 4.31 | 95.508% | Correct |
| Slot, Gold | 95.4896% | 95.59% | 0.175% | 0.58 | 7.06M | 31.12% | 4.65 | 95.489% | Correct |
| Slot, Imperial | 95.4887% | 95.63% | 0.206% | 0.67 | 7.06M | 31.12% | 5.48 | 95.489% | Correct |

The four slot rows share the same base spins, so their z values are not independent.

## One flag, resolved
In the rerun, the 535,482 hands dealt through the real seed path had 5,722 straights where 6,013 were expected: z = -3.78 in Jacks
or Better, and -3.66 in Bonus Poker, which used the same decks. The evaluators match on every possible hand and the 200M-hand run was
clean, so only the shuffle could be at fault. The follow-up question was fixed before drawing new decks: are straights still short?
Two new samples (C and D) gave 19,786 straights in 1,761,065 hands, 19,775.7 expected: **z = 0.07**. The earlier sample B gave -0.38. The
flag was chance. With all four samples pooled (3.22M hands), RTP z is -0.44, -0.20 and 0.83, and the largest event z is 2.09.

## Defects found, all fixed
The text of each finding describes the code as it was before the fix.

| | Fix | Check |
|---|---|---|
| M1 | The app reads the published seed hash first, tells the server to use no other, and never shows "verified" without it | `mobile/src/tests/fairness.test.ts` |
| M2 | The cap is per card, not per round | `keno.mjs`: no loss in any layout family or in 6,000 random layouts |
| M3, M4 | Stated returns corrected in the app and in `docs/GAME_RULES.md` | read |
| M5 | The app now replays whole rounds and recomputes the pay in every game | `rng.mjs`, `tamper`: every forgery is refused |
| M6 | Three-deuce hands take 0.004 ms, down from 112 ms | `poker.mjs`: 0 mismatches on every hand |

The pay check compares with what the server says it paid. It does not prove the balance moved by that amount.

**M1. The app does not check that the server committed before it saw the client seed. (High, fairness claim)**
`start-session` sends `clientSeed` and receives `serverSeedHash` in the same exchange. The only proof that the seed was
fixed earlier is that this hash equals the previous session's `nextServerSeedHash` (or `serverSeedChainHash` at login).
The server's chain is right, but no client code compares them; the value is received and ignored.
`docs/PROVABLY_FAIR.md:33` says the seed cannot be reground. A dishonest server could regrind and the app would still show
"verified". Reproduction: `node rng.mjs`, `lateCommitGrinding`: 2,000 red bets, 0 wins, 2,000 passed by `verifyRouletteSpin`.

**M2. Keno x4: the 500,000-coin game cap lowers RTP below the stated range when cards overlap. (Medium, player-unfavourable)**
`backend/src/services/keno.ts:24,245`; claim at `mobile/src/components/keno/kenoModel.ts:27` and `KenoSheets.tsx:110`.
One full 8, 9 or 10-spot hit at bet 50 already pays the whole cap, so a second winning card adds nothing.
Reproduction: draw 1..20, four 8-spot subsets of {1..9}, bet 50. Pays total 2,000,000; `resolveKeno` returns 500,000.

| Four cards, bet 50 | Uncapped | Actual |
|---|---|---|
| 7-spot, 6 shared + 1 own | 93.477% | 91.207% |
| 8-spot, 7 shared + 1 own | 93.429% | 91.219% |
| 8-spot, four subsets of 9 numbers | 93.429% | 91.419% |
| 9-spot, four subsets of 10 numbers | 93.803% | 92.433% |
| Worst found (7, 8, 8 and 9 spots on 9 numbers) | 93.534% | 90.909% |

At bet 20 the loss is at most 0.27 points in the families tested; at bet 10 it is zero. "Worst found" is from 6,000 random layouts, not a proof.

**M3. Blackjack: "about 99.5%" is high, and more so for small odd bets. (Medium)**
`mobile/src/components/lobby/games.ts:51`, `docs/GAME_RULES.md:181`, comment at `backend/src/services/blackjack.ts:19`.
The house edge with basic strategy is 0.618%, not 0.5%. The 3:2 payout is floored (`blackjack.ts:346`), which costs:
bet 1: 97.12%, bet 3: 98.63%, bet 5: 98.93%, bet 25: 99.29%, even bets: 99.38%. The app discloses the rounding but not its effect.
Per coin of total money staked, including doubles and splits, the simulated return is 99.46%.

**M4. GAME_RULES.md contradicts the engine on the royal flush. (Low, documentation)**
`docs/GAME_RULES.md:12,23` say a 5-coin royal pays 1,250. The engine pays 4,000 (`videoPoker.ts`, `calcPayout`).
The stated RTPs at lines 6, 136 and 153 hold only at bet 5. The paytable sheet in the app already says "at max bet".

**M5. The client verifiers cover less than a player may assume. (Medium)** Reproduction: `node rng.mjs`, `tamper`.
- Blackjack (`mobile/src/services/provablyFair.ts:146`): only the four opening cards. Forged hit or dealer draw cards pass.
- Slot (`mobile/src/services/slotFair.ts:89,110`): payouts are not recomputed, a feature cut short passes, and a missing multiplier passes.
- Video poker, roulette and keno verifiers check cards or numbers, not the payout.

**M6. Deuces Wild evaluation blocks the server for about 0.1 s. (Medium, performance)**
`backend/src/services/pokerVariants.ts:182-191` tries 52^3 substitutions for a hand with three deuces: 112 ms measured on one
hand type, on the single Node thread. Reproduction: time `evaluateDeucesWild([0, 13, 26, 16, 45])`. The results are correct.

## What was checked

### Video poker
- Exact: own evaluator, all 2,598,960 deals and all 32 holds each, optimal hold for each royal value.
- The server's evaluators and the client copy match mine on every hand: 0 mismatches. For hands with deuces, one hand per suit
  class was evaluated, plus 7,500 random hands to confirm suit symmetry. Payouts match at every bet from 1 to 5.
- The 200M-hand runs use an independent generator for the decks, with engine evaluation and pays. Largest event |z| 1.94.
- The full seed path is slow, so it has 3.22M hands in four samples (`poker.json`, `poker-real-B`, `-C`, `-D`). See "One flag, resolved".

### Blackjack
- Rules as coded: 6 decks, H17, double any two including after a split, split to 4, split aces one card, no surrender, dealer peeks.
- Exact for one fixed strategy: total-dependent basic strategy, never insure (`decide` in `blackjack.mjs`). Dealing without replacement,
  hole card enumerated, splits and resplits included. The best composition-dependent strategy was not computed; it can only be higher.
- Event counts agree: player blackjack z -0.89, dealer blackjack -0.11, splits -1.55.
- 302M rounds use an independent shuffle through the engine. The seed path has 53,011 rounds: z 1.11, SE 0.50 points.
- Insurance returns 92.60%. It is refused at bet 1.

### Roulette
All 157 legal bets return exactly 36/37 at 1, 7 and 1,000 coins. 81,495 number groups were tested for legality with 0 errors.
Client coverage, pays and tap targets agree. Pocket chi-square z 0.70, serial 1.90.

| Bet | Simulated | SE | z | Hit | SD |
|---|---|---|---|---|---|
| Straight (0) | 97.247% | 0.131% | -0.38 | 2.70% | 5.84 |
| Split | 97.159% | 0.091% | -1.52 | 5.41% | 4.07 |
| Street | 97.181% | 0.073% | -1.59 | 8.11% | 3.28 |
| Corner | 97.235% | 0.063% | -1.00 | 10.81% | 2.80 |
| Six-line | 97.208% | 0.050% | -1.80 | 16.22% | 2.21 |
| Dozen | 97.272% | 0.031% | -0.82 | 32.43% | 1.40 |
| Column | 97.368% | 0.031% | 2.25 | 32.43% | 1.40 |
| Red | 97.325% | 0.022% | 1.23 | 48.65% | 1.00 |

### Baccarat and derby
Added 2026-12-23. Run entirely through the real seed path, 6M rounds of each game.
- Baccarat: all 1,000,000 sequences of six point values, dealt without replacement, with own drawing rules. The server and client
  engines agree on every one. All 2,704 opening pairs checked.
- Derby: all 720 finishing orders of all five fields, for every horse and pair. Every payout is a whole number of coins. Lanes were not
  enumerated: they only rename horses. The simulated figures rotate over every horse and pair.
- Finishing orders in the one field with six different weights: 1.2M races over 720 orders, chi-square z 0.97. Choice of field: z -0.52.
- The client reproduced 300,000 rounds with 0 mismatches.

### Keno
Simulated with the engine's own sampler on an independent generator, 30M draws. Largest catch-count |z| 2.11.
The seed path has 2.73M draws; its largest |z| is 2.24. Stated RTPs match to three decimals on server and client.

| Spots | Exact | Simulated | SE | z | Hit | SD |
|---|---|---|---|---|---|---|
| 1 | 92.500% | 92.541% | 0.029% | 1.39 | 25.00% | 1.60 |
| 2 | 93.196% | 93.106% | 0.067% | -1.34 | 6.01% | 3.68 |
| 3 | 94.352% | 94.383% | 0.103% | 0.30 | 15.26% | 5.62 |
| 4 | 93.433% | 93.711% | 0.167% | 1.66 | 25.89% | 9.16 |
| 5 | 93.865% | 93.758% | 0.322% | -0.33 | 9.67% | 17.66 |
| 6 | 93.665% | 93.374% | 0.402% | -0.72 | 16.16% | 22.00 |
| 7 | 93.477% | 92.742% | 0.606% | -1.21 | 23.66% | 33.17 |
| 8 | 93.429% | 93.836% | 0.501% | 0.81 | 10.23% | 27.46 |
| 9 | 93.803% | 93.341% | 0.480% | -0.96 | 15.31% | 26.27 |
| 10 | 93.567% | 93.643% | 0.317% | 0.24 | 6.47% | 17.35 |

### Slot
- All 72,979,760 reel positions enumerated with own pay logic. The engine's evaluator matches on every one, and every constant in `MATH` matches.
  A second method that walks the 243 paths agrees on 300,000 random grids at mixed bets and multipliers.
- Free games: exact distribution over spins, retriggers (up to 3), multiplier weights and the 1,000x round cap.
- Trigger 1 in 139.4 spins. Average feature about 29.5x for every option. RTP differs by 0.019 points between options, so the choice only changes volatility.
- The cap matters only for Imperial (0.017 points) and Gold (0.001). It was hit 5 times in 50,721 Imperial features; 4.8 expected.
- Simulation used the full seed path. The feature averages have SE of 0.3% to 0.7% of their value.

### Randomness
- Poker, blackjack and roulette reduce a 256-bit hash: relative bias below 1e-74. Slot and keno use rejection sampling: none.
- Deck, shoe and keno position tests: z 0.30 to 0.92.
- Seed chain, with an in-memory store: 24,000 seeds, no reuse (including four at a time), no hash or continuity error.
- Client reproduction, 0 mismatches: 500,000 roulette spins, 45,426 slot checks and 2,118 full shoes, plus the keno and poker counts in their JSON files.

### Player-favourable states
None found. By reading the routes: the slot feature uses the stored bet level, the video poker bet is fixed before the deal, stakes are taken
before cards are shown, and each session plays one round before its seed is revealed. Slot, keno, roulette and poker pays are whole coins at every allowed bet.

## Not verified
- Live HTTP routes, database concurrency and the UI.
- The optimal blackjack strategy, and the true worst keno x4 layout.
- Simulation of video poker at bets 1 to 4 (exact RTP, evaluators and pays were checked).
- The quality of the operating system's random source, which creates the seeds.

## Run
From `demo/math`, one at a time (each uses up to 5 worker threads): `node blackjack.mjs` (1.5 min),
`node slot.mjs` (1.2 min), `node keno.mjs` (40 s), `node roulette.mjs` (20 s), `node tables.mjs` (2 min), `node slot-paths.mjs`, `node rng.mjs`.
Extra poker seed sample: `REAL_LABEL=B REAL_SECONDS=300 node poker.mjs` (5 min).
