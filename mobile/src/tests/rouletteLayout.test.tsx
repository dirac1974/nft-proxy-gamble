import React from "react";
import { fireEvent, render } from "@testing-library/react-native";
import { BettingLayout, boardGeometry, spotAnchor } from "@/components/roulette/BettingLayout";
import { spots } from "@/components/roulette/rouletteModel";

jest.mock("react-native-reanimated", () => require("react-native-reanimated/mock"));

const base = {
  width: 351,
  rowHeight: 30,
  bets: [],
  outcomes: null,
  winningNumber: null,
  dollyNumber: null,
  disabled: false,
  reduceMotion: true,
};

describe("BettingLayout", () => {
  it("places straight and outside bets via testIDs", () => {
    const onPlace = jest.fn();
    const { getByTestId } = render(<BettingLayout {...base} onPlace={onPlace} />);
    fireEvent.press(getByTestId("bet-number-17"));
    fireEvent.press(getByTestId("bet-red"));
    fireEvent.press(getByTestId("bet-black"));
    expect(onPlace.mock.calls.map((c) => c[0].key)).toEqual(["straight:17", "red", "black"]);
  });

  it("maps an edge tap to a split", () => {
    const onPlace = jest.fn();
    const { getByTestId } = render(<BettingLayout {...base} onPlace={onPlace} />);
    fireEvent.press(getByTestId("bet-number-17"), { nativeEvent: { locationX: 50, locationY: 29 } });
    expect(onPlace.mock.calls[0][0].key).toBe("split:17,20");
  });

  it("does nothing when disabled", () => {
    const onPlace = jest.fn();
    const { getByTestId } = render(<BettingLayout {...base} disabled onPlace={onPlace} />);
    fireEvent.press(getByTestId("bet-number-17"));
    expect(onPlace).not.toHaveBeenCalled();
  });

  it("renders chips for placed bets", () => {
    const { getByTestId } = render(
      <BettingLayout {...base} bets={[{ ...spots.straight(17), amount: 25 }]} onPlace={jest.fn()} />,
    );
    expect(getByTestId("chip-on-straight:17")).toBeTruthy();
  });

  it("anchors streets on the outer line and splits on the shared one", () => {
    const g = boardGeometry(351, 30);
    expect(spotAnchor(spots.street(4), g)).toEqual(g.point(3 * g.cross, 3.5 * 30));
    expect(spotAnchor(spots.split(17, 20), g).y).toBeCloseTo(g.point(0, 6 * 30).y);
    expect(spotAnchor(spots.firstFour(), g)).toEqual(g.point(3 * g.cross, 0));
  });

  describe("wide table", () => {
    const g = boardGeometry(1200, 56, true);
    const tap = (n: number, x: number, y: number) => {
      const onPlace = jest.fn();
      const { getByTestId } = render(<BettingLayout {...base} width={1200} rowHeight={56} wide onPlace={onPlace} />);
      fireEvent.press(getByTestId(`bet-number-${n}`), { nativeEvent: { locationX: x, locationY: y } });
      return onPlace.mock.calls[0][0].key;
    };

    it("puts 3 at the top left, 1 below it and 36 at the far end", () => {
      const at = (n: number) => spotAnchor(spots.straight(n), g);
      expect(at(3).y).toBeLessThan(at(2).y);
      expect(at(2).y).toBeLessThan(at(1).y);
      expect(at(36).x).toBeGreaterThan(at(3).x);
      expect(at(0).x).toBeLessThan(at(1).x);
      expect(spotAnchor(spots.dozen(1), g).y).toBeGreaterThan(at(1).y);
      expect(spotAnchor(spots.outside("low"), g).y).toBeGreaterThan(spotAnchor(spots.dozen(1), g).y);
    });

    it.each([
      ["the middle", 17, g.step / 2, g.cross / 2, "straight:17"],
      ["the right edge", 17, g.step - 2, g.cross / 2, "split:17,20"],
      ["the left edge", 17, 2, g.cross / 2, "split:14,17"],
      ["the top edge", 17, g.step / 2, 2, "split:17,18"],
      ["the bottom edge", 17, g.step / 2, g.cross - 2, "split:16,17"],
      ["the top right corner", 17, g.step - 2, 2, "corner:17,18,20,21"],
      ["the outer line", 18, g.step / 2, 2, "street:16,17,18"],
      ["the outer line between rows", 18, g.step - 2, 2, "line:16,17,18,19,20,21"],
      ["the edge next to zero", 2, 2, g.cross / 2, "split:0,2"],
      ["zero's edge beside 3", 0, g.zero - 2, 20, "split:0,3"],
    ])("a tap on %s", (_, n, x, y, key) => expect(tap(n as number, x as number, y as number)).toBe(key));

    it("puts the chip where the tap was", () => {
      const a = spotAnchor(spots.corner(17), g);
      const box = spotAnchor(spots.straight(17), g);
      expect(a.x - box.x).toBeCloseTo(g.step / 2);
      expect(box.y - a.y).toBeCloseTo(g.cross / 2);
    });
  });
});
