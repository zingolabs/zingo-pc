import React from "react";
import { fireEvent, screen } from "@testing-library/react";
import { render } from "../../test-utils";
import ShieldModal from "./ShieldModal";
import {
  AppState,
  ServerChainNameEnum,
  SyncStatusType,
  TotalBalanceClass,
  ValueTransferClass,
  ValueTransferKindEnum,
  ValueTransferStatusEnum,
} from "../appstate";
import { deriveMixnetView } from "../../rpc/components/mixnetPresenter";

jest.mock("../../electronBridge");

const READY = deriveMixnetView({ mode: "ready" });
const CAUGHT_UP = { percentage_total_outputs_scanned: 100, percentage_total_blocks_scanned: 100 } as SyncStatusType;

const balance = (confirmedTransparentBalance: number): TotalBalanceClass =>
  ({ ...new TotalBalanceClass(), confirmedTransparentBalance }) as TotalBalanceClass;

const show = (overrides: Partial<AppState> = {}, shield = jest.fn(async () => "tx1")) => {
  const onClose = jest.fn();
  render(<ShieldModal onClose={onClose} shield={shield} />, {
    contextOverrides: {
      mixnetView: READY,
      syncingStatus: CAUGHT_UP,
      totalBalance: balance(0.05),
      calculateShieldFee: async () => 0.00015,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      currentWallet: { id: 1, chain_name: ServerChainNameEnum.mainChainName } as any,
      ...overrides,
    },
  });
  return { onClose, shield };
};

const shieldButton = () => screen.findByRole("button", { name: /^Shield 0\.05/ });

describe("ShieldModal", () => {
  it("reviews what moves, into Ironwood, with the quoted fee", async () => {
    show();
    expect(await shieldButton()).toBeEnabled();
    expect(screen.getByText("Shield transparent funds")).toBeInTheDocument();
    expect(screen.getByText("Ironwood · yours")).toBeInTheDocument();
    expect(screen.getByText(/0\.00015/)).toBeInTheDocument();
    // What lands: the transparent balance less the fee.
    expect(screen.getByText(/0\.04985/)).toBeInTheDocument();
  });

  it("goes over Nym with the nym button, and holds it while the mixnet connects", async () => {
    show({ mixnetView: deriveMixnetView({ mode: "bootstrapping" } as never) });
    expect(await shieldButton()).toBeDisabled();
    expect(screen.getByText(/Waiting for the Nym mixnet/)).toBeInTheDocument();
  });

  it("holds the shield while a transfer is pending, and points to it", async () => {
    show({
      valueTransfers: [
        new ValueTransferClass(ValueTransferKindEnum.sent, 1, 1, ValueTransferStatusEnum.confirmed, "p", 0, 0.1, "a"),
      ],
    });
    expect(await shieldButton()).toBeDisabled();
    expect(screen.getByRole("button", { name: "See pending" })).toBeInTheDocument();
  });

  it("Tests that the shield flies from Transparent to Ironwood and lists its transaction once sent", async () => {
    const { shield } = show();
    fireEvent.click(await shieldButton());
    expect(screen.getByTestId("send-flight")).toHaveTextContent("Transparent");
    expect(screen.getByTestId("send-flight")).toHaveTextContent("Ironwood");
    expect(await screen.findByText("TXID")).toBeInTheDocument();
    expect(shield).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("Funds shielded")).not.toBeInTheDocument();
  });

  it("Tests that the shield says it is done once its transaction has its confirmations", async () => {
    show({
      valueTransfers: [
        new ValueTransferClass(
          ValueTransferKindEnum.shield,
          3,
          1,
          ValueTransferStatusEnum.confirmed,
          "tx1",
          0,
          0.04985,
        ),
      ],
    });
    fireEvent.click(await shieldButton());
    expect(await screen.findByText("Funds shielded")).toBeInTheDocument();
    expect(screen.getByTestId("send-flight-check")).toBeInTheDocument();
  });

  it("says it failed, and offers to try again from the review", async () => {
    show(
      {},
      jest.fn(async () => Promise.reject(new Error("server rejected"))),
    );
    fireEvent.click(await shieldButton());
    expect(await screen.findByText("Shielding failed")).toBeInTheDocument();
    expect(screen.getByText(/server rejected/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await shieldButton()).toBeInTheDocument();
  });
});
