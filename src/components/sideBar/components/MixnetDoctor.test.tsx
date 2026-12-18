import React from "react";
import { act, fireEvent, screen, within } from "@testing-library/react";
import { render } from "../../../test-utils";
import MixnetModal from "./MixnetModal";
import RPC from "../../../rpc/rpc";
import { clipboard } from "../../../electronBridge";
import { DoctorState } from "../../../rpc/components/mixnetDoctor";
import { deriveMixnetView } from "../../../rpc/components/mixnetPresenter";
import { RPCMixnetStatusType } from "../../../rpc/components/RPCMixnetStatusType";

jest.mock("../../../electronBridge");
jest.mock("../../../rpc/rpc");

const getState = RPC.getMixnetDoctorState as jest.MockedFunction<typeof RPC.getMixnetDoctorState>;

const state: DoctorState = {
  at: 1_800_000_000_000,
  app: "3.1.2",
  platform: "win32",
  online: true,
  intent: "on",
  status: { mode: "ready" },
  network: { indexer: { status: "Healthy", label: "healthy", severity: "ok" }, nym: { state: "ready" } },
  journal: [
    { at: 1_800_000_000_000, level: "warn", source: "nym", text: "ready → stalled" },
    { at: 1_800_000_001_000, level: "info", source: "nym", text: "stalled → ready" },
  ],
};

const reconnecting: DoctorState = {
  ...state,
  status: { mode: "bootstrapping", retrying: true, bootstrap_detail: "attempt 3: gateway closed" },
  network: { ...state.network!, nym: { state: "reconnecting", attempt: 3, cause: "gateway closed" } },
};

const show = (status: RPCMixnetStatusType = { mode: "ready" }) =>
  render(<MixnetModal modalIsOpen closeModal={jest.fn()} />, {
    contextOverrides: { mixnetView: deriveMixnetView(status) },
  });

beforeEach(() => {
  getState.mockReset().mockResolvedValue(state);
  (clipboard.writeText as jest.Mock).mockReset();
});

test("Tests that the screen opens on the verdict with the journal put away when the mixnet is ready.", async () => {
  show();

  expect(await screen.findByText("Connected")).toBeInTheDocument();
  expect(screen.queryByTestId("mixnet-doctor-journal")).toBeNull();
});

test("Tests that the reconnect cause shows when the Nym client reconnects.", async () => {
  getState.mockResolvedValue(reconnecting);
  show(reconnecting.status);

  expect(await screen.findByText("Can't reach the mixnet yet")).toBeInTheDocument();
  expect(screen.getByText(/attempt 3: gateway closed/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Copy report" }));
  expect((clipboard.writeText as jest.Mock).mock.calls[0][0]).toContain(
    "nym: reconnecting (attempt 3: gateway closed)",
  );
  expect(screen.getByRole("status")).toHaveTextContent("Report copied to clipboard");
});

test("Tests that the details show the journal newest first when they are opened. Closing them returns to the Mixnet screen.", async () => {
  show();
  await screen.findByText("Connected");

  fireEvent.click(screen.getByRole("button", { name: "Technical details" }));

  const journal = screen.getByTestId("mixnet-doctor-journal");
  expect(within(journal).getAllByText(/nym:/)[0]).toHaveTextContent("stalled → ready");

  fireEvent.click(within(screen.getAllByRole("dialog").slice(-1)[0]).getByRole("button", { name: "Copy report" }));
  expect((clipboard.writeText as jest.Mock).mock.calls[0][0]).toContain("ready → stalled");

  fireEvent.click(screen.getAllByRole("button", { name: "Close" }).pop()!);
  expect(screen.queryByTestId("mixnet-doctor-journal")).toBeNull();
  expect(screen.getByText("Connected")).toBeInTheDocument();
});

test("Tests that the screen reads main every two seconds while it is open and stops when it closes.", async () => {
  jest.useFakeTimers();
  try {
    const { unmount } = show();
    await act(async () => {
      await Promise.resolve();
    });
    const opened = getState.mock.calls.length;

    await act(async () => {
      jest.advanceTimersByTime(2000);
      await Promise.resolve();
    });
    expect(getState.mock.calls.length).toBe(opened + 1);

    unmount();
    jest.advanceTimersByTime(10000);
    expect(getState.mock.calls.length).toBe(opened + 1);
  } finally {
    jest.useRealTimers();
  }
});
