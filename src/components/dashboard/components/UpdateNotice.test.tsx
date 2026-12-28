import React from "react";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { render } from "../../../test-utils";
import { ipcRenderer } from "../../../electronBridge";
import { checkForRelease, resetNewRelease } from "../../../updates/newRelease";
import UpdateNotice from "./UpdateNotice";

jest.mock("../../../electronBridge");
jest.mock("../../../version", () => ({ __esModule: true, default: "3.1.2 (212)" }));

const invoke = ipcRenderer.invoke as jest.Mock;
const url = "https://github.com/zingolabs/zingo-pc/releases/tag/zingo-pc-3.1.3-213";

const arrange = (settings: Record<string, unknown>, release: object | null) =>
  invoke.mockImplementation(async (channel: string) =>
    channel === "loadSettings" ? settings : channel === "updates:latest" ? { release, fresh: true, checkedAt: Date.now() } : undefined,
  );

describe("UpdateNotice", () => {
  beforeEach(() => {
    invoke.mockReset();
    resetNewRelease();
  });

  it("Tests that a newer release is announced with a link to its page", async () => {
    arrange({}, { version: "3.1.3", build: 213, url });
    render(<UpdateNotice />);
    await act(() => checkForRelease());
    expect(await screen.findByText("Zingo 3.1.3 (213) is available")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "View release" }));
    expect(invoke).toHaveBeenCalledWith("shell:openExternal", url);
  });

  it("Tests that hiding it saves the release, so it stays hidden until the next one", async () => {
    arrange({}, { version: "3.1.3", build: 213, url });
    render(<UpdateNotice />);
    await act(() => checkForRelease());
    fireEvent.click(await screen.findByRole("button", { name: "Hide until the next version" }));
    expect(screen.queryByText("Zingo 3.1.3 (213) is available")).not.toBeInTheDocument();
    await waitFor(() => expect(invoke).toHaveBeenCalledWith("saveSettings", { key: "updates_dismissed", value: url }));
  });

  it("Tests that nothing shows for the installed release, one already hidden, or with the notice off", async () => {
    for (const [settings, release] of [
      [{}, { version: "3.1.2", build: 212, url }],
      [{ updates_dismissed: url }, { version: "3.1.3", build: 213, url }],
      [{ updates_notify: false }, { version: "3.1.3", build: 213, url }],
    ] as const) {
      resetNewRelease();
      arrange(settings, release);
      const { unmount } = render(<UpdateNotice />);
      await act(() => checkForRelease());
      await act(() => Promise.resolve());
      expect(screen.queryByText(/is available/)).not.toBeInTheDocument();
      unmount();
    }
  });
});
