/** A video poker hand as stored with its session. The cards follow from the seeds, so only the player's part is kept. */
export interface HandRecord {
  handNumber: number;
  deck: number[]; // the five dealt cards
  times: number[]; // multiplier per line
  holds: boolean[]; // set at draw time
  rank: string | null; // pay row of the first line, "LOSE" for none; null until draw
  payout: number;
}

export interface JwtPayload {
  userId: string;
  walletAddress: string;
  // NOTE (FABLE-2026-07 H-3): admin authority is intentionally NOT carried in the
  // token. It is decided server-side from User.isAdmin on every admin request.
  // Do not add an `isAdmin` claim here — a token must never be able to assert its
  // own privilege level.
  // Standard claims set by jwt.sign (M-7): jti is the revocation handle checked
  // against RevokedToken on every request. Absent on tokens issued before M-7.
  jti?: string;
  iat?: number;
  exp?: number;
}

export type Address = `0x${string}`;

export type AttestationPlatform = "ios" | "android";
