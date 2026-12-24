import { Router } from "express";
import { z } from "zod";
import { config } from "../config/index.js";
import { GAME_FOLDERS, loadSlotLibrary, resolveSlot, type LoadedSlot } from "../slotgames/library.js";
import { oneShotGame } from "./oneShotGame.js";

// Every slot folder gets the same routes. Adding a game adds no code here.

const summary = (s: LoadedSlot) => ({
  id: s.id,
  title: s.title,
  minBet: Math.min(...s.game.bets.map((b) => b.credits)),
  maxBet: Math.max(...s.game.bets.map((b) => b.credits)),
  lines: s.game.lines.length,
  features: s.game.features,
  rtp: s.math.rtp,
  palette: s.palette,
  names: s.names,
  /** Art by id, with the file type so a phone knows how to draw it. */
  art: Object.fromEntries([...s.art].map(([id, a]) => [id, a.type])),
  anim: s.anim,
  ambient: s.ambient,
});

export default function slotGameRoutes(library = loadSlotLibrary(config.NODE_ENV === "test" ? GAME_FOLDERS.slice(0, 1) : GAME_FOLDERS)): Router {
  const router = Router();
  router.get("/", (_req, res) => res.json({ games: library.map(summary) }));

  for (const slot of library) {
    const { id, game } = slot;
    router.get(`/${id}`, (_req, res) => res.json({ ...summary(slot), math: slot.math, config: slot.configText, configHash: slot.configHash }));
    router.get(`/${id}/art/:asset`, (req, res) => {
      const art = slot.art.get(req.params.asset);
      if (!art) return void res.status(404).json({ error: "No such picture" });
      // An SVG opened on its own is a page: no scripts, and never guessed to be anything else.
      res.set({ "Content-Type": art.type, "Cache-Control": "public, max-age=3600", "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox", "X-Content-Type-Options": "nosniff", "Cross-Origin-Resource-Policy": "cross-origin" });
      res.sendFile(art.file, { dotfiles: "allow" });
    });

    const stakes = game.bets.map((b) => b.credits);
    router.use(
      `/${id}`,
      oneShotGame<{ amount: number }>({
        gameType: `slots-${id.replaceAll("_", "-")}`,
        label: slot.title,
        bets: z.array(z.object({ amount: z.number().int().refine((n) => stakes.includes(n), `bet must be one of ${stakes.join(", ")}`) })).length(1),
        maxTotal: Math.max(...stakes),
        preview: () => ({ configHash: slot.configHash }),
        resolve({ serverSeed, clientSeed }, nonce, bets) {
          const round = resolveSlot(slot, bets[0]!.amount, serverSeed, clientSeed, nonce);
          return { totalWagered: round.bet, totalReturn: round.total, outcome: { round, results: [{ payout: round.total }] } };
        },
      }),
    );
  }
  return router;
}
