// Make a player of the running demo an operator, who can then choose the video poker pay tables in the app:
//   npm run admin                    list the players who have signed in
//   npm run admin -- 0x1234...       make this one an operator
//   npm run admin -- 0x1234... off   take it away again
// It writes to the demo's own database on this computer. There is no way to do this from the app or over the network.
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const at = path.join(here, ".data/running.json");
if (!existsSync(at)) fail('Start the demo first: "npm start".');
const { databaseUrl } = JSON.parse(readFileSync(at, "utf8"));
if (!/^postgresql:\/\/[^@]+@127\.0\.0\.1:\d+\/aurum_demo$/.test(databaseUrl)) fail("This only works on the demo's own database.");
const { PrismaClient } = createRequire(path.join(here, "../backend/package.json"))("@prisma/client");
const db = new PrismaClient({ datasourceUrl: databaseUrl, log: [] });

function fail(why) { console.error(why); process.exit(1); }

const [address, off] = process.argv.slice(2);
try {
  if (!address) {
    const players = await db.user.findMany({ orderBy: { createdAt: "desc" }, take: 20, select: { walletAddress: true, isAdmin: true, createdAt: true } });
    console.log(players.length ? "Players, newest first:" : "Nobody has signed in yet. Open the app and sign in, then run this again.");
    for (const p of players) console.log(`  ${p.walletAddress}  ${p.createdAt.toLocaleTimeString()}${p.isAdmin ? "  operator" : ""}`);
    if (players.length) console.log("\nThe address of the player you are using is on the app's Profile page.\nMake one an operator:  npm run admin -- <address>");
  } else {
    if (!/^0x[0-9a-fA-F]{40}$/.test(address) || (off && off !== "off")) fail("Use: npm run admin -- <address> [off]");
    const user = await db.user.findFirst({ where: { walletAddress: { equals: address, mode: "insensitive" } } });
    if (!user) fail("No player with this address has signed in since the demo started. Every start is a clean slate.");
    const isAdmin = off !== "off";
    await db.$transaction([
      db.user.update({ where: { id: user.id }, data: { isAdmin } }),
      db.adminAuditLog.create({ data: { adminUserId: user.id, action: isAdmin ? "grant-operator" : "revoke-operator", detail: { by: "demo command line" }, ip: null } }),
    ]);
    console.log(isAdmin ? "Done. Open Profile in the app: there is now an Operator section." : "Done. This player is no longer an operator.");
  }
} catch (e) {
  fail(/reach database|ECONNREFUSED/i.test(String(e)) ? "The demo is not running. Start it with \"npm start\"." : String(e?.message ?? e));
} finally {
  await db.$disconnect();
}
