import { readFileSync } from "fs";
import path from "path";
import React from "react";
import { act, fireEvent, render } from "@testing-library/react-native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { keccak256, stringToBytes } from "viem";

const mockApi = { startSession: jest.fn(), play: jest.fn() };
const mockRequest = jest.fn();
jest.mock("react-native-reanimated", () => require("react-native-reanimated/mock"));
jest.mock("expo-router", () => ({ router: { back: jest.fn(), canGoBack: () => true, replace: jest.fn() }, useLocalSearchParams: () => ({ id: "tidepool_treasure" }) }));
jest.mock("expo-blur", () => ({ BlurView: () => null }));
jest.mock("@/services/soundService", () => ({
  preloadGroup: jest.fn(() => Promise.resolve()),
  playSound: jest.fn(() => Promise.resolve()),
  playVoice: jest.fn(() => Promise.resolve()),
  winSoundFor: jest.fn(() => "lose"),
}));
jest.mock("@/services/api", () => ({
  balanceApi: { get: jest.fn(() => Promise.resolve(500)) },
  oneShotApi: () => mockApi,
  request: (...a: unknown[]) => mockRequest(...a),
}));
// The real API layer records commitments, and it is replaced above. What is left to decide here is the replay.
jest.mock("@/services/commitment", () => ({ ...jest.requireActual("@/services/commitment"), commitmentFor: () => "checked" }));
const auth = { isAuthenticated: true };
jest.mock("@/stores/walletStore", () => ({ useWalletStore: (sel?: (s: unknown) => unknown) => (sel ? sel(auth) : auth) }));

import StudioSlotScreen from "@/app/games/studio/[id]";
import { hashServerSeed } from "@/services/provablyFair";
import { readSlotGame, slotMath, type SlotRound } from "@/services/slotGameEngine";
import { replaySlot } from "@/services/slotGames";

const config = readFileSync(path.join(__dirname, "../../../games/tidepool_treasure/game_config.json"), "utf8");
const configHash = keccak256(stringToBytes(config));
const game = readSlotGame(JSON.parse(config));
const detail = { id: game.id, title: "Tidepool Treasure", minBet: 20, maxBet: 200, lines: 20, features: game.features, rtp: 0.96, palette: {}, names: {}, art: {}, math: slotMath(game), config, configHash };

const seeds = (i: number) => ({ serverSeed: `seed-${i}`, serverSeedHash: hashServerSeed(`seed-${i}`), clientSeed: "client", nonce: 0 });
/** The first seed whose 20 coin round is of the wanted kind. */
function find(want: (r: SlotRound) => boolean): number {
  for (let i = 0; i < 20_000; i++) if (want(replaySlot(game, 20, seeds(i)))) return i;
  throw new Error("no such round");
}

let client: QueryClient;
async function open(seed: number, hash = configHash) {
  let n = 0;
  mockApi.startSession.mockImplementation(() => Promise.resolve({ sessionId: `s${++n}`, gameType: "g", configHash: hash, ...seeds(seed), serverSeed: undefined }));
  mockApi.play.mockImplementation((_id: string, bets: { amount: number }[]) => {
    const round = replaySlot(game, bets[0]!.amount, seeds(seed));
    return Promise.resolve({ ...seeds(seed), round, results: [{ payout: round.total }], totalWagered: bets[0]!.amount, totalReturn: round.total, netProfit: round.total - bets[0]!.amount, newBalance: 500 - bets[0]!.amount + round.total });
  });
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  const ui = render(
    <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 375, height: 812 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
      <QueryClientProvider client={client}>
        <StudioSlotScreen />
      </QueryClientProvider>
    </SafeAreaProvider>,
  );
  await act(() => jest.advanceTimersByTimeAsync(100));
  act(() => void fireEvent(ui.getByTestId("studio-root"), "layout", { nativeEvent: { layout: { x: 0, y: 0, width: 351, height: 400 } } }));
  await act(() => jest.advanceTimersByTimeAsync(50));
  return ui;
}

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  mockRequest.mockResolvedValue(detail);
});
afterEach(() => {
  client.clear();
  jest.useRealTimers();
});

it("spins at the chosen bet, holds the result back until the reels stop, and verifies it", async () => {
  const seed = find((r) => r.base.wins.length === 1 && !r.free && !r.hold);
  const paid = replaySlot(game, 40, seeds(seed)).total;
  const ui = await open(seed);
  fireEvent.press(ui.getByLabelText("Increase bet"));
  fireEvent.press(ui.getByTestId("slot-spin"));
  await act(() => jest.advanceTimersByTimeAsync(300));
  expect(mockApi.play).toHaveBeenCalledWith("s1", [{ amount: 40 }]);
  expect(ui.queryByTestId("studio-net")).toBeNull();
  await act(() => jest.advanceTimersByTimeAsync(4000));
  expect(ui.getByTestId("studio-net")).toBeTruthy();
  expect(client.getQueryData(["balance"])).toBe(500 - 40 + paid);
  expect(ui.getByText("Fairness verified")).toBeTruthy();
  ui.unmount();
});

it.each([
  ["free games", (r: SlotRound) => !!r.free && !r.hold, /^Free game 1 of 8$/],
  ["hold and spin", (r: SlotRound) => !!r.hold && !r.free, /respins? left$/],
])("plays %s, and Skip goes straight to the same result", async (_what, want, counter) => {
  const seed = find(want);
  const paid = replaySlot(game, 20, seeds(seed)).total;
  const ui = await open(seed);
  fireEvent.press(ui.getByTestId("slot-spin"));
  for (let i = 0; i < 60 && !ui.queryByText(counter); i++) await act(() => jest.advanceTimersByTimeAsync(100));
  expect(ui.getByText(counter)).toBeTruthy();
  expect(ui.queryByTestId("studio-net")).toBeNull();
  fireEvent.press(ui.getByTestId("studio-skip"));
  await act(() => jest.advanceTimersByTimeAsync(600));
  expect(ui.getByTestId("studio-net")).toBeTruthy();
  expect(ui.queryByTestId("studio-counter")).toBeNull();
  expect(client.getQueryData(["balance"])).toBe(500 - 20 + paid);
  ui.unmount();
});

it("reads the rules again, and takes no bet, when the server now plays by other rules", async () => {
  const ui = await open(0, "0xother");
  expect(mockRequest.mock.calls.length).toBeGreaterThan(1);
  fireEvent.press(ui.getByTestId("slot-spin"));
  await act(() => jest.advanceTimersByTimeAsync(500));
  expect(mockApi.play).not.toHaveBeenCalled();
  ui.unmount();
});
