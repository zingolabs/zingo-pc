import React from "react";
import { act, render, screen } from "@testing-library/react";
import SwapFlight from "./SwapFlight";
import { ZEC_TOKEN_ENTRY } from "./swapAssets";
import type { TokenEntryType } from "../../swap";

jest.mock("../../electronBridge");

const USDC: TokenEntryType = {
  chain: "ETH",
  chainId: "1",
  ticker: "USDC",
  identifier: "ETH.USDC",
  symbol: "USDC",
  name: "USD Coin",
  decimals: 6,
};

describe("SwapFlight", () => {
  afterEach(() => jest.useRealTimers());

  it("Tests that selling ZEC over Nym draws the mix nodes and the NYM tag, and a token travels", () => {
    jest.useFakeTimers();
    render(<SwapFlight from={ZEC_TOKEN_ENTRY} to={USDC} provider="NEAR" nym />);
    expect(screen.getAllByTestId("swap-flight-node")).toHaveLength(2);
    expect(screen.getByTestId("swap-flight-nym")).toHaveTextContent("NYM");
    expect(screen.getByText("NEAR")).toBeInTheDocument();
    act(() => {
      jest.advanceTimersByTime(500);
    });
    expect(screen.getByTestId("swap-flight-token")).toBeInTheDocument();
  });

  it("Tests that a direct swap draws no mix nodes and no NYM tag", () => {
    render(<SwapFlight from={USDC} to={ZEC_TOKEN_ENTRY} provider="NEAR" nym={false} />);
    expect(screen.queryByTestId("swap-flight-node")).not.toBeInTheDocument();
    expect(screen.queryByTestId("swap-flight-nym")).not.toBeInTheDocument();
  });

  it("Tests that waiting for a deposit makes the source coin breathe and nothing travel", () => {
    jest.useFakeTimers();
    render(<SwapFlight from={USDC} to={ZEC_TOKEN_ENTRY} provider="NEAR" nym={false} waiting />);
    act(() => {
      jest.advanceTimersByTime(500);
    });
    expect(screen.getByTestId("swap-flight-waiting")).toBeInTheDocument();
    expect(screen.queryByTestId("swap-flight-token")).not.toBeInTheDocument();
  });
});
