import React from "react";
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { SafeAreaProvider } from "react-native-safe-area-context";
import vectors from "./tableVectors.json";

jest.mock("react-native-reanimated", () => require("react-native-reanimated/mock"));
jest.mock("expo-router", () => ({ router: { back: jest.fn(), canGoBack: () => true, replace: jest.fn() } }));
jest.mock("expo-blur", () => ({ BlurView: () => null }));
jest.mock("@/services/soundService", () => ({
  preloadGroup: jest.fn(() => Promise.resolve()),
  playSound: jest.fn(() => Promise.resolve()),
  playVoice: jest.fn(() => Promise.resolve()),
  winSoundFor: jest.fn(() => "lose"),
}));
jest.mock("@/services/api", () => ({
  balanceApi: { get: jest.fn(() => Promise.resolve(500)) },
  baccaratApi: { startSession: jest.fn(), play: jest.fn() },
  derbyApi: { startSession: jest.fn(), play: jest.fn() },
}));
const auth = { isAuthenticated: true };
jest.mock("@/stores/walletStore", () => ({ useWalletStore: (sel?: (s: unknown) => unknown) => (sel ? sel(auth) : auth) }));

import BaccaratScreen from "@/app/games/baccarat";
import DerbyScreen from "@/app/games/derby";
import { baccaratApi, balanceApi, derbyApi } from "@/services/api";
import { baccaratReturn, type BaccaratBet, type BaccaratHand } from "@/services/baccaratFair";
import { derbyReturn, returnPer10, type DerbyBet } from "@/services/derbyFair";

const clients: QueryClient[] = [];
async function open(Screen: React.ComponentType, root: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  clients.push(qc);
  const ui = render(
    <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 375, height: 812 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
      <QueryClientProvider client={qc}>
        <Screen />
      </QueryClientProvider>
    </SafeAreaProvider>,
  );
  await act(() => jest.advanceTimersByTimeAsync(50));
  act(() => void fireEvent(ui.getByTestId(root), "layout", { nativeEvent: { layout: { x: 0, y: 0, width: 351, height: 700 } } }));
  return { ...ui, qc };
}

let n = 0;
const session = () => {
  const v = vectors[n++ % vectors.length]!;
  return Promise.resolve({ sessionId: `s${n}`, gameType: "g", serverSeedHash: v.hash, clientSeed: v.clientSeed, nonce: 0 });
};
const settle = (v: (typeof vectors)[number], pays: number[], bets: { amount: number }[]) => {
  const totalWagered = bets.reduce((a, b) => a + b.amount, 0);
  const totalReturn = pays.reduce((a, b) => a + b, 0);
  return {
    serverSeed: v.serverSeed, serverSeedHash: v.hash, clientSeed: v.clientSeed, nonce: 0,
    results: pays.map((payout) => ({ payout })), totalWagered, totalReturn, netProfit: totalReturn - totalWagered, newBalance: 500 - totalWagered + totalReturn,
  };
};

beforeEach(() => {
  jest.useFakeTimers();
  n = 0;
  jest.clearAllMocks();
  (baccaratApi.startSession as jest.Mock).mockImplementation(session);
  (derbyApi.startSession as jest.Mock).mockImplementation(session);
});
afterEach(() => {
  clients.splice(0).forEach((c) => c.clear());
  jest.useRealTimers();
});

const v = vectors[0]!;

