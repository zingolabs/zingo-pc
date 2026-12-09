import React from "react";
import { fireEvent, screen, within } from "@testing-library/react";
import { render as baseRender } from "../../test-utils";
import { AddressBookEntryClass, TransparentAddressClass, UnifiedAddressClass, ServerChainNameEnum } from "../appstate";
import { AddressScopeEnum } from "../appstate/enums/AddressScopeEnum";

jest.mock("../../electronBridge");
jest.mock("../../rpc/rpc", () => ({ __esModule: true, default: {} }));

const mockSwapAddresses = new Map<string, unknown>();
jest.mock("../swap/useSwapAddresses", () => ({ useSwapAddresses: () => mockSwapAddresses }));
jest.mock("../swap/SwapDetailModal", () => ({
  __esModule: true,
  default: ({ record }: { record: { swapKitInternalId: string } }) => (
    <div>{`Swap detail ${record.swapKitInternalId}`}</div>
  ),
}));

// eslint-disable-next-line @typescript-eslint/no-require-imports
const Receive = require("./Receive").default;

/** A mainnet wallet with spending keys: the one that gets the Swaps tab. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const mainnetWallet = { id: 1, fileName: "z.dat", alias: "w", chain_name: ServerChainNameEnum.mainChainName } as any;
const render = (ui: React.ReactElement, options: Parameters<typeof baseRender>[1] = {}) =>
  baseRender(ui, { ...options, contextOverrides: { currentWallet: mainnetWallet, ...options.contextOverrides } });

const makeUAddr = (addr: string, idx = 0) => new UnifiedAddressClass(0, idx, addr, true, true, false);
const makeTAddr = (addr: string, idx = 0) => new TransparentAddressClass(0, idx, AddressScopeEnum.external, addr);
const makeInternalTAddr = (addr: string, idx = 0) =>
  new TransparentAddressClass(0, idx, AddressScopeEnum.internal, addr);

const tab = (name: RegExp) =>
  within(screen.getByRole("group", { name: "Address kinds" })).getByRole("button", { name });
const search = (value: string) =>
  fireEvent.change(screen.getByRole("searchbox", { name: "Search addresses" }), { target: { value } });
/** The open address's card, named by the address's name. */
const detail = (name: string) => screen.getByRole("region", { name });

beforeEach(() => mockSwapAddresses.clear());

