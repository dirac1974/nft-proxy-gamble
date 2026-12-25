import React from "react";
import { act, fireEvent, render, within } from "@testing-library/react-native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { SafeAreaProvider } from "react-native-safe-area-context";
import vectors from "./pokerVectors.json";

jest.mock("react-native-reanimated", () => require("react-native-reanimated/mock"));
jest.mock("expo-router", () => ({ router: { back: jest.fn(), canGoBack: () => true, replace: jest.fn() } }));
jest.mock("expo-blur", () => ({ BlurView: () => null }));
jest.mock("@/services/soundService", () => ({ preloadGroup: jest.fn(() => Promise.resolve()), playSound: jest.fn(() => Promise.resolve()), playBetBeep: jest.fn(() => Promise.resolve()) }));
jest.mock("@/services/api", () => ({
  balanceApi: { get: jest.fn(() => Promise.resolve(5000)) },
  gameApi: { tables: jest.fn(), carry: jest.fn(), open: jest.fn(), startSession: jest.fn(), deal: jest.fn(), draw: jest.fn(), settled: jest.fn() },
  adminApi: { isAdmin: jest.fn(), poker: jest.fn(), setPoker: jest.fn(), setPokerReturn: jest.fn() },
}));
const auth = { isAuthenticated: true, address: "0xabc" };
jest.mock("@/stores/walletStore", () => ({ useWalletStore: (sel?: (s: unknown) => unknown) => (sel ? sel(auth) : auth) }));

import VideoPokerScreen from "@/app/games/video-poker";
import AdminScreen from "@/app/admin";
import { adminApi, balanceApi, gameApi } from "@/services/api";
import { rememberCommitment } from "@/services/commitment";
import { playSound } from "@/services/soundService";
import { GAMES } from "@/services/videoPoker/catalogue";
import { readPlayId, type ModeId } from "@/services/videoPoker/engine";
import { stakeOf } from "@/services/videoPoker/bets";
import { useGameStore } from "@/stores/gameStore";
import { useUiStore } from "@/stores/uiStore";

type Vector = (typeof vectors)[number];
const api = gameApi as jest.Mocked<typeof gameApi>;
const admin = adminApi as jest.Mocked<typeof adminApi>;
const start = () => Object.fromEntries(GAMES.map((g) => [g.id, { table: g.start, open: true }]));
const clients: QueryClient[] = [];

async function show(Screen: React.ComponentType) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  clients.push(qc);
  const ui = render(
    <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
      <QueryClientProvider client={qc}><Screen /></QueryClientProvider>
    </SafeAreaProvider>,
  );
  await act(() => jest.advanceTimersByTimeAsync(50));
  return ui;
}
const wait = (ms: number) => act(() => jest.advanceTimersByTimeAsync(ms));

/** The server's side of one hand. */
function serve(v: Vector) {
  const bet = readPlayId(v.gameType)!;
  api.tables.mockResolvedValue({ ...start(), [bet.game]: { table: bet.table, open: true } });
  api.startSession.mockResolvedValue({ sessionId: "s1", gameType: v.gameType, stake: stakeOf(bet), serverSeedHash: v.serverSeedHash, clientSeed: v.clientSeed });
  api.deal.mockResolvedValue({ dealtCards: v.dealt, times: v.times });
  api.carry.mockResolvedValue(v.times);
  api.draw.mockResolvedValue({ serverSeed: v.serverSeed, holds: v.holds, lines: v.lines, window: v.window, payout: v.payout, newBalance: 5000 - stakeOf(bet) + v.payout });
  const { table: _table, ...chosen } = bet;
  useGameStore.getState().setPoker(chosen);
  return bet;
}
const pick = (mode: ModeId, lines: number, more: (v: Vector) => boolean = () => true) => (vectors as Vector[]).find((v) => { const b = readPlayId(v.gameType)!; return b.mode === mode && b.lines === lines && more(v); })!;

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  (balanceApi.get as jest.Mock).mockResolvedValue(5000);
  api.open.mockResolvedValue(null);
  api.tables.mockResolvedValue(start());
});
afterEach(() => {
  clients.splice(0).forEach((c) => c.clear());
  jest.useRealTimers();
});

