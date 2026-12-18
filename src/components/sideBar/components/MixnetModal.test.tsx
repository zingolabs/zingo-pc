import React from "react";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { render } from "../../../test-utils";
import MixnetModal from "./MixnetModal";
import RPC from "../../../rpc/rpc";
import { deriveMixnetView } from "../../../rpc/components/mixnetPresenter";
import { RPCMixnetStatusType } from "../../../rpc/components/RPCMixnetStatusType";

jest.mock("../../../electronBridge");
jest.mock("../../../rpc/rpc");

const startMixnet = RPC.startMixnet as jest.MockedFunction<typeof RPC.startMixnet>;
const stopMixnet = RPC.stopMixnet as jest.MockedFunction<typeof RPC.stopMixnet>;
const restartMixnet = RPC.restartMixnet as jest.MockedFunction<typeof RPC.restartMixnet>;

const show = (status: RPCMixnetStatusType) =>
  render(<MixnetModal modalIsOpen closeModal={jest.fn()} />, {
    contextOverrides: { mixnetView: deriveMixnetView(status) },
  });

beforeEach(() => {
  startMixnet.mockReset().mockResolvedValue(undefined);
  stopMixnet.mockReset().mockResolvedValue(undefined);
  restartMixnet.mockReset().mockResolvedValue(undefined);
});

test("Tests that the screen offers to turn the mixnet off and no restart when the mixnet is ready.", () => {
  show({ mode: "ready" });

  expect(screen.getByRole("button", { name: /^Turn off for this session$/ })).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /^Restart$/ })).toBeNull();
});

test.each(["unattached", "died"] as const)(
  "Tests that the user can consent to clearnet when the mixnet is %s.",
  (mode) => {
    show({ mode });

    fireEvent.click(screen.getByRole("button", { name: /^Turn off for this session$/ }));

    return waitFor(() => expect(stopMixnet).toHaveBeenCalledTimes(1));
  },
);

test.each([{ mode: "died" }, { mode: "bootstrapping", retrying: true }] as RPCMixnetStatusType[])(
  "Tests that Restart starts a new Nym client when the mixnet is $mode.",
  (status) => {
    show(status);

    fireEvent.click(screen.getByRole("button", { name: /^Restart$/ }));

    return waitFor(() => expect(restartMixnet).toHaveBeenCalledTimes(1));
  },
);

test("Tests that only Turn on is offered when the mixnet is already off.", () => {
  show({ mode: "switched_off" });

  expect(screen.getByRole("button", { name: /^Turn on$/ })).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /^Turn off for this session$/ })).toBeNull();
});

test("Tests that no restart and no refusal banner show when the mixnet is starting.", () => {
  show({ mode: "bootstrapping" });

  expect(screen.queryByRole("button", { name: /^Restart$/ })).toBeNull();
  expect(screen.queryByText(/Sending is refused/)).toBeNull();
});
