import "./config/index.js"; // crash-fast env validation
import { config } from "./config/index.js";
import { createApp } from "./app.js";
import { prisma } from "./db/client.js";
import { drainBackground } from "./services/background.js";
import { startChainWorker } from "./services/chainWorker.js";
import { assertDemoChain } from "./services/demoChainCheck.js";
import { installRecordGuard } from "./services/playRecord.js";

async function main(): Promise<void> {
  await assertDemoChain();
  await prisma.$connect();
  await installRecordGuard();

  const app = createApp();
  // Mint, purchase-commitment and voucher-status worker: reconciles on boot, then on an interval.
  const stopChainWorker = startChainWorker();
  const server = app.listen(config.PORT, config.HOST, () => {
    console.log(`Aurum demo backend listening on http://${config.HOST}:${config.PORT} (simulated value only)`);
  });
  server.on("error", (err) => {
    console.error(`Could not listen on ${config.HOST}:${config.PORT}: ${err.message}`);
    process.exit(1);
  });

  let stopping = false;
  const shutdown = async () => {
    if (stopping) return;
    stopping = true;
    // Jobs are durable DB rows (NFTVoucher / SimulatedPurchase); nothing to flush.
    // Finish any in-flight chain send, then hand the minter lease to the next instance.
    await stopChainWorker();
    server.close(async () => {
      await drainBackground();
      await prisma.$disconnect();
      process.exit(0);
    });
  };
  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
