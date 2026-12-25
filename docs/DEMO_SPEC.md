# Licensed-gaming demo: build spec

This is the binding spec for the `demo/licensed-simulation` branch. If older docs disagree, this file wins.

## 1. What this is

A complete, working demonstration of a **real-money-style casino that would need a gambling licence**, run
entirely with simulated value. Buy (simulated) -> play -> cash out to an NFT voucher -> transfer -> redeem for a
worthless demo token. It exists so that a lawyer, regulator or licensed operator can assess a working system.

### Hard rules

1. **No real value, by construction.** Only chain id 31337 on a loopback RPC. No mainnet or public testnet
   config, no real USDC addresses, no app-store purchases, no payment provider. Browser wallets may connect, but
   only to chain 31337 through this server's `/rpc` (section 4).
   Live paths are *deleted*, not hidden behind a flag.
2. **Presented honestly.** Staking coins on chance and cashing out is gambling, and the product says so. Never
   write "not gambling", "skill-based", "collectible", "entertainment only" or "regulatory-friendly" as a legal
   position. Standard line: "Demo. No real money. A live version would need a gambling licence."
3. **Cash-out belongs to the operator.** The cashier is openly part of the same system. No separate-business
   exchange, no text suggesting the voucher is something other than a cash-out voucher.
4. The voucher is a **transparent audit record**: what was played, what was staked, what was won.

## 2. Contracts (`contracts/`)

- `src/DemoCredit.sol`: ERC-20, name "Demo Credit (no value)", symbol `DEMO`, 6 decimals, owner-only mint.
- `src/DemoPlayVoucher.sol`: successor of `NFTProxyVoucher.sol` (delete the old one). Keep the hardening:
  timelocked roles, admin can never mint, rolling mint cap, solvency invariant, single-use session ids,
  freeze/quarantine/void, reentrancy guard, emergency-withdraw limits. Rename every USDC identifier to
  credit wording: `creditToken`, `CREDIT_UNITS_PER_COIN = 10_000`, `COINS_PER_CREDIT = 100`,
  `totalLiabilitiesCredits()`.
- Both contracts revert `LocalChainOnly()` in the constructor AND in mint / redeem / token transfer whenever
  `block.chainid != 31337`.
- `mint(address to, uint256 coinAmount, bytes32 gameType, bytes32 sessionId, bytes32 recordHash, bytes32 play) returns (uint256)`;
  `recordHash` must be non-zero. `recordHashOf(tokenId)` view.
  Event: `VoucherMinted(uint256 indexed tokenId, address indexed to, uint256 coinAmount, bytes32 indexed gameType, bytes32 sessionId, bytes32 recordHash)`.
- `redeem(uint256 tokenId)` burns and pays coins * 10_000 raw DEMO units.
  Event `VoucherRedeemed(uint256 indexed tokenId, address indexed redeemer, uint256 creditAmount)`.
  After redeem, `recordHash`, `gameType`, original coin amount and mint time stay readable for audit, but
  `coinBalance(tokenId)` is 0. `statusOf(tokenId)` returns 0 none, 1 live, 2 redeemed, 3 voided, 4 frozen.
- `uri(tokenId)` is fully on-chain: `data:application/json;base64,...` with name, description containing
  "Demo voucher. No monetary value.", an inline SVG image, and attributes: Coins, Demo credit value, Game, Status,
  Minted, Record hash. No external URL.
- `commitPurchase` stays as an event-only audit record, renamed `SimulatedPurchaseCommitted`.
- `hardhat.config.ts`: only `hardhat` and `localhost` networks, chainId 31337, **zero gas price and zero initial base
  fee** so wallets never need funding. No etherscan block, no private-key env.
- `scripts/deploy-demo.ts`: deploys to localhost, funds the voucher float with 10,000,000 DEMO, uses separate
  accounts for deployer / admin / minter / guardian, and writes `deployments/demo.local.json`
  (`{chainId, voucher, credit, admin, minter, guardian, deployedAt}`; no private keys; git-ignored).
- Delete `deployments/amoy.json`, `scripts/deploy.ts`, `scripts/grant-minter.ts`, `.env.example`.

## 3. Backend (`backend/`)

- Config: `POLYGON_RPC` becomes `CHAIN_RPC` (default `http://127.0.0.1:8545`), refused unless the host is loopback.
  At boot the server calls `eth_chainId` and exits unless it is 31337. `SIWE_CHAIN_ID` is fixed at 31337.
  Listen on `127.0.0.1` by default; `DEMO_LAN=true` binds `0.0.0.0` so a phone on the same network can connect.
- Delete Apple/Google receipt verification, `/iap`, `env.production.example` and store credentials config.
- `GET /demo/config` (public): `{ demo: true, notice, chainId, voucherAddress, creditAddress, rpcPath: "/rpc",
  balancePublicKey, coinsPerCredit: 100, packs: [{id, coins, demoPrice}], regions: [{code, name, licensed}] }`.
