import { prisma } from "../db/client.js";
import { GAMES, type PokerGame } from "../videopoker/catalogue.js";
import { gameOf, tableOf } from "../videopoker/engine.js";
import { RETURNS } from "../videopoker/returns.js";

// Which pay table each video poker game uses. Read from the database for every
// hand, so a change holds from the next deal on; hands already dealt finish under
// the table they were dealt with (it is part of their game type).

export interface PokerChoice { table: string; open: boolean }

const choice = (game: PokerGame, row?: { tableId: string; open: boolean } | null): PokerChoice => ({
  // A table that has since been taken out of the catalogue falls back to the starting one.
  table: row && tableOf(game, row.tableId) ? row.tableId : game.start,
  open: row?.open ?? true,
});

export async function currentTable(gameId: string): Promise<PokerChoice | null> {
  const game = gameOf(gameId);
  return game ? choice(game, await prisma.pokerSetting.findUnique({ where: { gameId } })) : null;
}

export async function pokerSettings(): Promise<Record<string, PokerChoice>> {
  const rows = new Map((await prisma.pokerSetting.findMany()).map((r) => [r.gameId, r]));
  return Object.fromEntries(GAMES.map((g) => [g.id, choice(g, rows.get(g.id))]));
}

/** The table with the highest return that is not above the target; the lowest one if all are. */
export function tableNearest(game: PokerGame, target: number): string {
  const byReturn = [...game.tables].sort((a, b) => RETURNS[game.id]![b.id]!.rtp - RETURNS[game.id]![a.id]!.rtp);
  return (byReturn.find((t) => RETURNS[game.id]![t.id]!.rtp <= target + 1e-9) ?? byReturn.at(-1)!).id;
}

/**
 * Change settings and write one audit row per real change, in the same
 * transaction: a pay table never changes without a record of who did it.
 */
export async function changePokerSettings(adminUserId: string, changes: { game: string; table?: string; open?: boolean }[], ip?: string): Promise<Record<string, PokerChoice>> {
  await prisma.$transaction(async (tx) => {
    // One change at a time, so that "from" in the record is always what was there.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('poker-settings'))`;
    for (const c of changes) {
      const game = gameOf(c.game)!;
      const from = choice(game, await tx.pokerSetting.findUnique({ where: { gameId: game.id } }));
      const to = { table: c.table ?? from.table, open: c.open ?? from.open };
      if (to.table === from.table && to.open === from.open) continue;
      const row = { tableId: to.table, open: to.open };
      await tx.pokerSetting.upsert({ where: { gameId: game.id }, create: { gameId: game.id, ...row }, update: row });
      await tx.adminAuditLog.create({ data: { adminUserId, action: "set-poker-table", detail: { game: game.id, from: { ...from }, to }, ip: ip ?? null } });
    }
  });
  return pokerSettings();
}