describe("video poker", () => {
  it.each([
    ["hands", 1], ["hands", 3], ["hands", 10], ["hands", 100], ["reel", 9], ["reel", 20], ["times", 3], ["carry", 3], ["carry", 10],
  ] as [ModeId, number][])("%s × %i: from the menu to a paid and checked hand", async (mode, lines) => {
    const v = pick(mode, lines, (x) => x.payout > 0) ?? pick(mode, lines);
    const bet = serve(v), stake = stakeOf(bet);
    const ui = await show(VideoPokerScreen);
    fireEvent.press(ui.getByTestId(`poker-game-${bet.game}`));
    await wait(50);
    expect(ui.queryAllByTestId(/^mini-hand-/)).toHaveLength(mode === "reel" ? 0 : lines - 1);

    fireEvent.press(ui.getByTestId("deal-button"));
    await wait(900);
    expect(api.startSession).toHaveBeenCalledWith(bet);
    expect(ui.getByTestId("meter-credit")).toHaveTextContent((5000 - stake).toLocaleString("en-US"));
    v.holds.forEach((h, i) => { if (h) fireEvent.press(ui.getByTestId(i % 2 ? `hold-${i}` : `card-${i}`)); });
    fireEvent.press(ui.getByTestId("draw-button"));
    await wait(9000);
    expect(api.draw).toHaveBeenCalledWith("s1", v.holds);
    expect(ui.getByTestId("meter-win")).toHaveTextContent(v.payout.toLocaleString("en-US"));
    expect(ui.getByTestId("meter-credit")).toHaveTextContent((5000 - stake + v.payout).toLocaleString("en-US"));
    expect(ui.getByText(/^Fairness (verified|not checked)|not checked/i)).toBeTruthy();
    expect(ui.queryByText(/failed/i)).toBeNull();
    expect(ui.getByTestId("deal-button")).toBeTruthy();
  });

  it("does not celebrate a hand that returned less than the bet", async () => {
    const v = (vectors as Vector[]).find((x) => { const b = readPlayId(x.gameType)!; return b.lines > 1 && x.payout > 0 && x.payout < stakeOf(b) && b.lines <= 10; })!;
    const bet = serve(v);
    const ui = await show(VideoPokerScreen);
    fireEvent.press(ui.getByTestId(`poker-game-${bet.game}`));
    fireEvent.press(ui.getByTestId("deal-button"));
    await wait(900);
    v.holds.forEach((h, i) => { if (h) fireEvent.press(ui.getByTestId(`hold-${i}`)); });
    fireEvent.press(ui.getByTestId("draw-button"));
    await wait(9000);
    expect(ui.getByTestId("banner-main")).toHaveTextContent(`Returned ${v.payout} of ${stakeOf(bet)}`);
    expect((playSound as jest.Mock).mock.calls.flat().filter((k) => /^vp_win/.test(k))).toEqual([]);
  });

  it("says when the house changed the pay table, and shows the new one", async () => {
    serve(pick("hands", 1));
    useGameStore.getState().setPoker({ game: "jacks-or-better", coins: 5 });
    api.tables.mockResolvedValue(start());
    const ui = await show(VideoPokerScreen);
    fireEvent.press(ui.getByTestId("poker-game-jacks-or-better"));
    expect(ui.getByTestId("poker-subtitle")).toHaveTextContent(/9\/6 · 99\.54%/);
    api.startSession.mockRejectedValue(Object.assign(new Error("changed"), { status: 409, code: "PAY_TABLE_CHANGED" }));
    api.tables.mockResolvedValue({ ...start(), "jacks-or-better": { table: "6-5", open: true } });
    fireEvent.press(ui.getByTestId("deal-button"));
    await wait(100);
    expect(ui.getByText(/changed this game's pay table/)).toBeTruthy();
    expect(ui.getByTestId("poker-subtitle")).toHaveTextContent(/6\/5 · 95\.00%/);
    expect(ui.getByTestId("meter-credit")).toHaveTextContent("5,000");
  });

  it("bets under the pays on screen, never under others that have come in since", async () => {
    const v = pick("hands", 1, (x) => x.gameType.startsWith("vp:jacks-or-better:9-6"));
    serve(v);
    const ui = await show(VideoPokerScreen);
    fireEvent.press(ui.getByTestId("poker-game-jacks-or-better"));
    fireEvent.press(ui.getByTestId("deal-button"));
    await wait(900);
    fireEvent.press(ui.getByTestId("draw-button"));
    await wait(8000);
    // The result stays up while the house changes the table.
    act(() => { clients.at(-1)!.setQueryData(["poker-tables"], { ...start(), "jacks-or-better": { table: "6-5", open: true } }); });
    expect(ui.getByTestId("poker-subtitle")).toHaveTextContent(/9\/6/);
    api.startSession.mockRejectedValueOnce(Object.assign(new Error("changed"), { status: 409, code: "PAY_TABLE_CHANGED" }));
    api.tables.mockResolvedValue({ ...start(), "jacks-or-better": { table: "6-5", open: true } });
    fireEvent.press(ui.getByTestId("deal-button"));
    await wait(100);
    expect(api.startSession.mock.calls.at(-1)![0].table).toBe("9-6");
    expect(ui.getByTestId("poker-subtitle")).toHaveTextContent(/6\/5/);
  });

  it("shows the hand as it was drawn when only the answer was lost", async () => {
    const v = pick("hands", 3), bet = serve(v);
    const ui = await show(VideoPokerScreen);
    fireEvent.press(ui.getByTestId(`poker-game-${bet.game}`));
    fireEvent.press(ui.getByTestId("deal-button"));
    await wait(900);
    v.holds.forEach((h, i) => { if (h) fireEvent.press(ui.getByTestId(`hold-${i}`)); });
    api.draw.mockRejectedValueOnce(new Error("Network request failed"));
    fireEvent.press(ui.getByTestId("draw-button"));
    await wait(100);
    api.draw.mockRejectedValueOnce(Object.assign(new Error("resolved"), { status: 409 }));
    api.settled.mockResolvedValueOnce({ serverSeed: v.serverSeed, holds: v.holds, lines: v.lines, window: v.window, payout: v.payout, newBalance: 7777 });
    fireEvent.press(ui.getByTestId("draw-button"));
    await wait(8000);
    expect(ui.queryByText(/already finished/)).toBeNull();
    expect(ui.getByTestId("meter-win")).toHaveTextContent(String(v.payout));
    expect(ui.getByTestId("meter-credit")).toHaveTextContent("7,777");
  });

  it("plays a waiting hand by its own game, not by the one just chosen", async () => {
    const other = (vectors as Vector[]).find((x) => /^vp:deuces-wild:[^:]+:hands/.test(x.gameType))!, old = readPlayId(other.gameType)!;
    serve(pick("hands", 1, (x) => x.gameType.startsWith("vp:jacks-or-better")));
    const ui = await show(VideoPokerScreen);
    fireEvent.press(ui.getByTestId("poker-game-jacks-or-better"));
    api.deal.mockRejectedValue(new Error("Network request failed"));
    api.open.mockResolvedValue({ sessionId: "s0", bet: old, stake: stakeOf(old), serverSeedHash: other.serverSeedHash, clientSeed: other.clientSeed, dealtCards: other.dealt, times: other.times });
    fireEvent.press(ui.getByTestId("deal-button"));
    await wait(900);
    expect(ui.getByText("Four deuces", { exact: false })).toBeTruthy();
    expect(useGameStore.getState().poker.game).toBe("deuces-wild");
  });

  it("picks up a hand whose answer was lost, and one left from before", async () => {
    const v = pick("hands", 3), bet = serve(v);
    const waiting = { sessionId: "s1", bet, stake: stakeOf(bet), serverSeedHash: v.serverSeedHash, clientSeed: v.clientSeed, dealtCards: v.dealt, times: v.times };
    api.open.mockResolvedValue(waiting);
    const left = await show(VideoPokerScreen); // straight back to the table, without the menu
    expect(left.getByTestId("draw-button")).toBeTruthy();
    left.unmount();

    api.open.mockResolvedValueOnce(null);
    const ui = await show(VideoPokerScreen);
    fireEvent.press(ui.getByTestId(`poker-game-${bet.game}`));
    api.deal.mockRejectedValue(new Error("Network request failed"));
    fireEvent.press(ui.getByTestId("deal-button"));
    await wait(900);
    expect(ui.getByTestId("draw-button")).toBeTruthy();
    // The draw's answer is lost too: the hand stays, and drawing again finds it finished.
    api.draw.mockRejectedValueOnce(new Error("Network request failed"));
    fireEvent.press(ui.getByTestId("draw-button"));
    await wait(100);
    api.draw.mockRejectedValueOnce(Object.assign(new Error("resolved"), { status: 409 }));
    api.settled.mockRejectedValueOnce(new Error("Network request failed"));
    fireEvent.press(ui.getByTestId("draw-button"));
    await wait(100);
    expect(ui.getByText(/already finished/)).toBeTruthy();
    expect(ui.getByTestId("deal-button")).toBeTruthy();
  });

  it("does not offer closed games, or Carry X where a game has none", async () => {
    api.tables.mockResolvedValue({ ...start(), "bonus-poker": { table: "8-5", open: false } });
    useGameStore.getState().setPoker({ mode: "hands", lines: 1 });
    const ui = await show(VideoPokerScreen);
    expect(within(ui.getByTestId("poker-game-bonus-poker")).getByText("Closed")).toBeTruthy();
    fireEvent.press(ui.getByTestId("poker-game-bonus-poker"));
    expect(ui.getByTestId("poker-menu")).toBeTruthy();
    fireEvent.press(ui.getByTestId("poker-mode-carry"));
    expect(ui.queryByTestId("poker-game-all-american")).toBeNull();
    expect(ui.getAllByTestId(/^poker-game-/)).toHaveLength(9);
  });
});

describe("the operator's page", () => {
  it("is closed to everyone the server refuses", async () => {
    admin.poker.mockRejectedValue(Object.assign(new Error("Admin only"), { status: 403 }));
    const ui = await show(AdminScreen);
    expect(ui.getByText("Operators only")).toBeTruthy();
  });

  it("changes a table and all tables only after asking", async () => {
    admin.poker.mockResolvedValue({ games: start(), history: [{ at: "2026-12-24T00:00:00Z", by: "0x1234567890123456789012345678901234567890", game: "deuces-wild", from: { table: "full-pay", open: true }, to: { table: "25-15-9", open: true } }] });
    admin.setPoker.mockResolvedValue({ games: start() });
    admin.setPokerReturn.mockResolvedValue({ games: start() });
    const ui = await show(AdminScreen);
    expect(within(ui.getByTestId("admin-history")).getByText(/Full pay → 25\/15\/9/)).toBeTruthy();
    fireEvent.press(ui.getByTestId("admin-open-jacks-or-better"));
    expect(within(ui.getByTestId("admin-table-jacks-or-better-8-5")).getByText("97.30%")).toBeTruthy();
    expect(within(ui.getByTestId("admin-table-jacks-or-better-9-6")).getByText(/more than is bet in Carry X/)).toBeTruthy();
    fireEvent.press(ui.getByTestId("admin-table-jacks-or-better-8-5"));
    expect(admin.setPoker).not.toHaveBeenCalled();
    const ask = useUiStore.getState().confirm!;
    expect(ask.body).toContain("9/6 (99.54%) becomes 8/5 (97.30%)");
    await act(async () => ask.onConfirm());
    expect(admin.setPoker).toHaveBeenCalledWith("jacks-or-better", { table: "8-5" });
    fireEvent.press(ui.getByTestId("admin-target-960"));
    expect(admin.setPokerReturn).not.toHaveBeenCalled();
    await act(async () => useUiStore.getState().confirm!.onConfirm());
    expect(admin.setPokerReturn).toHaveBeenCalledWith(0.96);
  });
});
