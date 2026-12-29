import { act, renderHook } from "@testing-library/react";
import { ValueTransferKindEnum, type ValueTransferClass } from "../appstate";
import { useUnseenCount } from "./useUnseenCount";
import { FRESH_MS, useFreshTxids } from "./freshRows";

const vt = (txid: string, type = ValueTransferKindEnum.received) => ({ txid, type }) as ValueTransferClass;

type Props = { walletId?: number; transfers: ValueTransferClass[]; onScreen: boolean };
const setup = (initial: Props) =>
  renderHook((p: Props) => useUnseenCount("messages", p.walletId, p.transfers, p.onScreen), {
    initialProps: initial,
  });

beforeEach(() => {
  window.localStorage.clear();
  jest.useFakeTimers();
});

// What a test lit is let go before the next one.
afterEach(() => {
  act(() => {
    jest.runOnlyPendingTimers();
  });
  jest.useRealTimers();
});

describe("useUnseenCount", () => {
  it("takes a wallet's first list as seen, then counts what arrives", () => {
    const { result, rerender } = setup({ walletId: 1, transfers: [vt("a"), vt("b")], onScreen: false });
    expect(result.current).toBe(0);
    rerender({ walletId: 1, transfers: [vt("a"), vt("b"), vt("c")], onScreen: false });
    expect(result.current).toBe(1);
  });

  it("clears on entering the screen and counts again after leaving it", () => {
    const { result, rerender } = setup({ walletId: 1, transfers: [vt("a")], onScreen: false });
    rerender({ walletId: 1, transfers: [vt("a"), vt("b")], onScreen: false });
    expect(result.current).toBe(1);
    rerender({ walletId: 1, transfers: [vt("a"), vt("b")], onScreen: true });
    expect(result.current).toBe(0);
    rerender({ walletId: 1, transfers: [vt("a"), vt("b")], onScreen: false });
    expect(result.current).toBe(0);
    rerender({ walletId: 1, transfers: [vt("a"), vt("b"), vt("c")], onScreen: false });
    expect(result.current).toBe(1);
  });

  it("counts only received transfers, once per transaction", () => {
    const { result, rerender } = setup({ walletId: 1, transfers: [vt("a")], onScreen: false });
    rerender({
      walletId: 1,
      transfers: [vt("a"), vt("s", ValueTransferKindEnum.sent), vt("b"), vt("b")],
      onScreen: false,
    });
    expect(result.current).toBe(1);
  });

  it("keeps each wallet's own record, across a restart", () => {
    const { result, rerender, unmount } = setup({ walletId: 1, transfers: [vt("a")], onScreen: false });
    rerender({ walletId: 2, transfers: [], onScreen: false });
    rerender({ walletId: 2, transfers: [vt("x")], onScreen: false });
    expect(result.current).toBe(0);
    unmount();

    const view = setup({ walletId: 1, transfers: [vt("a"), vt("b")], onScreen: false });
    expect(view.result.current).toBe(1);
  });

  it("keeps the record when the list empties while on the screen, as a wallet switch does", () => {
    const { rerender, unmount } = setup({ walletId: 1, transfers: [vt("a"), vt("b")], onScreen: true });
    rerender({ walletId: 1, transfers: [], onScreen: true });
    unmount();

    const view = setup({ walletId: 1, transfers: [vt("a"), vt("b")], onScreen: false });
    expect(view.result.current).toBe(0);
  });

  // The screen lights what its count was clearing, then lets it go.
  it("lights what entering the screen clears, and what arrives while on it, for a moment", () => {
    const { result: lit } = renderHook(() => useFreshTxids("messages"));
    const { rerender } = setup({ walletId: 1, transfers: [vt("a")], onScreen: false });
    rerender({ walletId: 1, transfers: [vt("a"), vt("b")], onScreen: false });
    expect([...lit.current]).toEqual([]);

    rerender({ walletId: 1, transfers: [vt("a"), vt("b")], onScreen: true });
    expect([...lit.current]).toEqual(["b"]);
    rerender({ walletId: 1, transfers: [vt("a"), vt("b"), vt("c")], onScreen: true });
    expect([...lit.current]).toEqual(["b", "c"]);

    act(() => {
      jest.advanceTimersByTime(FRESH_MS);
    });
    expect([...lit.current]).toEqual([]);
  });
});