- `POST /demo/purchase` (auth) `{ packId, idempotencyKey }` -> `{ coinsGranted, simulated: true, ...signBalance }`.
  Same guarantees the IAP route had: atomic, row-locked, deposit limits, exclusion checks, idempotent, ledger row,
  commit job. **Packs sell at par** (100 coins = 1.00 DEMO): 500, 1000, 2500, 5000. Bonus packs are gone because they
  could be cashed out at a profit.
- `POST /rpc`: JSON-RPC proxy to the local chain with a strict method allowlist (read calls,
  `eth_sendRawTransaction`, `eth_estimateGas`, fee methods). Never `eth_sendTransaction`, `eth_accounts`, `hardhat_*`,
  `evm_*`, `debug_*`, `personal_*`. Batch size and body size capped, rate limited.
- **Licence gates (simulated).** `GET /compliance/status`, `POST /compliance/simulate`
  `{ step: "identity" | "age" | "region", region? }`. Stored per user, audited, labelled `simulated: true` in
  every response. Betting and buying need age + region; cash-out also needs identity. Region is an **allowlist**
  (`licensed: true` only), fail closed, HTTP 451 with `code: "REGION_NOT_LICENSED"`; missing steps are 403
  `code: "COMPLIANCE_REQUIRED"` with `missing: [...]`. Regions are fictional: `DEMO-A` "Demo Region A (licensed)",
  `DEMO-B` "Demo Region B (licensed)", `DEMO-X` "Demo Region X (not licensed)". Replaces the country denylist.
- **Play record.** On cash-out, in the same transaction, build the canonical record for the voucher:
  `{ version: 1, voucherId, sessionId, coins, createdAt, previousRecordHash, period: {from, to}, totals: {rounds,
  staked, won, net}, purchases: {count, coins}, games: [{gameType, rounds, staked, won}], rounds: [{id, gameType,
  settledAt, stake, payout, serverSeedHash, clientSeed}] }`, covering everything since the user's previous voucher.
  Canonical JSON = keys sorted, no whitespace, integers only, UTC ISO dates. `recordHash = keccak256(utf8(json))`. Store it
  immutably and pass it to `mint`. No wallet address or user id inside the record.
  If the ledger cannot yet supply a field for a game, add it at settlement; never invent it.
- `GET /vouchers/:tokenId/record` (public) -> `{ record, recordHash, canonical }`. A caller can hash `canonical` and
  compare it with the on-chain `recordHashOf(tokenId)`.
- `/nfts` also returns `recordHash`. Track redeemed / transferred status from chain events so the wallet is truthful.
- Serve the web build when `WEB_DIST` is set (SPA fallback, strict CSP that still allows the app to run, API routes win).

## 4. Client (`mobile/`, one Expo codebase: web, Android, iOS)

- **Browser wallets** (web, on localhost only; `mobile/src/services/browserWallet.ts`): MetaMask and any other extension
  that announces itself through EIP-6963. They may hold real assets, so the client asks for the address, the demo's own
  sign-in message, adding or switching to chain 31337, `redeem` / `safeTransferFrom` on the voucher contract, and listing
  a demo token. No approvals, no typed data, nothing on another chain. Before every transaction it checks that the wallet
  is on 31337 *and* sees a block this server's chain has, since 31337 is every developer's local chain.
  No WalletConnect: it needs an outside relay, and phone wallets refuse a plain-http network that isn't on the phone.
- Remove `expo-iap`, WalletConnect, Polygon chains, polygonscan links, EAS store/submit profiles, `E2E_*` hooks.
- **Demo wallet**: key generated on device with a CSPRNG, kept in SecureStore (native) or localStorage (web), signs
  SIWE and transactions through viem on chain 31337 via `<api>/rpc`. No import of existing keys, no export prompt, with the
  text "Demo wallet. Never send real assets to this address."
- API base: web uses same origin (`EXPO_PUBLIC_API_URL` overrides for dev). Native defaults to `http://10.0.2.2:3000`
  on Android and `http://localhost:3000` on iOS, editable on a "Demo server" screen; accept only loopback or private
  LAN addresses. Everything else comes from `GET /demo/config`; refuse to start unless `demo === true` and
  `chainId === 31337`.
- Always-visible demo ribbon: "DEMO · No real money". Not dismissible.
- Buy sheet = "Simulated purchase". Compliance flow = three labelled simulated checks. Cash-out sheet states the
  full path plainly. Voucher detail shows on-chain metadata, the play record, and a **Verify record** action that
  recomputes the hash on device and compares it with the chain.
- Web is a first-class target: responsive from 360 px to 1920 px, keyboard operable, visible focus, reduced motion
  respected, no console errors. Do not merely stretch the phone layout on desktop.
- Android package / iOS bundle id: `com.example.aurumdemo`.

## 5. Quality bar

- Contracts: coverage thresholds in CI stay (92 / 88 / 95 / 92).
- Every game: RTP derived exactly where possible and cross-checked against the shipped engine.
- Full loop proven by automated browser test against the real stack, not mocks.
- No test deleted merely to make a suite pass. Tests for deleted features go with the feature.
- Report what does not work. Do not mark anything done that was not run.
