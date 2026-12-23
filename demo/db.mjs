// Self-contained Postgres for the demo and for local tests. No install, no admin rights.
//   node db.mjs [--port 5432] [--dir .data/pg] [--with-parent]
// Creates the nftp role plus the demo and test databases, then stays in the foreground.
import EmbeddedPostgres from "embedded-postgres";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));

export const DB_USER = "nftp";
export const DB_PASSWORD = "nftp_dev"; // local-only, bound to loopback
export const DATABASES = ["aurum_demo", "nft_proxy_gamble_test"];

export async function startDb({ port = 5432, dir = path.join(here, ".data", "pg"), quiet = true } = {}) {
  const pg = new EmbeddedPostgres({
    databaseDir: dir,
    user: DB_USER,
    password: DB_PASSWORD,
    port,
    persistent: true,
    initdbFlags: ["--encoding=UTF8", "--locale=C"],
    postgresFlags: ["-c", "listen_addresses=127.0.0.1"],
    onLog: quiet ? () => {} : (m) => process.stdout.write(String(m)),
    onError: (m) => process.stderr.write(`${m}\n`),
  });
  if (!existsSync(path.join(dir, "PG_VERSION"))) await pg.initialise();
  try {
    await pg.start();
  } catch (e) {
    // The library rejects with undefined when Postgres itself refuses to start.
    throw e ?? new Error(`Postgres would not start from ${dir}. Is another copy already using that folder?`);
  }
  const client = pg.getPgClient();
  await client.connect();
  try {
    for (const name of DATABASES) {
      const { rowCount } = await client.query("SELECT 1 FROM pg_database WHERE datname = $1", [name]);
      if (!rowCount) await client.query(`CREATE DATABASE "${name}"`);
    }
  } finally {
    await client.end();
  }
  return { stop: () => pg.stop(), url: (name) => `postgresql://${DB_USER}:${DB_PASSWORD}@127.0.0.1:${port}/${name}` };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const arg = (flag, fallback) => {
    const i = process.argv.indexOf(flag);
    return i > 0 ? process.argv[i + 1] : fallback;
  };
  const port = Number(arg("--port", "5432"));
  const db = await startDb({ port, dir: path.resolve(here, arg("--dir", ".data/pg")) });
  console.log(`Postgres ready on 127.0.0.1:${port} (${DATABASES.join(", ")})`);
  const stop = async () => { await db.stop(); process.exit(0); };
  // Under start.mjs, stdin is a pipe that closes when the launcher goes away for any reason, such as a closed terminal
  // window. Stopping from here is a clean shutdown; Postgres left on its own would keep its port and folder.
  // Ctrl+C reaches this process too, but the launcher stops the API and chain first, then closes the pipe.
  if (process.argv.includes("--with-parent")) {
    process.on("SIGINT", () => {});
    process.stdin.on("error", () => {}).on("close", stop).resume();
  } else process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
  setInterval(() => {}, 1 << 30);
}
