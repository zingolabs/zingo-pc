import React from "react";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { render } from "../../../test-utils";
import { ipcRenderer } from "../../../electronBridge";
import { checkForRelease, resetNewRelease } from "../../../updates/newRelease";
import ServerInfoCard from "./ServerInfoCard";
import UpdateNotice from "./UpdateNotice";

jest.mock("../../../electronBridge");
jest.mock("../../../version", () => ({ __esModule: true, default: "3.1.2 (212)" }));

const invoke = ipcRenderer.invoke as jest.Mock;
const url = "https://github.com/zingolabs/zingo-pc/releases/tag/zingo-pc-3.1.3-213";

const arrange = (settings: Record<string, unknown>, release: object) =>
  invoke.mockImplementation(async (channel: string) =>
    channel === "loadSettings"
      ? settings
      : channel === "updates:latest"
        ? { release, fresh: false, checkedAt: Date.now() }
        : undefined,
  );

describe("ServerInfoCard version pill", () => {
  afterEach(() => jest.useRealTimers());

  beforeEach(() => {
    invoke.mockReset();
    resetNewRelease();
  });

  it("Tests that nothing is said about the version before a check answered", async () => {
    arrange({}, { version: "3.1.2", build: 212, url });
    render(<ServerInfoCard />);
    await waitFor(() => expect(invoke).toHaveBeenCalledWith("loadSettings"));
    expect(screen.queryByText("Latest")).not.toBeInTheDocument();
  });

  it("Tests that a check that found nothing newer marks this build as the latest", async () => {
    arrange({}, { version: "3.1.2", build: 212, url });
    render(<ServerInfoCard />);
    await act(() => checkForRelease());
    expect(await screen.findByText("Latest")).toBeInTheDocument();
  });

  it("Tests that the pill lights an open notice for 5 s, from the start on every click", async () => {
    arrange({}, { version: "3.1.3", build: 213, url });
    render(
      <>
        <UpdateNotice />
        <ServerInfoCard />
      </>,
    );
    await act(() => checkForRelease());
    const pill = await screen.findByRole("button", { name: "Show the new version notice" });
    jest.useFakeTimers();
    const notice = () => screen.getByRole("status", { name: "Zingo 3.1.3 (213) is available" });
    expect(notice()).toHaveAttribute("data-lit", "false");
    fireEvent.click(pill);
    expect(notice()).toHaveAttribute("data-lit", "true");
    act(() => jest.advanceTimersByTime(4000));
    fireEvent.click(pill);
    act(() => jest.advanceTimersByTime(4000));
    expect(notice()).toHaveAttribute("data-lit", "true");
    act(() => jest.advanceTimersByTime(1000));
    expect(notice()).toHaveAttribute("data-lit", "false");
  });

  it("Tests that coming back to the Dashboard does not light the notice again", async () => {
    arrange({}, { version: "3.1.3", build: 213, url });
    const { unmount } = render(
      <>
        <UpdateNotice />
        <ServerInfoCard />
      </>,
    );
    await act(() => checkForRelease());
    fireEvent.click(await screen.findByRole("button", { name: "Show the new version notice" }));
    unmount();
    render(<UpdateNotice />);
    expect(screen.getByRole("status", { name: "Zingo 3.1.3 (213) is available" })).toHaveAttribute("data-lit", "false");
  });

  it("Tests that a newer release's pill brings a hidden notice back", async () => {
    arrange({ updates_dismissed: url }, { version: "3.1.3", build: 213, url });
    render(
      <>
        <UpdateNotice />
        <ServerInfoCard />
      </>,
    );
    await act(() => checkForRelease());
    const pill = await screen.findByRole("button", { name: "Show the new version notice" });
    expect(pill).toHaveTextContent("3.1.3 available");
    expect(screen.queryByText("Zingo 3.1.3 (213) is available")).not.toBeInTheDocument();
    fireEvent.click(pill);
    expect(screen.getByRole("status", { name: "Zingo 3.1.3 (213) is available" })).toHaveAttribute("data-lit", "true");
    await waitFor(() => expect(invoke).toHaveBeenCalledWith("saveSettings", { key: "updates_dismissed", value: "" }));
  });
});
