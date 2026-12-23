import { Router } from "express";
import { requireAuth } from "../middleware/auth.js";
import { currentCommitment, prismaChainStore } from "../services/serverSeedChain.js";

const router = Router();

// GET /fairness/commitment — the commitment the next session (of any game) will
// use, for a reinstalled app, a second device, or after SEED_COMMITMENT_STALE.
router.get("/commitment", requireAuth, async (req, res, next) => {
  try {
    res.json({ nextServerSeedHash: await currentCommitment(prismaChainStore, req.user!.userId) });
  } catch (err) {
    next(err);
  }
});

export default router;
