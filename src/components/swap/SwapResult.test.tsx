import React from "react";
import { screen } from "@testing-library/react";
import { render } from "../../test-utils";
import SwapResult, { landedTransparent } from "./SwapResult";
import { SwapDirectionEnum, SwapKitProviderEnum, SwapStatusEnum } from "../../swap";
import type { SwapAssetType, SwapRecordType } from "../../swap";

jest.mock("../../electronBridge");

const ZEC: SwapAssetType = {
  swapKitId: "ZEC.ZEC",
  chain: "ZEC",
  symbol: "ZEC",
  ticker: "ZEC",
  chainId: "zcash",
  decimals: 8,
};
const BTC: SwapAssetType = {
  swapKitId: "BTC.BTC",
  chain: "BTC",
  symbol: "BTC",
  ticker: "BTC",
  chainId: "bitcoin",
  decimals: 8,
};

const purchase = (overrides: Partial<SwapRecordType> = {}): SwapRecordType => ({
  recordId: "rec-1",
  depositAddress: "bc1qdeposit",
  provider: SwapKitProviderEnum.Near,
  direction: SwapDirectionEnum.Inbound,
  routeId: "route-1",
  sellAsset: BTC,
  receiveAsset: ZEC,
  sellAmountHumanDecimal: "0.01",
  expectedReceiveAmount: "2.5",
  minReceiveAmount: "2.4",
  destinationAddress: "t1destination",
  sourceAddress: "bc1qrefund",
  status: SwapStatusEnum.Completed,
  providerData: { kind: SwapKitProviderEnum.Near, depositAddress: "bc1qdeposit" },
  fiatValueBasis: { sellUsdUnitPrice: 60000, receiveUsdUnitPrice: 240, capturedAt: 0 },
  createdAtMs: 1_700_000_000_000,
  updatedAtMs: 1_700_000_000_000,
  ...overrides,
});

describe("SwapResult", () => {
  it("Tests that a purchase that landed transparent says what arrived and that it is not private yet.", () => {
    render(<SwapResult record={purchase({ actualReceiveAmount: "2.45" })} />);
    expect(screen.getByText("You got 2.45 ZEC")).toBeInTheDocument();
    expect(screen.getByText(/transparent balance/)).toBeInTheDocument();
    expect(landedTransparent(purchase())).toBe(true);
  });

  it("Tests that a refunded purchase says the coin went back when the provider refunded it.", () => {
    render(<SwapResult record={purchase({ status: SwapStatusEnum.Refunded })} />);
    expect(screen.getByText("Your BTC came back")).toBeInTheDocument();
    expect(landedTransparent(purchase({ status: SwapStatusEnum.Refunded }))).toBe(false);
  });
});
