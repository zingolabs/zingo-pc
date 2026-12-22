import React from "react";
import { fireEvent, screen } from "@testing-library/react";
import { render } from "../../test-utils";
import AssetPicker from "./AssetPicker";
import type { TokenEntryType } from "../../swap";

jest.mock("../../electronBridge");

beforeAll(() => {
  const div = document.createElement("div");
  div.setAttribute("id", "root");
  document.body.appendChild(div);
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require("react-modal").setAppElement("#root");
});

const token = (chain: string, ticker: string, name: string, address?: string): TokenEntryType => ({
  chain,
  chainId: chain.toLowerCase(),
  ticker,
  identifier: `${chain}.${ticker}${address ? `-${address}` : ""}`,
  symbol: ticker,
  name,
  decimals: 8,
  address,
});

const BTC = token("BTC", "BTC", "Bitcoin");
const USDC_ETH = token("ETH", "USDC", "USD Coin", "0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48");
const USDC_ARB = token("ARB", "USDC", "USD Coin", "0xaf88d065e77c8cc2239327c5edb3a432268e5831");
const DOGE = token("DOGE", "DOGE", "Dogecoin");
const TOKENS = [DOGE, USDC_ETH, BTC, USDC_ARB];

const open = (selected: TokenEntryType | null = null) => {
  const onSelect = jest.fn();
  const closeModal = jest.fn();
  render(<AssetPicker tokens={TOKENS} selected={selected} modalIsOpen closeModal={closeModal} onSelect={onSelect} />);
  return { onSelect, closeModal };
};

describe("AssetPicker", () => {
  it("Tests that the coins are grouped by ticker, popular first, when nothing is typed.", () => {
    open();
    const titles = screen.getAllByRole("button").map((button) => button.textContent ?? "");
    const at = (text: string) => titles.findIndex((title) => title.startsWith(text));
    expect(screen.getByText("Popular")).toBeInTheDocument();
    expect(screen.getByText("More")).toBeInTheDocument();
    expect(at("BTC")).toBeLessThan(at("DOGE"));
    expect(at("USDC")).toBeLessThan(at("DOGE"));
    expect(screen.getByText("2 networks")).toBeInTheDocument();
  });

  it("Tests that a coin on one network is chosen when pressed.", () => {
    const { onSelect, closeModal } = open();
    fireEvent.click(screen.getByRole("button", { name: /^DOGE/ }));
    expect(onSelect).toHaveBeenCalledWith(DOGE);
    expect(closeModal).toHaveBeenCalled();
  });

  it("Tests that a coin on several networks asks for the network, with the warning, when pressed.", () => {
    const { onSelect } = open();
    fireEvent.click(screen.getByText("2 networks"));
    expect(screen.getByText("Choose USDC network")).toBeInTheDocument();
    expect(screen.getByText("Sending USDC on the wrong network will lose your funds.")).toBeInTheDocument();
    fireEvent.click(screen.getByTitle(USDC_ARB.address as string));
    expect(onSelect).toHaveBeenCalledWith(USDC_ARB);
  });

  it("Tests that the network step goes back to every coin when Back is pressed.", () => {
    open();
    fireEvent.click(screen.getByText("2 networks"));
    fireEvent.click(screen.getByRole("button", { name: "Back to all coins" }));
    expect(screen.getByText("Popular")).toBeInTheDocument();
  });

  it("Tests that a search lists matching coins first, then the coins on a matching network.", () => {
    open();
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "doge" } });
    expect(screen.getByRole("button", { name: /^DOGE/ })).toBeInTheDocument();
    expect(screen.queryByText("Bitcoin")).not.toBeInTheDocument();

    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "eth" } });
    expect(screen.getByText("On matching networks")).toBeInTheDocument();
    expect(screen.getByText(/USD Coin on Ethereum/)).toBeInTheDocument();
  });

  it("Tests that a search with no match says so.", () => {
    open();
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "zzz" } });
    expect(screen.getByText("No coins or networks match “zzz”.")).toBeInTheDocument();
  });

  it("Tests that a long catalog mounts its rows a page at a time, the next page on scroll.", () => {
    const many = Array.from({ length: 100 }, (_, i) => token("ETH", `T${String(i).padStart(3, "0")}`, `Token ${i}`));
    render(<AssetPicker tokens={many} selected={null} modalIsOpen closeModal={jest.fn()} onSelect={jest.fn()} />);
    const rows = () => screen.getAllByRole("button", { name: /\bT\d{3} Token/ }).length;
    expect(rows()).toBeLessThan(many.length);
    const first = rows();
    fireEvent.scroll(screen.getByTestId("asset-list"));
    expect(rows()).toBeGreaterThan(first);
  });

  it("Tests that a search finds a coin past the rows mounted so far.", () => {
    const many = Array.from({ length: 100 }, (_, i) => token("ETH", `T${String(i).padStart(3, "0")}`, `Token ${i}`));
    render(<AssetPicker tokens={many} selected={null} modalIsOpen closeModal={jest.fn()} onSelect={jest.fn()} />);
    expect(screen.queryByRole("button", { name: /\bT099 Token/ })).not.toBeInTheDocument();
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "T099" } });
    expect(screen.getByRole("button", { name: /\bT099 Token/ })).toBeInTheDocument();
  });
});
