import React from "react";
import { act, render } from "@testing-library/react";
import TokenLogo from "./TokenLogo";
import type { TokenEntryType } from "../../swap";

jest.mock("../../electronBridge");

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { ipcRenderer } = require("../../electronBridge");

const USDC: TokenEntryType = {
  chain: "ETH",
  chainId: "1",
  ticker: "USDC",
  identifier: "ETH.USDC",
  symbol: "USDC",
  name: "USD Coin",
  decimals: 6,
  logoURI: "https://logos.example/usdc.png",
};

type Observed = (entries: { isIntersecting: boolean }[]) => void;

describe("TokenLogo", () => {
  let observed: Observed | undefined;
  const original = window.IntersectionObserver;

  beforeEach(() => {
    observed = undefined;
    ipcRenderer.invoke.mockResolvedValue(null);
    window.IntersectionObserver = jest.fn((callback: Observed) => {
      observed = callback;
      return { observe: jest.fn(), disconnect: jest.fn() };
    }) as unknown as typeof IntersectionObserver;
  });

  afterEach(() => {
    window.IntersectionObserver = original;
  });

  it("Tests that a lazy logo is asked for only once it comes into view", async () => {
    render(<TokenLogo token={USDC} size={32} surfaceColor="#000" lazy />);
    expect(ipcRenderer.invoke).not.toHaveBeenCalled();
    await act(async () => observed?.([{ isIntersecting: true }]));
    expect(ipcRenderer.invoke).toHaveBeenCalledWith("swapLogo:get", USDC.logoURI);
  });

  it("Tests that a logo that is not lazy is asked for at once", () => {
    render(<TokenLogo token={USDC} size={32} surfaceColor="#000" />);
    expect(ipcRenderer.invoke).toHaveBeenCalledWith("swapLogo:get", USDC.logoURI);
  });
});
