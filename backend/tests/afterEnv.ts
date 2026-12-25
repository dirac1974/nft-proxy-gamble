import { drainBackground } from "../src/services/background";
import { prisma } from "../src/db/client";

// Requests start work they do not wait for (analytics, worker kicks). Let it
// finish before the suite's own teardown truncates tables, then close the pool.
afterAll(async () => {
  await drainBackground();
  await prisma.$disconnect?.(); // some unit suites mock the client
});
