# Business rules (demo)

**Legal position.** Players stake coins on games of chance and can cash out. That is gambling. A live version would operate
only under a gambling licence, in the regions that licence covers. Nothing in the product may suggest otherwise: the voucher
is a cash-out voucher issued and redeemed by the operator, not a collectible sold by someone else.

## Coins and credits
- 100 coins = 1.00 DEMO credit. DEMO credits have no value and exist only on a local chain.
- Simulated packs, all at par: 500, 1,000, 2,500 and 5,000 coins. No bonus coins: the earlier bonus packs could be
  bought and cashed out at a profit without playing.
- Cash-out: 100 to 100,000 coins per voucher. No fee. Per-user daily limits apply.

## Licence gates (simulated)
- **Age** and **region** before buying or betting; **identity** as well before cashing out.
- Region is an allowlist. Anything not explicitly licensed is refused.
- A round already staked can always be finished, whatever happens to the player's status.
- The three checks are stand-ins. A live product needs a real provider for each.

## Player protection (enforced on the server)
- Daily deposit and loss limits. Decreases apply at once; increases wait 24 hours.
- Cool-off and self-exclusion, which can be extended but never shortened.
- Reality check showing the session result. Net losses are never presented as wins.

## Operator controls
- Rolling daily mint cap, and a voucher can only be minted if the float already covers it.
- Administrator can never mint. Role grants and float withdrawals are timelocked.
- Freeze, quarantine and void for incidents, all visible on-chain.
