# Video poker

23 games with 117 pay tables between them. The operator picks one pay table per game; players see that table and its return
before they bet.

## Ways to play

| Name in the app | Hands or lines | Coins per hand | How it works |
|---|---|---|---|
| **Hands** | 1, 3, 5, 10, 25, 50, 100 | 1 to 5 | Keep cards once. Every hand keeps the same cards and draws from its own copy of the rest of the pack. |
| **Reel Poker** | 9 or 20 lines | 1 to 5 | A kept card fills its whole reel. The open places of the 3 x 5 window are dealt from the 47 cards left, so no card comes twice. Each line is a hand. |
| **Lucky Times** | 1, 3, 5, 10 | 5 + 1 | 1 deal in 15 has a multiplier for every hand: 2x (17%), 3x (33%), 4x (16%), 5x (24%), 8x (6%), 10x (4%). |
| **Carry X** | 3, 5, 10 | 5 + 5 | Each winning hand leaves a multiplier, 2x to 12x, for the next hand in the same place. It is used on the next deal, win or lose. |

The last three work like well-known casino products. The names here are our own, because the products' names are trademarks and
the features may be licensed. Check that before any commercial use.

Coin values are 1, 5, 10, 25 and 100, up to 1,000 coins a deal. A natural royal pays 800 a coin at five coins and 250 below that,
so the return shown for a smaller bet is lower. Three tables of *Joker Poker Two Pair* differ: one pays 1,000 at five coins, and
the two marked "royal 100" pay 100 at any bet.

## Returns

`backend/src/videopoker/returns.ts` holds the exact return, standard deviation and hit rate of every table with perfect play. They
are computed from the pays (every deal, all 32 ways to keep cards), not copied:

- The tests recompute all 117 and compare them with the figures published by the Wizard of Odds. All agree to six decimals.
- **Reel Poker** returns the same as Hands. Each line is dealt like an ordinary draw; only the swings differ.
- **Lucky Times** returns 1.00278 times the plain game: (1 + 3.05/15) x 5/6.
- **Carry X** needs its own strategy, because a likely win is worth more than its pay. The return is computed for perfect play that
  takes this into account, and comes out within 0.003 percentage points below the published returns of the same kind of game.
  **On generous tables it is above 100%**, for example 100.45% to 100.57% on 9/6 Jacks or Better. The operator's page warns about
  this.

These are long-run averages for perfect play. Most players keep the wrong cards now and then and get less.

At about 500 hands an hour, a usual pace, a 99.5% game keeps 2.5 coins an hour for every coin bet per hand. The app does not slow
play down to that pace: a tap ends the animation, except with restricted play switched on.

## Operator settings

`Profile > Video poker pay tables`, for accounts with the administrator flag (`npm run admin` in `demo/`, see the README):

- Choose the pay table of each game, open or close a game, or set every game to its best table at or below a target return.
- Only tables in the catalogue can be chosen. There is no free entry of pays, so the return shown is always the tested one.
- A change holds from the next deal. The pay table is part of the bet the server records (`vp:<game>:<table>:<way><lines>:c<coins>:v<value>`),
  so a hand already dealt is paid by the table it was dealt under, and a bet opened under the old table is refused with
  `PAY_TABLE_CHANGED` and nothing charged.
- Each change is written to the audit log, in the same transaction, with the account, time, old and new setting.

A licensed operator would need more than this: approval of each change by the regulator's rules, a delay with nobody
playing, and signs on the machine. None of that is simulated.

## Fairness

The server commits to the hash of its seed before the deal. From the two seeds follow the shuffle (`keccak256` Fisher-Yates, 52, 53
or 54 cards) and every other choice, one hash per label: `keccak256(serverSeed:clientSeed:0:label) mod n`. The labels are
`hand<n>:<k>` for the k-th card drawn to hand n + 1, `times` and `times:size`. After the draw the app rebuilds every card, line, multiplier
and pay on the device. Carry X multipliers come from the hand before and are taken as shown at the deal.
A hand picked up again after the app was closed is shown as "not checked", because the device no longer has its own note of the bet.

## Code

| Where | What |
|---|---|
| `backend/src/videopoker/engine.ts` | Hands, pays, bets and the draw. The app has the same file in `mobile/src/services/videoPoker/`. |
| `backend/src/videopoker/catalogue.ts` | Games and pay tables |
| `backend/src/videopoker/analyse.ts` | The exact returns |
| `backend/src/services/pokerSettings.ts` | The operator's choices |
| `backend/scripts/poker.ts` | `npm run poker -- returns` recomputes the returns file, `npm run poker -- sync` copies the shared files to the app |

To add a pay table: add it to `catalogue.ts` with its published return, then run `returns` and `sync`. The tests fail until the
computed return matches the published one.

## Sources

Pay tables and returns: [Wizard of Odds](https://wizardofodds.com/games/video-poker/tables/), with its pages on
[Ultimate X](https://wizardofodds.com/games/video-poker/tables/ultimate-x/) and
[Super Times Pay](https://wizardofodds.com/games/video-poker/tables/super-times-pay/). Pace of play:
[Las Vegas Advisor](https://www.lasvegasadvisor.com/question/video-poker-speed/).
