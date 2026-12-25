import { deleteItem, getItem, setItem } from "./secureStorage";

// Provably fair only holds if the server fixed its seed BEFORE it saw ours. For
// every session this records whether the seed hash the server used is the one it
// had already published when we generated the client seed.
//   checked    it matched the published commitment
//   mismatch   it did not: the round must be shown as failed
//   unchecked  nothing was published beforehand (first round, or unreadable)
export type Commitment = "checked" | "mismatch" | "unchecked";

export type FairStatus = "verified" | "unchecked" | "failed";

/** The one rule every game uses: never "verified" without a prior commitment. */
export function fairStatus(outcomeOk: boolean, commitment: Commitment): FairStatus {
  if (!outcomeOk || commitment === "mismatch") return "failed";
  return commitment === "checked" ? "verified" : "unchecked";
}

export const COMMITMENT_COPY = {
  unchecked: "The results match the revealed seed, but no seed fingerprint was published to this device before the round, so the commitment was not checked.",
  mismatch: "The server's seed fingerprint did not match the one it published before this round. Do not trust this result.",
} as const;

const results = new Map<string, Commitment>();
const key = (userId: string) => `demo.commitment.v1.${userId.replace(/[^A-Za-z0-9._-]/g, "_")}`;
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

export const commitmentFor = (serverSeedHash: string): Commitment => results.get(serverSeedHash) ?? "unchecked";

export async function storedCommitment(userId: string): Promise<string | null> {
  return (await getItem(key(userId)).catch(() => null)) || null;
}

export async function rememberCommitment(userId: string, hash: string | null | undefined): Promise<void> {
  await (hash ? setItem(key(userId), hash) : deleteItem(key(userId))).catch(() => undefined);
}

let queue: Promise<unknown> = Promise.resolve();

/** Body field that makes the server refuse to start on any other seed. */
export const expecting = (hash: string | undefined) => (hash && /^0x[0-9a-f]{64}$/.test(hash) ? { expectedServerSeedHash: hash } : {});

const isStale = (e: unknown) => (e as { code?: string } | null)?.code === "SEED_COMMITMENT_STALE";

/**
 * Runs one start-session. The published commitment is re-read first (another
 * device may have moved the chain on), and starts are serialised so two games on
 * this device cannot interleave between the read and the start. `start` must
 * create the client seed itself, after this has read the commitment. If another
 * device took that seed first the server refuses, and we read again and retry
 * (with a new client seed, since the refused one has been seen).
 */
export function withCommitment<T extends { serverSeedHash: string; nextServerSeedHash?: string | null }>(
  userId: string,
  readPublished: () => Promise<string | null>,
  start: (expected: string | undefined) => Promise<T>,
): Promise<T> {
  const run = async () => {
    let published: string | null = null;
    let session: T | undefined;
    let offered: string | null = null; // from a stale-commitment refusal
    for (let attempt = 1; !session; attempt++) {
      published = (await readPublished().catch(() => null)) || offered || (await storedCommitment(userId));
      // Never send a client seed without holding the server's commitment first.
      if (!published) throw new Error("Couldn't read the server's seed commitment. Check the connection and try again.");
      try {
        session = await start(published);
      } catch (e) {
        if (!isStale(e) || attempt >= 3) throw e;
        offered = (e as { body?: { nextServerSeedHash?: string } }).body?.nextServerSeedHash ?? null;
      }
    }
    results.set(session.serverSeedHash, same(published!, session.serverSeedHash) ? "checked" : "mismatch");
    await rememberCommitment(userId, session.nextServerSeedHash);
    return session;
  };
  const next = queue.then(run, run);
  queue = next.catch(() => undefined);
  return next;
}

/** Test seam. */
export function resetCommitments(): void {
  results.clear();
  queue = Promise.resolve();
}
