import type { Prisma } from "@prisma/client";
import { AppError } from "../middleware/errorHandler.js";

// Simulated licence checks. They show where a licensed operator would verify a
// customer; they collect no real identity data and prove nothing about anyone.
//
// Region is an ALLOWLIST: play is refused unless the chosen region is known AND
// licensed. An unknown or withdrawn code is refused, never waved through.

export interface Region {
  code: string;
  name: string;
  licensed: boolean;
}

// Fictional regions only.
export const REGIONS: readonly Region[] = [
  { code: "DEMO-A", name: "Demo Region A (licensed)", licensed: true },
  { code: "DEMO-B", name: "Demo Region B (licensed)", licensed: true },
  { code: "DEMO-X", name: "Demo Region X (not licensed)", licensed: false },
];

export type ComplianceStep = "identity" | "age" | "region";
/** play = betting and buying; cashout additionally needs the identity step. */
export type ComplianceNeed = "play" | "cashout";

const REQUIRED: Record<ComplianceNeed, readonly ComplianceStep[]> = {
  play: ["age", "region"],
  cashout: ["identity", "age", "region"],
};

export const COMPLIANCE_SELECT = {
  identityCheckedAt: true,
  ageCheckedAt: true,
  regionCode: true,
  regionCheckedAt: true,
} as const satisfies Prisma.UserSelect;

export type ComplianceState = Prisma.UserGetPayload<{ select: typeof COMPLIANCE_SELECT }>;

export function findRegion(code: string | null): Region | undefined {
  return REGIONS.find((r) => r.code === code);
}

function missingSteps(s: ComplianceState, need: ComplianceNeed): ComplianceStep[] {
  const done: Record<ComplianceStep, boolean> = {
    identity: s.identityCheckedAt !== null,
    age: s.ageCheckedAt !== null,
    region: s.regionCode !== null,
  };
  return REQUIRED[need].filter((step) => !done[step]);
}

/** The error that stops this user, or null when every required check has passed. */
export function complianceBlock(s: ComplianceState, need: ComplianceNeed): AppError | null {
  if (s.regionCode !== null && findRegion(s.regionCode)?.licensed !== true) {
    return new AppError(451, "This demo region is not licensed. Play, purchases and cash-out are not available there.", {
      code: "REGION_NOT_LICENSED",
      region: s.regionCode,
      simulated: true,
    });
  }
  const missing = missingSteps(s, need);
  if (missing.length === 0) return null;
  return new AppError(403, "Complete the simulated licence checks first.", { code: "COMPLIANCE_REQUIRED", missing, simulated: true });
}

type Db = Pick<Prisma.TransactionClient, "user">;

export async function assertCompliant(db: Db, userId: string, need: ComplianceNeed): Promise<void> {
  const s = await db.user.findUnique({ where: { id: userId }, select: COMPLIANCE_SELECT });
  if (!s) throw new AppError(401, "Unknown account. Sign in again.");
  const block = complianceBlock(s, need);
  if (block) throw block;
}

export function complianceStatus(s: ComplianceState) {
  const region = findRegion(s.regionCode);
  return {
    simulated: true as const,
    notice: "Simulated checks. No real identity, age or location data is collected.",
    identity: s.identityCheckedAt !== null,
    age: s.ageCheckedAt !== null,
    region: s.regionCode,
    regionName: region?.name ?? null,
    regionLicensed: region?.licensed === true,
    canPlay: complianceBlock(s, "play") === null,
    canCashOut: complianceBlock(s, "cashout") === null,
    missing: missingSteps(s, "cashout"),
  };
}
