import { Router } from "express";
import { z } from "zod";
import { DEMO_CHAIN_ID, config } from "../config/index.js";
import { moneyPathRateLimit } from "../middleware/attestationRateLimit.js";
import { requireAuth } from "../middleware/auth.js";
import { getBalancePublicKeyHex, signBalance } from "../services/balanceSigning.js";
import { IDEMPOTENCY_KEY_RE } from "../services/cashoutService.js";
import { REGIONS } from "../services/compliance.js";
import { COINS_PER_CREDIT, PACKS, simulatePurchase } from "../services/purchases.js";

const router = Router();

export const DEMO_NOTICE = "Demo. No real money. A live version would need a gambling licence.";

// GET /demo/config — public. Everything a client needs to talk to this demo.
router.get("/config", (_req, res) => {
  res.json({
    demo: true,
    notice: DEMO_NOTICE,
    chainId: DEMO_CHAIN_ID,
    voucherAddress: config.CONTRACT_ADDRESS ?? null,
    creditAddress: config.CREDIT_ADDRESS ?? null,
    rpcPath: "/rpc",
    balancePublicKey: getBalancePublicKeyHex(),
    coinsPerCredit: COINS_PER_CREDIT,
    packs: PACKS,
    regions: REGIONS,
  });
});

const purchaseSchema = z.object({
  packId: z.string().max(64),
  idempotencyKey: z.string().regex(IDEMPOTENCY_KEY_RE),
});

router.post("/purchase", requireAuth, moneyPathRateLimit, async (req, res, next) => {
  try {
    const { packId, idempotencyKey } = purchaseSchema.parse(req.body);
    const userId = req.user!.userId;
    const r = await simulatePurchase(userId, packId, idempotencyKey);
    res.json({ coinsGranted: r.coinsGranted, simulated: true, replayed: r.replayed, ...signBalance(userId, r.coinBalance) });
  } catch (err) {
    next(err);
  }
});

export default router;
