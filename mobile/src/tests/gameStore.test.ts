import { useGameStore } from "@/stores/gameStore";

const { setBalance, setPoker } = useGameStore.getState();
const poker = () => useGameStore.getState().poker;

describe("gameStore", () => {
  it("keeps the last balance shown", () => {
    setBalance(1000);
    expect(useGameStore.getState().coinBalance).toBe(1000);
  });

  it("only ever holds a video poker bet that is on offer", () => {
    setPoker({ mode: "hands", lines: 100, coins: 5, coinValue: 1 });
    expect(poker()).toMatchObject({ lines: 100, coins: 5, coinValue: 1 });
    setPoker({ coinValue: 25 }); // 100 hands of 25-coin credits would be 12,500
    expect(poker().coinValue).toBe(1);
    setPoker({ mode: "reel" });
    expect(poker()).toMatchObject({ mode: "reel", lines: 20 });
    setPoker({ game: "all-american", coins: 2 });
    expect(poker()).toMatchObject({ game: "all-american", coins: 2 });
    setPoker({ mode: "carry" }); // five coins a hand, and only nine games have it
    expect(poker()).toMatchObject({ mode: "carry", lines: 10, coins: 5, game: "jacks-or-better" });
    setPoker({ mode: "hands", lines: 1, coins: 9 });
    expect(poker()).toMatchObject({ lines: 1, coins: 5 });
  });
});
