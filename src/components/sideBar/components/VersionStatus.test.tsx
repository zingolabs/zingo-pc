import React from "react";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { render } from "../../../test-utils";
import { ipcRenderer } from "../../../electronBridge";
import { checkForRelease, resetNewRelease } from "../../../updates/newRelease";
import { VersionDot, VersionStatus } from "./VersionStatus";

jest.mock("../../../electronBridge");
jest.mock("../../../version", () => ({ __esModule: true, default: "3.1.2 (212)" }));
const mockNavigate = jest.fn();
jest.mock("react-router-dom", () => ({
  ...jest.requireActual("react-router-dom"),
  useNavigate: () => mockNavigate,
}));

const invoke = ipcRenderer.invoke as jest.Mock;
const url = "https://github.com/zingolabs/zingo-pc/releases/tag/zingo-pc-3.1.3-213";
const arrange = (release: object) =>
  invoke.mockImplementation(async (channel: string) =>
    channel === "loadSettings"
      ? { updates_dismissed: url }
      : channel === "updates:latest"
        ? { release, fresh: false, checkedAt: Date.now() }
        : undefined,
  );

describe("VersionStatus", () => {
  beforeEach(() => {
    invoke.mockReset();
    mockNavigate.mockReset();
    resetNewRelease();
  });

  it("Tests that a confirmed latest shows a check, and the folded sidebar no dot", async () => {
    arrange({ version: "3.1.2", build: 212, url });
    render(
      <>
        <VersionStatus />
        <VersionDot />
      </>,
    );
    await act(() => checkForRelease());
    expect(await screen.findByLabelText("Latest")).toBeInTheDocument();
    expect(screen.queryByRole("img", { name: /available/ })).not.toBeInTheDocument();
  });

  it("Tests that a newer version opens the Dashboard with its notice brought back", async () => {
    arrange({ version: "3.1.3", build: 213, url });
    render(
      <>
        <VersionStatus />
        <VersionDot />
      </>,
    );
    await act(() => checkForRelease());
    expect(screen.getByRole("img", { name: "3.1.3 available" })).toBeInTheDocument();
    fireEvent.click(await screen.findByRole("button", { name: "Show the new version notice" }));
    expect(mockNavigate).toHaveBeenCalledWith("/dashboard");
    await waitFor(() => expect(invoke).toHaveBeenCalledWith("saveSettings", { key: "updates_dismissed", value: "" }));
  });
});
