# Aurum: licensed-gaming demo with auditable NFT vouchers

> **Demo. No real money.** A live version of this product would be gambling and would need a gambling licence
> wherever it is offered. This branch cannot take payments, use a public blockchain or pay out anything of value.

Aurum is a working proof of concept of an online casino whose cash-out vouchers are ERC-1155 NFTs. Each voucher
carries its own on-chain metadata and the hash of a **play record**: every round played, every coin staked and won since
the last cash-out. Anyone holding the voucher can recompute that hash and check it against the chain.

It exists to be assessed by a gaming lawyer, a regulator or a licensed operator before any decision about a live product.

## Run it

Needs Node 20 or later. No Docker, database install, wallet, API key or test-token faucet.

```bash
cd demo
npm install
npm run setup     # installs the three packages
npm start         # http://localhost:3000
```

`npm start` runs a private Postgres, an in-memory blockchain, the contracts, the API and the web app. Each start is a
clean slate. `npm start -- --lan` also lets a phone on your network connect.

## The loop

1. Create a demo wallet (a throwaway key made on your device), or connect MetaMask or another browser wallet.
2. Pass three **simulated** licence checks: age, region, identity. Unlicensed regions are refused.
3. Make a **simulated** purchase. 100 coins = 1.00 DEMO credit, always at par.
4. Play [video poker](docs/VIDEO_POKER.md) (23 games, up to 100 hands, reels and multipliers), blackjack, baccarat, European roulette, keno, keno x4, a 243-ways slot, a
   six-horse mechanical derby, or any slot you add as a folder.
5. Cash out. The operator mints an ERC-1155 voucher. Its on-chain metadata holds your coins, the games and rounds played,
   coins staked and won, and the hash of your full play record.
6. Verify the record, transfer the voucher, or redeem it for DEMO credits, which are worthless.

## Operator settings

An operator chooses the pay table, and so the return, of each video poker game inside the app. Sign in, copy your address
from **Profile**, and in `demo/` run:

```bash
npm run admin -- 0xYourAddress      # add "off" to take it away again
```

**Profile** then shows **Video poker pay tables**. Only published pay tables can be chosen, a change holds from the next deal,
and every change is kept with who made it. The app itself has no way to make anyone an operator.

## MetaMask and other wallets

Open the web app at `http://localhost:3000`, press **Connect wallet** and pick your extension. Any wallet that supports
EIP-6963 is listed (MetaMask, Rabby, Coinbase Wallet, Brave and others). It adds a test network, "Aurum demo (no real
value)", that runs only on your computer. Gas is free, so the account needs no funds. **Use an account that holds nothing
of value.**

- MetaMask asks four times on the first connection: share the account, add the network, allow the account on that network,
  sign in. After that, only to redeem or send.
- Each `npm start` makes a new chain. Connect again and play on; NFTs and activity from the earlier run stay listed in the
  wallet until you clear them there.
- Smart-contract accounts can't sign in. The phone apps use the built-in demo wallet only.

## Layout

| Folder | What it is |
|---|---|
| `contracts/` | `DemoPlayVoucher` (ERC-1155) and `DemoCredit`, both locked to local chain id 31337 |
| `backend/` | Server-authoritative games, ledger, play records, licence gates, mint worker |
| `mobile/` | One Expo codebase for web, Android and iOS |
| `games/` | Slot games as folders of rules and art. [Add one without writing code](docs/SLOT_GAMES.md) |
| `demo/` | One-command launcher, end-to-end tests, game-maths verification (`demo/math`) |

## Phone builds

The **Demo apps** GitHub Action builds an Android APK and an iOS *simulator* app as downloadable artifacts. Installing on a
physical iPhone needs an Apple developer account and signing, which this repo does not include.

The same Action then installs each app on an Android emulator and an iPhone simulator and plays the loop against the real
stack (`demo/e2e/phone-loop.yaml`): sign up, licence checks, buy, blackjack, both slots, video poker, cash out, verify. Its screenshots are in
the `android-play` and `ios-play` artifacts.

To use a real Android phone, install the APK, run `npm start -- --lan`, and enter the address it prints in the app.

## Tests

```bash
cd contracts && npm test
cd demo && npm run db            # leave running, then in another terminal:
./demo/test-backend.sh
cd mobile && npm test
cd demo && npm run test:api      # full loop against a running demo
cd demo && npm run test:browser  # the same loop through the real web app
EDGE=1 npm run test:browser      # again at the smallest and largest sizes, reduced motion on
npm run test:keyboard            # again with no mouse or touch
npm run test:wallet              # connecting, cancelling and sending with stand-in browser wallets
```

## Before anything real

This is a list of what does not exist yet, not a launch plan: a licence in each market, legal advice, real identity, age and
location checks, a payment provider that accepts licensed gambling, independent lab testing of the games and RNG,
an external contract audit, production key management, and app-store approval under the stores' gambling rules.

See `docs/DEMO_SPEC.md` (binding spec), `docs/BUSINESS_RULES.md`, `docs/NFT_SPEC.md` and `docs/PROVABLY_FAIR.md`.
Older planning documents are kept in `docs/archive/` for history; they describe an earlier plan and are not current.

MIT licensed. See `LICENSE.md`.
