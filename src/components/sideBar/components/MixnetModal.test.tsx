import React from "react";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { render } from "../../../test-utils";
import MixnetModal from "./MixnetModal";
import RPC from "../../../rpc/rpc";
import { deriveMixnetView } from "../../../rpc/components/mixnetPresenter";
import { RPCMixnetStatusType } from "../../../rpc/components/RPCMixnetStatusType";
import { DoctorNym } from "../../../rpc/components/mixnetDoctor";

jest.mock("../../../electronBridge");
jest.mock("../../../rpc/rpc");

const restartMixnet = RPC.restartMixnet as jest.MockedFunction<typeof RPC.restartMixnet>;
const getState = RPC.getMixnetDoctorState as jest.MockedFunction<typeof RPC.getMixnetDoctorState>;

const NYM: Record<string, DoctorNym | null> = {
  ready: { state: "ready" },
  bootstrapping: { state: "reconnecting", attempt: 1, cause: "gateway closed" },
  died: { state: "stopped" },
  unattached: null,
};

const show = (status: RPCMixnetStatusType) => {
  getState.mockResolvedValue({
    at: 0,
    app: "3.1.2",
    platform: "win32",
    online: true,
    status,
    network: { indexer: { status: "Healthy", label: "healthy", severity: "ok" }, nym: NYM[status.mode] },
    journal: [],
  });
  return render(<MixnetModal modalIsOpen closeModal={jest.fn()} />, {
    contextOverrides: { mixnetView: deriveMixnetView(status) },
  });
};

beforeEach(() => {
  restartMixnet.mockReset().mockResolvedValue(undefined);
});

test("Tests that the screen offers no restart and no way to turn the mixnet off when the mixnet is ready.", () => {
  show({ mode: "ready" });

  expect(screen.queryByRole("button", { name: /^Restart connection$/ })).toBeNull();
  expect(screen.queryByRole("button", { name: /Turn off/ })).toBeNull();
});

test.each(["unattached", "died"] as const)(
  "Tests that sends are said to wait for Nym when the mixnet is %s.",
  (mode) => {
    show({ mode });

    expect(screen.getByText(/Sending waits until the mixnet is ready/)).toBeInTheDocument();
  },
);

test("Tests that Restart connection starts a new Nym client when the Nym client stopped.", async () => {
  show({ mode: "died" });

  fireEvent.click(await screen.findByRole("button", { name: /^Restart connection$/ }));

  await waitFor(() => expect(restartMixnet).toHaveBeenCalledTimes(1));
});

test("Tests that no restart is offered when the Nym client reconnects by itself.", async () => {
  show({ mode: "bootstrapping", retrying: true });

  await screen.findByText("Connecting…");
  expect(screen.queryByRole("button", { name: /^Restart connection$/ })).toBeNull();
});

test("Tests that no restart and no refusal banner show when the mixnet is starting.", () => {
  show({ mode: "bootstrapping" });

  expect(screen.queryByRole("button", { name: /^Restart connection$/ })).toBeNull();
  expect(screen.queryByText(/Sending waits until the mixnet is ready/)).toBeNull();
});
