import { existsSync, readFileSync, readdirSync, realpathSync } from "fs";
import path from "path";
import { keccak256, toUtf8Bytes } from "ethers";
import { hmacUniform } from "../services/slots.js";
import { playSlot, readSlotGame, slotMath, type Draw, type SlotGame, type SlotMath, type SlotRound } from "./engine.js";

// Slots that are only a folder (docs/SLOT_GAMES.md): game.json, game_config.json and an art set.
// games/ is part of the repo; games-local/ is ignored by git, for games that must not be published.

const ROOT = path.resolve(__dirname, "../../..");
export const GAME_FOLDERS = [path.join(ROOT, "games"), path.join(ROOT, "games-local")];

const ART_TYPES: Record<string, string> = { ".svg": "image/svg+xml", ".png": "image/png", ".webp": "image/webp" };
export interface ArtFile {
  file: string;
  type: string;
}
export interface LoadedSlot {
  id: string;
  title: string;
  game: SlotGame;
  math: SlotMath;
  /** The config exactly as on disk. Its hash is shown before every bet, so the rules cannot change unnoticed. */
  configText: string;
  configHash: string;
  palette: Record<string, string>;
  /** What a symbol's picture shows, when the art set says: a studio game can draw its CROWN as a lantern. */
  names: Record<string, string>;
  art: Map<string, ArtFile>;
  /** Art that is a row of equal frames, and how long one loop takes. */
  anim: Record<string, { frames: number; ms: number }>;
  /** What drifts through the scenery. */
  ambient: string | null;
}

const readJson = (file: string): Record<string, unknown> => JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>;

/** A path from a game's own files, which must stay inside its folder even through a link. */
function inside(root: string, from: string, rel: unknown): string | null {
  if (typeof rel !== "string" || !rel) return null;
  const file = path.resolve(from, rel);
  if (!existsSync(file)) return null;
  const real = realpathSync(file);
  return real.startsWith(realpathSync(root) + path.sep) ? real : null;
}

/** Throws with the reason when the folder is not a game this app can play. */
export function loadSlotFolder(dir: string): LoadedSlot {
  const manifest = readJson(path.join(dir, "game.json"));
  const paths = (manifest.paths ?? {}) as Record<string, unknown>;
  const configFile = inside(dir, dir, paths.config ?? "game_config.json");
  if (!configFile) throw new Error("its game config file is missing");
  const configText = readFileSync(configFile, "utf8");
  const game = readSlotGame(JSON.parse(configText));
  if (manifest.game_id !== game.id) throw new Error(`game.json says ${String(manifest.game_id)} but the config says ${game.id}`);

  const art = new Map<string, ArtFile>();
  const names: Record<string, string> = {};
  const anim: LoadedSlot["anim"] = {};
  let ambient: string | null = null;
  let palette: Record<string, string> = {};
  const setFile = inside(dir, dir, paths.art_set);
  if (setFile) {
    const set = readJson(setFile);
    palette = Object.fromEntries(Object.entries((set.palette ?? {}) as object).filter((e): e is [string, string] => typeof e[1] === "string" && /^#[0-9a-f]{6}$/i.test(e[1])));
    if (["bubbles", "embers", "fireflies"].includes(set.ambient as string)) ambient = set.ambient as string;
    const between = (v: unknown, min: number, max: number): v is number => Number.isInteger(v) && (v as number) >= min && (v as number) <= max;
    for (const a of (set.assets ?? []) as { id?: string; file?: string; external?: { file?: string }; extras?: { motif?: unknown }; frames?: unknown; ms?: unknown }[]) {
      // `external` is the finished painting, `file` the drawn version it replaces.
      const painted = inside(dir, path.dirname(setFile), a.external?.file);
      const file = painted ?? inside(dir, path.dirname(setFile), a.file);
      const type = file && ART_TYPES[path.extname(file).toLowerCase()];
      if (file && type && a.id && /^[a-z0-9_]+$/i.test(a.id)) {
        // A strip that does not say how many frames it holds would be drawn squashed.
        const strip = a.id.startsWith("anim_");
        if (strip && !(between(a.frames, 2, 40) && between(a.ms, 100, 20_000))) continue;
        if (strip) anim[a.id] = { frames: a.frames as number, ms: a.ms as number };
        art.set(a.id, { file, type });
      }
      const symbol = game.symbols.find((s) => `sym_${s.toLowerCase()}` === a.id);
      // The motif names the drawing. A painting can show something else, so then the symbol keeps its own name. A wild is always called that.
      if (symbol && symbol !== game.wild && !painted && typeof a.extras?.motif === "string" && /^[a-z0-9_ ]{2,24}$/i.test(a.extras.motif)) names[symbol] = a.extras.motif.replaceAll(" ", "_");
    }
  }
  const title = typeof manifest.title === "string" && manifest.title ? manifest.title.slice(0, 40) : game.id;
  return { id: game.id, title, game, math: slotMath(game), configText, configHash: keccak256(toUtf8Bytes(configText)), palette, names, art, anim, ambient };
}

export function loadSlotLibrary(folders: readonly string[] = GAME_FOLDERS, log: (line: string) => void = console.warn): LoadedSlot[] {
  const found = new Map<string, LoadedSlot>();
  for (const folder of folders) {
    if (!existsSync(folder)) continue;
    for (const name of readdirSync(folder).sort()) {
      const dir = path.join(folder, name);
      if (!existsSync(path.join(dir, "game.json"))) continue;
      try {
        const slot = loadSlotFolder(dir);
        if (found.has(slot.id)) throw new Error(`another folder already holds ${slot.id}`);
        found.set(slot.id, slot);
      } catch (e) {
        log(`[slots] ${name} was left out: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
  }
  return [...found.values()];
}

/** The draws of a round: `${clientSeed}:${nonce}:slot:${label}` keyed by the server seed, as in every other game here. */
export const seededDraw = (serverSeed: string, clientSeed: string, nonce: number): Draw => (label, n) => hmacUniform(serverSeed, `${clientSeed}:${nonce}:slot:${label}`, n);

export const resolveSlot = (slot: LoadedSlot, bet: number, serverSeed: string, clientSeed: string, nonce: number): SlotRound =>
  playSlot(slot.game, bet, seededDraw(serverSeed, clientSeed, nonce));
