// Video poker: work out the returns, or refresh the app's copy of the rules. Run through `npm run poker -- <command>` in demo/.
//   returns   compute every table's exact return and write src/videopoker/returns.ts (about two minutes)
//   sync      copy the rules to the app
import { execFile } from "child_process";
import { readFileSync, writeFileSync } from "fs";
import os from "os";
import path from "path";
import { GAMES } from "../src/videopoker/catalogue.js";
import { carryReturn, countDeals, tableMath } from "../src/videopoker/analyse.js";

const HERE = path.resolve(__dirname, "../src/videopoker");
const APP = path.resolve(__dirname, "../../mobile/src/services/videoPoker");
const [command, only] = process.argv.slice(2);
const round = (x: number) => Number(x.toFixed(6));

function returnsOf(id: string) {
  const game = GAMES.find((g) => g.id === id)!;
  const deals = countDeals(game);
  return Object.fromEntries(game.tables.map((t) => {
    const full = tableMath(deals, t), short = tableMath(deals, t, 1);
    return [t.id, { rtp: round(full.rtp), short: round(short.rtp), sd: round(full.sd), hit: round(full.chance.reduce((a, c) => a + c, 0)), ...(game.carry ? { carry: [3, 5, 10].map((n) => round(carryReturn(deals, t, n))) } : {}) }];
  }));
}

/** The app's bundler wants imports without the file ending; nothing else may differ. */
export const forApp = (source: string) => source.replaceAll(/(from "\.\/\w+)\.js"/g, '$1"');

async function main() {
  if (command === "one") return void process.stdout.write(JSON.stringify(returnsOf(only!)));
  if (command === "returns") {
    const all: Record<string, unknown> = {};
    const waiting = [...GAMES].sort((a, b) => (b.carry ? b.tables.length : 0) - (a.carry ? a.tables.length : 0));
    const work = async () => {
      for (let g = waiting.shift(); g; g = waiting.shift()) {
        const { id } = g;
        all[id] = await new Promise((ok, no) => execFile(process.execPath, [...process.execArgv, __filename, "one", id], { maxBuffer: 1e7 }, (e, out) => (e ? no(e) : ok(JSON.parse(out)))));
        console.log(id);
      }
    };
    await Promise.all(Array.from({ length: Math.max(1, Math.min(6, os.cpus().length >> 1)) }, work));
    const lines = GAMES.map((g) => `  "${g.id}": {\n${Object.entries(all[g.id] as object).map(([t, r]) => `    "${t}": ${JSON.stringify(r).replaceAll(/"(\w+)":/g, " $1: ").replaceAll(",", ", ").replaceAll(/, +/g, ", ").replace("}", " }")},`).join("\n")}\n  },`);
    writeFileSync(path.join(HERE, "returns.ts"), `// Written by \`npm run poker -- returns\` in demo/. Do not edit: the tests recompute these from the pay tables.\n// rtp: exact return with perfect play at five coins. short: at one to four. sd: standard deviation of a hand, in bets.\n// hit: chance that a hand wins anything. carry: return of Carry X with 3, 5 and 10 hands.\nexport interface TableReturns { rtp: number; short: number; sd: number; hit: number; carry?: number[] }\nexport const RETURNS: Record<string, Record<string, TableReturns>> = {\n${lines.join("\n")}\n};\n`);
    return;
  }
  if (command === "sync") {
    for (const f of ["engine.ts", "catalogue.ts", "returns.ts"]) writeFileSync(path.join(APP, f), forApp(readFileSync(path.join(HERE, f), "utf8")));
    return void console.log("The app's copy of the video poker rules is up to date.");
  }
  console.error("Use: returns | sync");
  process.exit(1);
}
void main().catch((e) => { console.error(e); process.exit(1); });
