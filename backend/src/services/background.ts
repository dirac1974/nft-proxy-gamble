// Registry for work a request starts but does not wait for (analytics, chain
// worker kicks). Tracking it means shutdown can let it finish before the
// database connection closes, instead of leaving it to fail afterwards.

const inFlight = new Set<Promise<unknown>>();

export function runInBackground(label: string, work: () => Promise<unknown>): void {
  const p: Promise<unknown> = Promise.resolve()
    .then(work)
    .catch((err) => console.error(`[background] ${label} failed`, err))
    .finally(() => inFlight.delete(p));
  inFlight.add(p);
}

/** Resolves once everything started so far, and anything it started in turn, has settled. */
export async function drainBackground(): Promise<void> {
  while (inFlight.size > 0) await Promise.all([...inFlight]);
}
