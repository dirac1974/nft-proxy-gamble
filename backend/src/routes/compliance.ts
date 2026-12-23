import { Router } from "express";
import { z } from "zod";
import { prisma } from "../db/client.js";
import { requireAuth } from "../middleware/auth.js";
import { AppError } from "../middleware/errorHandler.js";
import { COMPLIANCE_SELECT, REGIONS, complianceStatus, findRegion } from "../services/compliance.js";

const router = Router();

router.get("/status", requireAuth, async (req, res, next) => {
  try {
    const user = await prisma.user.findUnique({ where: { id: req.user!.userId }, select: COMPLIANCE_SELECT });
    if (!user) throw new AppError(404, "User not found");
    res.json(complianceStatus(user));
  } catch (err) {
    next(err);
  }
});

const simulateSchema = z.discriminatedUnion("step", [
  z.object({ step: z.literal("identity") }),
  z.object({ step: z.literal("age") }),
  z.object({ step: z.literal("region"), region: z.string().max(32) }),
]);

// POST /compliance/simulate — marks one simulated check as passed. Choosing an
// unlicensed region is recorded too; the gates then answer 451. The region can be
// chosen again, so the refusal can be demonstrated and undone.
router.post("/simulate", requireAuth, async (req, res, next) => {
  try {
    const body = simulateSchema.parse(req.body);
    const userId = req.user!.userId;
    const now = new Date();
    const region = body.step === "region" ? findRegion(body.region) : undefined;
    if (body.step === "region" && !region) {
      throw new AppError(400, `region must be one of ${REGIONS.map((r) => r.code).join(", ")}`, { code: "UNKNOWN_REGION", simulated: true });
    }
    const data =
      body.step === "identity"
        ? { identityCheckedAt: now }
        : body.step === "age"
          ? { ageCheckedAt: now }
          : { regionCode: region!.code, regionCheckedAt: now };

    const [user] = await prisma.$transaction([
      prisma.user.update({ where: { id: userId }, data, select: COMPLIANCE_SELECT }),
      prisma.complianceEvent.create({
        data: { userId, step: body.step, region: region?.code, licensed: region?.licensed, ip: req.ip ?? null },
      }),
    ]);
    res.json(complianceStatus(user));
  } catch (err) {
    next(err);
  }
});

export default router;
