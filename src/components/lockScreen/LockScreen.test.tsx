import React from "react";
import { render, screen, fireEvent, waitFor } from "../../test-utils";
import APP_VERSION from "../../version";

const mockInvoke = jest.fn();

// Must be set at module scope before LockScreen is required,
// because LockScreen reads window.electronAPI on load.
Object.defineProperty(window, "electronAPI", {
  configurable: true,
  writable: true,
  value: { ipcRenderer: { invoke: mockInvoke } },
});

// eslint-disable-next-line @typescript-eslint/no-require-imports
const LockScreen = require("./LockScreen").default;

describe("LockScreen", () => {
  beforeEach(() => {
    mockInvoke.mockReset();
  });

  it("renders the lock screen with Unlock button", () => {
    render(<LockScreen onUnlock={jest.fn()} />);
    expect(screen.getByRole("button", { name: /unlock/i })).toBeInTheDocument();
  });

  it("shows the app name, version and what to do", () => {
    render(<LockScreen onUnlock={jest.fn()} />);
    expect(screen.getByRole("heading", { name: "Zingo PC" })).toBeInTheDocument();
    expect(screen.getByText(`v${APP_VERSION}`)).toBeInTheDocument();
    expect(screen.getByText("Authenticate to unlock your wallets.")).toBeInTheDocument();
  });

  it("calls onUnlock when authentication succeeds", async () => {
    mockInvoke.mockResolvedValue({ success: true });
    const onUnlock = jest.fn();
    render(<LockScreen onUnlock={onUnlock} />);
    fireEvent.click(screen.getByRole("button", { name: /unlock/i }));
    await waitFor(() => expect(onUnlock).toHaveBeenCalledTimes(1));
  });

  it("shows error message when authentication fails", async () => {
    mockInvoke.mockResolvedValue({ success: false });
    render(<LockScreen onUnlock={jest.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: /unlock/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/cancelled or did not succeed/i);
  });

  it("shows the busy label while authenticating", async () => {
    mockInvoke.mockReturnValue(new Promise(() => {}));
    render(<LockScreen onUnlock={jest.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: /unlock/i }));
    expect(await screen.findByRole("button", { name: "Authenticating…" })).toBeDisabled();
  });

  it("shows error message when authentication throws", async () => {
    mockInvoke.mockRejectedValue(new Error("biometric error"));
    render(<LockScreen onUnlock={jest.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: /unlock/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/cancelled or did not succeed/i);
  });
});
