// Preloaded into the API and chain (node -r). Their stdin is a pipe from start.mjs, so it closes when the launcher goes
// away for any reason, such as a closed terminal window. Without this they would keep running and hold their ports.
process.stdin.on("error", () => {}).on("close", () => process.exit(0)).resume();
