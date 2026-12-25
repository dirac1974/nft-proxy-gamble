// Preloaded into the API and chain (node -r). Their stdin is a pipe from start.mjs, so it closes when the launcher goes
// away for any reason, such as a closed terminal window. Without this they would keep running and hold their ports.
// Node 20 also runs preloads in its module-loader thread, whose stdin is always closed, so only the main thread listens.
if (require("node:worker_threads").isMainThread) {
  process.stdin.on("error", () => {}).on("close", () => process.exit(0)).resume();
}
