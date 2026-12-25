import { act, renderHook } from "@testing-library/react-native";
import { usePlayWhenReady } from "@/components/table/useOneShotTable";

type Props = { state: "idle" | "loading" | "ready" | "error"; ready: boolean };
const setup = (play: () => void) => renderHook((p: Props) => usePlayWhenReady(p.state, p.ready, play), { initialProps: { state: "loading", ready: false } });

it("plays once when the round is ready, for a tap that came before", () => {
  const play = jest.fn();
  const h = setup(play);
  act(() => { h.result.current(); h.result.current(); });
  expect(play).not.toHaveBeenCalled();
  h.rerender({ state: "ready", ready: true });
  expect(play).toHaveBeenCalledTimes(1);
  // The next round must wait for its own tap.
  h.rerender({ state: "loading", ready: false });
  h.rerender({ state: "ready", ready: true });
  expect(play).toHaveBeenCalledTimes(1);
});

it("never plays without a tap, and forgets the tap when the table fails to open", () => {
  const play = jest.fn();
  const h = setup(play);
  h.rerender({ state: "ready", ready: true });
  h.rerender({ state: "loading", ready: false });
  act(() => h.result.current());
  h.rerender({ state: "error", ready: false });
  h.rerender({ state: "ready", ready: true });
  expect(play).not.toHaveBeenCalled();
});
