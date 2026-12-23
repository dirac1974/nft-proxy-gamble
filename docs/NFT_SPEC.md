# Voucher and play-record spec (demo)

The voucher is a transparent record of a cash-out from a gambling product. It is not a way to present the cash-out as something else.

| | |
|---|---|
| Standard | ERC-1155, one unit per token id |
| Contract | `contracts/src/DemoPlayVoucher.sol` |
| Chain | Local Hardhat chain, id 31337 only. The contract reverts on any other chain. |
| Paid in | `DemoCredit` (DEMO), worthless by design |

## On-chain metadata
`uri(tokenId)` returns the full JSON and image from the contract itself, so there is no metadata server to trust or lose. Attributes: coins,
DEMO value, game, games played, rounds played, coins staked, coins won, status, mint time and record hash. They stay readable after
redemption for audit.

The four play attributes come from one 32-byte word given to `mint` and readable through `playSummaryOf(tokenId)`: rounds (32 bits),
coins staked (96), coins won (96), and one bit per game (32), high bits first. `VoucherRenderer.unpackPlay` decodes it. The word is
zero when nothing was played since the last voucher. The app's Verify button checks these totals against the full record as well as
checking the record's hash.

## Play record
Built in the same database transaction as the cash-out. It covers everything since the player's previous voucher and links to it through
`previousRecordHash`, so the records form a chain with no gaps.

- Contents: totals, purchases, per-game figures, and each settled round with stake, payout, server-seed hash and client seed.
- Canonical form: JSON with sorted keys, no whitespace, integers only, UTC ISO dates.
- `recordHash = keccak256(utf8(canonical))`, passed to `mint` and readable through `recordHashOf(tokenId)`.
- No wallet address or user id inside. The record is public to anyone who knows the token id, and token ids are sequential, so a
  live product would need a privacy review of this choice.

To verify: fetch `GET /vouchers/:tokenId/record`, hash `canonical`, and compare with the chain. The app's **Verify record** button does this on the device.

**What this proves:** the operator has not altered the record since minting. **What it does not prove:** that the record was complete when minted.
A regulator would still need access to the operator's ledger.
