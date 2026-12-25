import React from "react";
import { act, render } from "@testing-library/react-native";
import { Text, View } from "react-native";
import { LivingPicture } from "@/components/art/LivingPicture";
import { ScrollerContext, useCoversScreen, type Scroller } from "@/components/art/moving";

const Cover = ({ on }: { on: boolean }) => (useCoversScreen(on), null);
const picture = (still = false) => (
  <LivingPicture width={100} height={80} motes="embers" count={4} still={still}>
    <Text>art</Text>
  </LivingPicture>
);
// The sparks are drawn only while the picture moves: the box then holds the picture and four of them.
const sparks = (tree: ReturnType<typeof render>) => {
  const box = tree.toJSON() as unknown as { children: unknown[] };
  return (Array.isArray(box) ? box[0] : box).children.length - 1;
};

describe("LivingPicture", () => {
  it("moves in sight, and stands still when less motion is asked for", () => {
    expect(sparks(render(picture()))).toBe(4);
    expect(sparks(render(picture(true)))).toBe(0);
  });

  it("stands still while a sheet covers the screen", () => {
    const tree = render(<>{picture()}<Cover on={false} /></>);
    expect(sparks(tree)).toBe(4);
    tree.rerender(<>{picture()}<Cover on /></>);
    expect(sparks(tree)).toBe(0);
    tree.rerender(<>{picture()}<Cover on={false} /></>);
    expect(sparks(tree)).toBe(4);
  });

  it("moves in a list only while it is wholly in sight", () => {
    jest.useFakeTimers();
    let y = 2000;
    const measure = jest.spyOn(View.prototype as never, "measureInWindow" as never).mockImplementation(((f: (...a: number[]) => void) => f(0, y, 100, 80)) as never);
    let moved = () => {};
    const scroller: Scroller = { bottom: 60, subscribe: (f) => ((moved = f), () => {}) };
    const tree = render(<ScrollerContext.Provider value={scroller}>{picture()}</ScrollerContext.Provider>);
    act(() => void jest.advanceTimersByTime(500));
    expect(sparks(tree)).toBe(0);
    y = 200;
    act(() => moved());
    expect(sparks(tree)).toBe(4);
    y = -70;
    act(() => moved());
    expect(sparks(tree)).toBe(0);
    measure.mockRestore();
    jest.useRealTimers();
  });
});
