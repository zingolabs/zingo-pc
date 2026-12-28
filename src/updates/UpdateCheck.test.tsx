import React from "react";
import { act } from "@testing-library/react";
import { render } from "../test-utils";
import { ipcRenderer } from "../electronBridge";
import { resetNewRelease } from "./newRelease";
import UpdateCheck from "./UpdateCheck";

jest.mock("../electronBridge");

const invoke = ipcRenderer.invoke as jest.Mock;
const ready = { mixnetView: { statusKey: "mixnet.status.ready", narration: null, sendBlocked: false } };
const asked = () => invoke.mock.calls.filter(([channel]) => channel === "updates:latest").length;

describe("UpdateCheck", () => {
  beforeEach(() => {
    jest.useFakeTimers();
    invoke.mockReset();
    invoke.mockImplementation(async (channel: string) => (channel === "loadSettings" ? {} : null));
    resetNewRelease();
  });
  afterEach(() => jest.useRealTimers());

  it("Tests that it asks once, after the wait, when Nym is ready", async () => {
    const { rerender } = render(<UpdateCheck wait={() => 1000} />, { contextOverrides: ready });
    await act(() => Promise.resolve());
    expect(asked()).toBe(0);
    await act(async () => jest.advanceTimersByTime(1000));
    expect(asked()).toBe(1);
    rerender(<UpdateCheck wait={() => 1000} />);
    await act(async () => jest.advanceTimersByTime(5000));
    expect(asked()).toBe(1);
  });

  it("Tests that it never asks while Nym is not ready", async () => {
    render(<UpdateCheck wait={() => 1000} />, {
      contextOverrides: {
        mixnetView: { statusKey: "mixnet.status.bootstrapping", narration: null, sendBlocked: true },
      },
    });
    await act(async () => jest.advanceTimersByTime(5000));
    expect(asked()).toBe(0);
  });
});