describe("baccarat screen", () => {
  it("builds a slip, deals the server's hand and shows the net result", async () => {
    (baccaratApi.play as jest.Mock).mockImplementation((_id: string, bets: BaccaratBet[]) =>
      Promise.resolve({ ...settle(v, bets.map((b) => baccaratReturn(b, v.hand as BaccaratHand)), bets), ...v.hand }),
    );
    const ui = await open(BaccaratScreen, "baccarat-root");
    fireEvent.press(ui.getByTestId("baccarat-bet-player"));
    fireEvent.press(ui.getByTestId("baccarat-bet-player"));
    fireEvent.press(ui.getByTestId("baccarat-bet-tie"));
    expect(ui.getByText("Deal · 15")).toBeTruthy();
    fireEvent.press(ui.getByTestId("baccarat-undo"));
    fireEvent.press(ui.getByTestId("baccarat-double"));
    expect(ui.getByText("Deal · 20")).toBeTruthy();
    fireEvent.press(ui.getByTestId("baccarat-deal"));
    await act(() => jest.advanceTimersByTimeAsync(300));
    expect(baccaratApi.play).toHaveBeenCalledWith("s1", [{ type: "player", amount: 20 }]);
    expect(ui.queryByTestId("baccarat-net")).toBeNull(); // no result before the cards are out
    await act(() => jest.advanceTimersByTimeAsync(8000));
    expect(ui.getByText(new RegExp(`${Math.max(v.hand.playerTotal, v.hand.bankerTotal)} to ${Math.min(v.hand.playerTotal, v.hand.bankerTotal)}`))).toBeTruthy();
    expect(ui.getByTestId("baccarat-net")).toBeTruthy();
    expect(ui.qc.getQueryData(["balance"])).toBe(500 - 20 + baccaratReturn({ type: "player", amount: 20 }, v.hand as BaccaratHand));
    expect(baccaratApi.startSession).toHaveBeenCalledTimes(2); // the next hand is already committed
    ui.unmount();
  });

  it("keeps the bets when the round could not be played, and refuses more than the balance", async () => {
    (baccaratApi.play as jest.Mock).mockRejectedValue(new Error("Network request failed"));
    const ui = await open(BaccaratScreen, "baccarat-root");
    fireEvent.press(ui.getByTestId("chip-100"));
    for (let i = 0; i < 6; i++) fireEvent.press(ui.getByTestId("baccarat-bet-banker"));
    expect(ui.getByText("Deal · 500")).toBeTruthy();
    fireEvent.press(ui.getByTestId("baccarat-deal"));
    await act(() => jest.advanceTimersByTimeAsync(500));
    expect(ui.getByText("Deal · 500")).toBeTruthy();
    expect(ui.getByText(/Can't reach the table/)).toBeTruthy();
    expect(balanceApi.get).toHaveBeenCalledTimes(2); // the balance was read again
    ui.unmount();
  });
});

describe("derby screen", () => {
  it("posts odds before betting, runs the race and moves on to a new card", async () => {
    (derbyApi.play as jest.Mock).mockImplementation((_id: string, bets: DerbyBet[]) =>
      Promise.resolve({ ...settle(v, bets.map((b) => derbyReturn(b, v.weights, v.finish)), bets), weights: v.weights, finish: v.finish }),
    );
    const ui = await open(DerbyScreen, "derby-root");
    expect(ui.getAllByText((returnPer10("win", [1], v.weights) / 10).toFixed(1)).length).toBeGreaterThan(0);
    fireEvent.press(ui.getByTestId("derby-bet-win-2"));
    fireEvent.press(ui.getByTestId("derby-kind-exacta"));
    fireEvent.press(ui.getByTestId("derby-bet-exacta-4-1"));
    expect(ui.getByText("2/20 bets")).toBeTruthy();
    fireEvent.press(ui.getByTestId("derby-start"));
    await act(() => jest.advanceTimersByTimeAsync(3000));
    expect(derbyApi.play).toHaveBeenCalledWith("s1", [
      { type: "win", horses: [2], amount: 10 },
      { type: "exacta", horses: [4, 1], amount: 10 },
    ]);
    expect(ui.queryByTestId("derby-result")).toBeNull(); // not given away while they run
    await act(() => jest.advanceTimersByTimeAsync(10_000));
    expect(ui.getByTestId("derby-result").props.accessibilityLabel).toBe(`Result: ${v.finish.slice(0, 3).join(", ")}`);
    expect(ui.getByTestId("derby-net")).toBeTruthy();
    fireEvent.press(ui.getByTestId("derby-next"));
    fireEvent.press(ui.getByTestId("derby-kind-win"));
    const next = vectors[1]!;
    await waitFor(() => expect(ui.getAllByText((returnPer10("win", [1], next.weights) / 10).toFixed(1)).length).toBeGreaterThan(0));
    expect(ui.getByText("0/20 bets")).toBeTruthy();
    fireEvent.press(ui.getByTestId("derby-rebet"));
    expect(ui.getByText("Start · 20")).toBeTruthy();
    ui.unmount();
  });
});
