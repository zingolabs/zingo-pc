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

const show = (mode: RPCMixnetStatusType["mode"]) =>
  render(<MixnetModal modalIsOpen closeModal={jest.fn()} />, {
    contextOverrides: { mixnetView: deriveMixnetView({ mode }) },
  });

beforeEach(() => {
  startMixnet.mockReset().mockResolvedValue(undefined);
  stopMixnet.mockReset().mockResolvedValue(undefined);
});

test("a running transport offers to turn it off for the session", () => {
  show("ready");

  expect(screen.getByRole("button", { name: /^Turn off for this session$/ })).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /^Restart$/ })).toBeNull();
});

// The bug this covers: with no proxy binary, a start can never succeed, and
// without the opt-out the wallet could not send at all.
test.each(["unattached", "died"] as const)("a stranded session can consent to clearnet (%s)", (mode) => {
  show(mode);

  fireEvent.click(screen.getByRole("button", { name: /^Turn off for this session$/ }));

  return waitFor(() => expect(stopMixnet).toHaveBeenCalledTimes(1));
});

test("a stranded session still offers to restart the transport", () => {
  show("died");

  fireEvent.click(screen.getByRole("button", { name: /^Restart$/ }));

  return waitFor(() => expect(startMixnet).toHaveBeenCalledTimes(1));
});

// Already off: sends work over clearnet, so there is nothing to consent to.
test("an already-off transport only offers to turn it on", () => {
  show("switched_off");

  expect(screen.getByRole("button", { name: /^Turn on$/ })).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /^Turn off for this session$/ })).toBeNull();
});

test("bootstrapping is not stranded — it may still come up", () => {
  show("bootstrapping");

  expect(screen.queryByRole("button", { name: /^Restart$/ })).toBeNull();
  expect(screen.queryByText(/Sending is refused/)).toBeNull();
});