describe("Receive", () => {
  it("renders the Unified, Transparent and Swaps tabs, with their counts", () => {
    render(<Receive />, {
      contextOverrides: {
        addressesUnified: [makeUAddr("u1one"), makeUAddr("u1two"), makeUAddr("u1three")],
        addressesTransparent: [makeTAddr("t1one")],
      },
    });
    expect(tab(/unified/i)).toHaveTextContent("Unified3");
    expect(tab(/transparent/i)).toHaveTextContent("Transparent1");
    expect(tab(/swaps/i)).toHaveTextContent("Swaps0");
  });

  it("hides the Unified tab when both orchard and sapling pools are disabled", () => {
    render(<Receive />, { contextOverrides: { orchardPool: false, saplingPool: false } });
    expect(
      within(screen.getByRole("group", { name: "Address kinds" })).queryByRole("button", { name: /unified/i }),
    ).toBeNull();
  });

  it("hides the Transparent tab when the transparent pool is disabled", () => {
    render(<Receive />, { contextOverrides: { transparentPool: false } });
    expect(
      within(screen.getByRole("group", { name: "Address kinds" })).queryByRole("button", { name: /transparent/i }),
    ).toBeNull();
  });

  // Newest first, numbered by when each was made.
  it("opens the newest unified address", () => {
    render(<Receive />, { contextOverrides: { addressesUnified: [makeUAddr("u1first"), makeUAddr("u1second")] } });
    const open = detail("Unified Address #2");
    expect(within(open).getByText("Unified address · 1 of 2")).toBeInTheDocument();
    expect(within(open).getByRole("button", { name: /click to copy/i })).toHaveTextContent("u1second");
  });

  it("opens the address picked in the list", () => {
    render(<Receive />, { contextOverrides: { addressesUnified: [makeUAddr("u1first"), makeUAddr("u1second")] } });
    fireEvent.click(screen.getByRole("button", { name: /Unified Address #1/ }));
    expect(detail("Unified Address #1")).toHaveTextContent("Unified address · 2 of 2");
    expect(screen.getByRole("button", { name: /Unified Address #1/ })).toHaveAttribute("aria-current", "true");
  });

  it("lists only external transparent addresses (filters out internal/change)", () => {
    render(<Receive />, {
      contextOverrides: { addressesTransparent: [makeTAddr("t1ext0000000"), makeInternalTAddr("t1int0000000")] },
    });
    fireEvent.click(tab(/transparent/i));
    expect(within(detail("Transparent Address #1")).getByRole("button", { name: /click to copy/i })).toHaveTextContent(
      "t1ext0000000",
    );
    expect(screen.queryByText("t1int0000000")).not.toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: /Transparent Address #/ })).toHaveLength(1);
  });

  it("names an address after its contact", () => {
    const ab = new AddressBookEntryClass("Dave", "u1known", ServerChainNameEnum.mainChainName);
    render(<Receive />, { contextOverrides: { addressesUnified: [makeUAddr("u1known")], addressBook: [ab] } });
    expect(detail("Dave")).toBeInTheDocument();
  });

  it("shows the fetch error banner", () => {
    render(<Receive />, { contextOverrides: { fetchError: { command: "rcv", error: "fail" } as any } });
    expect(screen.getByText("rcv: fail")).toBeInTheDocument();
  });

  it("offers a new address on Unified and Transparent, not on Swaps", () => {
    render(<Receive />);
    expect(screen.getByRole("button", { name: "+ New address" })).toBeInTheDocument();
    fireEvent.click(tab(/swaps/i));
    expect(screen.queryByRole("button", { name: "+ New address" })).not.toBeInTheDocument();
  });
});

describe("Receive — search", () => {
  it("narrows the addresses", () => {
    render(<Receive />, { contextOverrides: { addressesUnified: [makeUAddr("u1first"), makeUAddr("u1second")] } });
    search("first");
    expect(screen.getAllByRole("button", { name: /Unified Address #/ })).toHaveLength(1);
    expect(detail("Unified Address #1")).toBeInTheDocument();
  });

  it("finds an address by its name", () => {
    render(<Receive />, { contextOverrides: { addressesUnified: [makeUAddr("u1first"), makeUAddr("u1second")] } });
    search("#2");
    expect(screen.getAllByRole("button", { name: /Unified Address #/ })).toHaveLength(1);
  });

  // A search that leaves this tab empty says where it found something.
  it("points to the tab that has what this one does not", () => {
    render(<Receive />, {
      contextOverrides: {
        addressesUnified: [makeUAddr("u1first")],
        addressesTransparent: [makeTAddr("t1second"), makeTAddr("t1other")],
      },
    });
    search("second");
    expect(screen.getByText('No addresses match "second"')).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Found 1 in Transparent →" }));

    expect(tab(/transparent/i)).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("searchbox", { name: "Search addresses" })).toHaveValue("second");
    expect(screen.getAllByRole("button", { name: /Transparent Address #/ })).toHaveLength(1);
  });

  it("starts each tab with no search", () => {
    render(<Receive />, { contextOverrides: { addressesUnified: [makeUAddr("u1first")] } });
    search("nothing");
    fireEvent.click(tab(/transparent/i));
    expect(screen.getByRole("searchbox", { name: "Search addresses" })).toHaveValue("");
  });
});

describe("Receive — swap addresses", () => {
  const swapRecord = (id: string, createdAtMs: number, extra: object = {}) => ({
    swapKitInternalId: id,
    createdAtMs,
    sellAsset: { ticker: "USDC" },
    receiveAsset: { ticker: "ZEC" },
    ...extra,
  });

  it("lists them under Swaps, out of Unified, named by their pair", () => {
    mockSwapAddresses.set("u1swap", swapRecord("sw1", 1));
    render(<Receive />, { contextOverrides: { addressesUnified: [makeUAddr("u1mine"), makeUAddr("u1swap")] } });
    expect(tab(/unified/i)).toHaveTextContent("Unified1");
    fireEvent.click(tab(/swaps/i));

    const open = detail("Swap · USDC → ZEC");
    expect(within(open).getByText("Unified address for a swap · 1 of 1")).toBeInTheDocument();
    fireEvent.click(within(open).getByRole("button", { name: "View swap" }));
    expect(screen.getByText("Swap detail sw1")).toBeInTheDocument();
  });

  it("says when a swap was removed or its ID was not saved", () => {
    mockSwapAddresses.set("u1gone", swapRecord("", 2, { removedAtMs: 3 }));
    mockSwapAddresses.set("u1noid", swapRecord("", 1));
    render(<Receive />, { contextOverrides: { addressesUnified: [makeUAddr("u1gone"), makeUAddr("u1noid")] } });
    fireEvent.click(tab(/swaps/i));

    expect(screen.getByText("This swap failed and was removed.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "View swap" })).not.toBeInTheDocument();
    fireEvent.click(screen.getAllByRole("button", { name: /Swap · USDC → ZEC/ })[1]);
    expect(screen.getByText("This swap's ID was not saved.")).toBeInTheDocument();
  });

  it.each([
    ["a viewing-key wallet", { readOnly: true }],
    ["a testnet wallet", { currentWallet: { ...mainnetWallet, chain_name: ServerChainNameEnum.testChainName } }],
    ["a regtest wallet", { currentWallet: { ...mainnetWallet, chain_name: ServerChainNameEnum.regtestChainName } }],
  ])("shows nothing of swaps on %s, its swap addresses under Unified", (_, overrides) => {
    mockSwapAddresses.set("u1swap", swapRecord("sw1", 1));
    render(<Receive />, {
      contextOverrides: { addressesUnified: [makeUAddr("u1mine"), makeUAddr("u1swap")], ...overrides },
    });
    expect(
      within(screen.getByRole("group", { name: "Address kinds" })).queryByRole("button", { name: /swaps/i }),
    ).toBeNull();
    expect(tab(/unified/i)).toHaveTextContent("Unified2");
    expect(screen.queryByText(/Swap · /)).not.toBeInTheDocument();
  });
});
