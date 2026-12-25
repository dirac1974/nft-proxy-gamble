import { Router } from "express";
import { findPublicRecord } from "../services/voucherView.js";

const router = Router();

// GET /vouchers/:tokenId/record — public. Hash `canonical` (keccak256 of its
// UTF-8 bytes) and compare with recordHashOf(tokenId) on-chain. A 0x record hash
// works in place of the token id, so previousRecordHash links can be followed.
router.get("/:tokenId/record", async (req, res, next) => {
  try {
    res.json(await findPublicRecord(req.params.tokenId));
  } catch (err) {
    next(err);
  }
});

export default router;
