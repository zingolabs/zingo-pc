import React from "react";
import { fireEvent, render, screen, waitFor } from "../../test-utils";

const mockInvoke = jest.fn();
// LockScreen reads it on load.
Object.defineProperty(window, "electronAPI", {
  configurable: true,
  writable: true,
  value: { ipcRenderer: { invoke: mockInvoke } },
});

// eslint-disable-next-line @typescript-eslint/no-require-imports
const AppLock = require("./AppLock").default;

describe("AppLock", () => {
  it("Tests that it covers a body marked as locked, says the sync goes on, and lets go once unlocked", async () => {
    mockInvoke.mockResolvedValue({ success: true });
    const onUnlock = jest.fn();
    const { unmount } = render(<AppLock onUnlock={onUnlock} />);

    const button = screen.getByRole("button", { name: /unlock/i });
    expect(document.body).toHaveAttribute("data-locked");
    expect(button.closest("[data-lock-root]")?.parentElement).toBe(document.body);
    expect(button).toHaveFocus();
    expect(screen.getByText("Sync stays active in the background")).toBeInTheDocument();

    fireEvent.click(button);
    await waitFor(() => expect(onUnlock).toHaveBeenCalledTimes(1));
    unmount();
    expect(document.body).not.toHaveAttribute("data-locked");
    expect(document.querySelector("[data-lock-root]")).toBeNull();
  });
});
