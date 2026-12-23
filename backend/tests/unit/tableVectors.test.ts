import { readFileSync, writeFileSync } from "fs";
import path from "path";
import { drawCards, playHand } from "../../src/services/baccarat.js";
import { raceCard, raceFinish, returnPer10 } from "../../src/services/derby.js";
import { hashServerSeed } from "../../src/services/videoPoker.js";

// The app replays every round from the revealed seed with its own copy of these
// rules. Both sides test against this file, so neither can drift alone.
// After a deliberate rule change: UPDATE_VECTORS=1 npx jest tests/unit/tableVectors
const FILE = path.resolve(__dirname, "../../../mobile/src/tests/tableVectors.json");

it("the app's test vectors are what these engines produce", () => {
  const vectors = Array.from({ length: 40 }, (_, i) => {
    const serverSeed = `vector-seed-${i}`;
    const clientSeed = `client${i}`;
    const hash = hashServerSeed(serverSeed);
    const weights = raceCard(hash, clientSeed, 0);
    return {
      serverSeed,
      hash,
      clientSeed,
      hand: playHand(drawCards(serverSeed, clientSeed, 0, 6)),
      weights,
      finish: raceFinish(serverSeed, clientSeed, 0, weights),
      quinella12: returnPer10("quinella", [1, 2], weights),
      exacta65: returnPer10("exacta", [6, 5], weights),
    };
  });
  if (process.env.UPDATE_VECTORS) writeFileSync(FILE, `[\n${vectors.map((v) => `  ${JSON.stringify(v)}`).join(",\n")}\n]\n`);
  expect(JSON.parse(readFileSync(FILE, "utf8"))).toEqual(vectors);
});
