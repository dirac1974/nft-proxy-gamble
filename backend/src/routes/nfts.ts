import { Router } from "express";
import { requireAuth } from "../middleware/auth.js";
import { AppError } from "../middleware/errorHandler.js";
import { vouchersFor } from "../services/voucherView.js";

const router = Router();

router.get("/", requireAuth, async (req, res, next) => {
  try {
    res.json(await vouchersFor(req.user!.userId, req.user!.walletAddress));
  } catch (err) {
    next(err);
  }
});

router.get("/:id", requireAuth, async (req, res, next) => {
  try {
    const [voucher] = await vouchersFor(req.user!.userId, req.user!.walletAddress, req.params.id);
    if (!voucher) throw new AppError(404, "Voucher not found");
    res.json(voucher);
  } catch (err) {
    next(err);
  }
});

export default router;
