import React from "react";
import { act, fireEvent, screen, within } from "@testing-library/react";
import { render } from "../../../test-utils";
import MixnetModal from "./MixnetModal";
import RPC from "../../../rpc/rpc";
import { clipboard, native } from "../../../electronBridge";
import { DoctorState } from "../../../rpc/components/mixnetDoctor";
import { deriveMixnetView } from "../../../rpc/components/mixnetPresenter";
import { RPCMixnetStatusType } from "../../../rpc/components/RPCMixnetStatusType";
import { ServerChainNameEnum } from "../../appstate";

jest.mock("../../../electronBridge");
jest.mock("../../../rpc/rpc");

const getState = RPC.getMixnetDoctorState as jest.MockedFunction<typeof RPC.getMixnetDoctorState>;
const lightdInfo = native.get_lightd_info_server as jest.Mock;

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

const wallet = { uri: "https://zec.rocks:443", chain_name: ServerChainNameEnum.mainChainName, alias: "Main" };

const show = (status: RPCMixnetStatusType = { mode: "ready" }) =>
  render(<MixnetModal modalIsOpen closeModal={jest.fn()} />, {
    contextOverrides: { mixnetView: deriveMixnetView(status), currentWallet: wallet as never },
  });

beforeEach(() => {
  getState.mockReset().mockResolvedValue(state);
  lightdInfo.mockReset().mockResolvedValue(JSON.stringify({ chain_name: "main", block_height: 3_700_000 }));
  (clipboard.writeText as jest.Mock).mockReset();
});

test("Tests that the screen opens on the verdict with no diagnostics run when the mixnet is ready.", async () => {
  show();

  expect(await screen.findByText("Connected")).toBeInTheDocument();
  expect(screen.queryByText("Your server")).toBeNull();
  expect(lightdInfo).not.toHaveBeenCalled();
});

test("Tests that the report carries the reconnect cause when the Nym client reconnects.", async () => {
  getState.mockResolvedValue(reconnecting);
  show(reconnecting.status);

  expect(await screen.findByText("Connecting…")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Copy report" }));
  expect((clipboard.writeText as jest.Mock).mock.calls[0][0]).toContain('"attempt 3: gateway closed"');
  expect(screen.getByRole("status")).toHaveTextContent("Report copied to clipboard");
});

test("Tests that both steps pass when the server answers directly and the mixnet is ready.", async () => {
  show();
  await screen.findByText("Connected");

  fireEvent.click(screen.getByRole("button", { name: "Run diagnostics" }));

  const steps = await screen.findAllByRole("listitem");
  expect(lightdInfo).toHaveBeenCalledWith("https://zec.rocks:443");
  expect(steps.map((step) => step.textContent)).toEqual(["✓Your server", "✓Mixnet"]);
});

test("Tests that the server is blamed with a server choice when it does not answer directly.", async () => {
  getState.mockResolvedValue({
    ...state,
    status: { mode: "died" },
    network: { ...state.network!, nym: { state: "stopped" } },
  });
  lightdInfo.mockRejectedValue(new Error("connection refused"));
  show({ mode: "died" });
  await screen.findByText("The connection to the mixnet was lost");

  fireEvent.click(screen.getByRole("button", { name: "Run diagnostics" }));

  expect(await screen.findByText("Your server isn't answering")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Choose server" })).toBeInTheDocument();
  expect(screen.getByText("not checked")).toBeInTheDocument();
});

test("Tests that the details show the rows and the journal newest first when they are opened. Closing them returns to the Mixnet screen.", async () => {
  show();
  await screen.findByText("Connected");

  fireEvent.click(screen.getByRole("button", { name: "Technical details" }));

  expect(within(screen.getByTestId("mixnet-doctor-rows")).getByText("https://zec.rocks:443")).toBeInTheDocument();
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
