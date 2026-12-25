// Installs all three packages side by side, then generates the Prisma client.
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const run = (cwd, cmd) => new Promise((ok, no) =>
  spawn(cmd, { cwd: path.join(root, cwd), shell: true, stdio: "inherit" }).on("exit", (c) => (c ? no(new Error(`${cwd}: ${cmd} failed (${c})`)) : ok())));
await Promise.all([run("contracts", "npm ci --no-audit --no-fund"), run("backend", "npm ci --no-audit --no-fund").then(() => run("backend", "npx prisma generate")), run("mobile", "npm ci --no-audit --no-fund")]);
console.log("Setup complete. Start the demo with: npm start");
