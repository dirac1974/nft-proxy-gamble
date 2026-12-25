# Adding a slot game

A slot is a folder. There is no code to write: the server, the lobby tile, the game screen, the rules sheet, the fairness
check and the NFT play record all work from the folder's files. The files follow the slot studio's game format, so a game
built there can be added as it is.

```bash
cd demo
npm run slots -- check <folder>          # can it be played, and what does it pay back?
npm run slots -- add <folder>            # copy it into games-local/ (this computer only)
npm run slots -- add <folder> --public   # copy it into games/ (part of this public repo)
npm start                                # games are read at start
```

`games-local/` is ignored by git. Use it for any game that must not be published. To remove a game, delete its folder.

## What is in the folder

| File | What it holds |
|---|---|
| `game.json` | `game_id`, `title`, and `paths` to the config and the art set |
| `game_config.json` | The rules and all the numbers: reels, lines, pays, features, bets, maximum win |
| `art_set.json` | The pictures by id, a colour palette, and optionally what each drawing shows (`extras.motif`), used as the symbol's name unless a painting (`external`) replaces the drawing |

`games/tidepool_treasure/` is a complete example made for this repo; its pictures were painted with Google's image generator. Try `npm run slots -- check ../games/tidepool_treasure`.

Art ids the screen uses: `sym_<symbol id in lower case>`, `prize_token`, `jackpot_<name>`, `tide_chest`, `tide_pearl`,
`background_9x16`, `background_16x9`, and the same with `free_games_`, `hold_and_spin_` or `rising_tide_` before the size.
`lobby_tile` is the game's square picture in the lobby; without one, the lobby shows the first symbol over the background.
PNG, WebP and SVG work. A symbol with no picture is shown by name, so a game can be tried before it has art.

Three optional extras make a game livelier:

- **Moving symbols.** An asset `anim_sym_<symbol>` is one picture with all frames side by side, each as large as the still
  symbol. It also needs `frames` (2 to 40) and `ms`, the time for one loop (100 to 20000). It plays while the symbol is part
  of a win, once each time that win is shown, and while a feature is one reel away. Without one, the symbol still beats and glows. Keep the whole strip under 4096 pixels wide, or some phones
  cannot show it.
- **Symbols in flight.** An asset `blur_sym_<symbol>` is the symbol smeared up and down. The reels show it at full speed; 128
  pixels is large enough. Without one, the still picture flies past.
- **`"ambient"`** at the top level of `art_set.json` puts something in the air: `"bubbles"` (with rays of light), `"embers"` or
  `"fireflies"`.

The screen itself sets how a game moves, so every game gets the same treatment (`mobile/src/components/studioslot/timing.ts`):
all reels run at the same speed and stop from left to right. While a reel can still complete a feature it surges, glows and
crawls into place, the symbols already there keep moving, and each further reel waits a little longer. A reel that cannot
complete a feature never does this. Wins are shown together, then line by line, each for as long as its symbols move. A return of the
bet or less is shown quietly, without a win sound. The next spin starts at the earliest 2.5 seconds after the last. With
reduced motion, nothing spins or flies.

## Which rules are supported

- Cyclic weighted reels, up to 8 reels and 6 rows
- Fixed lines paid from the left, best win per line
- One wild that stands in for listed symbols and has no pays of its own
- Free games on their own reels, with an optional fixed multiplier on wins that use a wild
- Hold and spin on the whole board, starting from the symbols that landed, with cash prizes and fixed jackpots
- Rising tide: enough coins anywhere put those coins into a chest, then a fixed number of waves each wash new prizes over the
  whole board. Coins go into the chest, each pearl adds to the chest's multiplier, and fixed prizes are paid on top without
  it. Nothing locks and the number of waves never changes
- A maximum win as a multiple of the bet

Anything else is refused, with the name of the rule: ways, clusters, tumbles, collect, retriggers, growing multipliers,
progressive jackpots, feature buys, a choice of free games. A key the engine does not know is refused too, because it could
change the maths. When the server starts, a game it cannot play is left out and the reason is printed; the others still load.

To support a new rule, change `backend/src/slotgames/engine.ts`: `readSlotGame` (accept it), `playSlot` (play it) and
`slotMath` (its exact return). Then run `npm run slots -- sync`, which copies the engine to the app.

## How the maths is checked

- `check` works out the exact return from the reels and prizes themselves, then plays 400,000 spins and compares the two.
  It fails if they disagree by more than 4 standard errors or if the game pays back more than is staked. The exact figure is
  before the maximum win, which can only lower it.
- The return shown to players is this calculated figure, never the target stated in the config.
- The engine was compared with the studio's own exact model on three games, including the example here as it was with a hold and
  spin (96.074%). Both gave the same figures. The example now has a rising tide instead and returns 95.903%; the studio's
  model does not know that feature, so it is checked by adding up every outcome of a small game in the tests, and by
  simulation. This is a check of the arithmetic, not a certification.

## Fair rounds

Before a bet, the server shows the fingerprint of its secret seed and the fingerprint of the game's config. Every reel stop
and prize is `HMAC-SHA256(serverSeed, "clientSeed:nonce:slot:<what>:<try>")`. After the round the seed is revealed and the
app plays the whole round again with the same engine and rules. A changed reel, payout or rule fails the check.
