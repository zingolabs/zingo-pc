import React, { useState } from "react";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { render } from "../../test-utils";
import {
  AddressBookEntryClass,
  InfoClass,
  ServerChainNameEnum,
  TotalBalanceClass,
  ValueTransferClass,
  ValueTransferKindEnum,
  ValueTransferStatusEnum,
} from "../appstate";
import UnifiedAddressClass from "../appstate/classes/UnifiedAddressClass";
import { ContextApp } from "../../context/ContextAppState";
import routes from "../../constants/routes.json";
import { DEFAULT_LAYOUT, parseLayout } from "./dashboardLayout";

jest.mock("../../electronBridge");

const mockNavigate = jest.fn();
jest.mock("react-router-dom", () => {
  const actual = jest.requireActual("react-router-dom");
  return { ...actual, useNavigate: () => mockNavigate };
});

const mockTokens = [
  {
    chain: "BTC",
    chainId: "bitcoin",
    ticker: "BTC",
    identifier: "BTC.BTC",
    symbol: "BTC",
    name: "Bitcoin",
    decimals: 8,
  },
  { chain: "ETH", chainId: "1", ticker: "ETH", identifier: "ETH.ETH", symbol: "ETH", name: "Ethereum", decimals: 18 },
];
// One object, as the provider holds one: a new one each render would reload the catalog forever.
const mockSwapService = { listRoutableTokens: async () => mockTokens };
jest.mock("../../context/ContextSwapService", () => ({
  ...jest.requireActual("../../context/ContextSwapService"),
  useSwapService: () => mockSwapService,
}));

// eslint-disable-next-line @typescript-eslint/no-require-imports
const Dashboard = require("./Dashboard").default;
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { ipcRenderer, native, clipboard } = require("../../electronBridge");

const info = Object.assign(new InfoClass(), {
  serverUri: "https://lightd.example",
  chainName: ServerChainNameEnum.mainChainName,
  latestBlock: 2_500_000,
  currencyName: "ZEC",
});
const wallet = { id: 0, fileName: "z.dat", alias: "w", chain_name: ServerChainNameEnum.mainChainName } as any;
const sent = new ValueTransferClass(
  ValueTransferKindEnum.sent,
  10,
  100,
  ValueTransferStatusEnum.confirmed,
  "txid1",
  Math.floor(Date.now() / 1000),
  1.5,
  "u1someone",
);

/** The Dashboard with a live discreet switch, as Routes holds it. */
const mockSendTransaction = jest.fn();

const Harness = ({ overrides }: { overrides: Record<string, unknown> }) => {
  const [discreet, setDiscreet] = useState<boolean>(false);
  return (
    <ContextApp.Consumer>
      {(base) => (
        <ContextApp.Provider value={{ ...base, ...overrides, discreet, setDiscreet } as any}>
          <Dashboard
            navigateToHistory={jest.fn()}
            doRescan={jest.fn()}
            sendTransaction={mockSendTransaction}
            followZnsAlias={jest.fn()}
          />
        </ContextApp.Provider>
      )}
    </ContextApp.Consumer>
  );
};

const renderDash = (overrides: Record<string, unknown> = {}, saved?: unknown) => {
  ipcRenderer.invoke.mockImplementation(async (channel: string) =>
    channel === "loadSettings" ? { dashboard: saved } : undefined,
  );
  return render(
    <Harness
      overrides={{
        currentWallet: wallet,
        info,
        totalBalance: Object.assign(new TotalBalanceClass(), { totalOrchardBalance: 2.25 }),
        valueTransfers: [sent],
        ...overrides,
      }}
    />,
  );
};

const openCustomize = () => fireEvent.click(screen.getByRole("button", { name: "Customize Dashboard" }));
const pickSlot = (name: RegExp) => {
  openCustomize();
  fireEvent.click(within(screen.getByRole("dialog", { name: "Customize Dashboard" })).getByRole("button", { name }));
};

beforeEach(() => {
  mockNavigate.mockReset();
  ipcRenderer.invoke.mockReset();
});

describe("Dashboard extras", () => {
  it("Tests that the eye hides the balance and the transfers, and shows them again", () => {
    renderDash();
    expect(screen.getByTestId("total-balance")).toHaveTextContent("2.25");
    fireEvent.click(screen.getByRole("button", { name: "Hide amounts" }));
    expect(screen.getByTestId("total-balance")).not.toHaveTextContent("2.25");
    expect(screen.queryByText(/1\.5 ZEC/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Show amounts" }));
    expect(screen.getByTestId("total-balance")).toHaveTextContent("2.25");
  });

  it("Tests that the saved layout is read, and a change is saved", async () => {
    renderDash({}, { ...DEFAULT_LAYOUT, transfers: false });
    await waitFor(() => expect(screen.queryByText("Last Transactions")).not.toBeInTheDocument());
    openCustomize();
    fireEvent.click(screen.getByRole("switch", { name: "Last Transactions" }));
    expect(ipcRenderer.invoke).toHaveBeenCalledWith("saveSettings", {
      key: "dashboard",
      value: DEFAULT_LAYOUT,
    });
    expect(screen.getByRole("heading", { name: "Last Transactions" })).toBeInTheDocument();
  });

  it("Tests that the sync bar can be hidden and Reset brings everything back", async () => {
    renderDash();
    expect(screen.getByTestId("sync-headline")).toBeInTheDocument();
    openCustomize();
    fireEvent.click(screen.getByRole("switch", { name: "Sync status bar" }));
    expect(screen.queryByTestId("sync-headline")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Reset" }));
    expect(screen.getByTestId("sync-headline")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Reset" })).not.toBeInTheDocument();
  });

  it("Tests that hidden amounts also hide each pool's share", () => {
    renderDash();
    fireEvent.click(screen.getByRole("button", { name: "Hide amounts" }));
    fireEvent.click(screen.getByRole("button", { name: /^Pools/ }));
    const dialog = screen.getByRole("dialog", { name: "Pools" });
    expect(within(dialog).queryByText(/%/)).not.toBeInTheDocument();
    expect(within(screen.getByTestId("pools-bar")).queryAllByRole("button")).toHaveLength(0);
  });

  it("Tests that Quick Receive shows the wallet's first unified address", () => {
    renderDash({
      addressesUnified: [new UnifiedAddressClass(0, 0, "u1abcdefghijklmnopqrstuvwxyz", true, true, false)],
    });
    pickSlot(/^Quick Receive/);
    expect(screen.getByRole("heading", { name: "Quick Receive" })).toBeInTheDocument();
    expect(screen.getByText("u1abcdef…stuvwxyz")).toBeInTheDocument();
  });

  it("Tests that Full Send opens Send with the contact, amount and memo typed in Quick Send", () => {
    const setSendTo = jest.fn();
    renderDash({
      setSendTo,
      addressBook: [new AddressBookEntryClass("Alice", "u1alice", ServerChainNameEnum.mainChainName, "ZEC")],
    });
    pickSlot(/^Quick Send/);
    expect(screen.getByRole("textbox", { name: "Zcash address" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Send to Alice" }));
    expect(screen.getByText("Alice")).toBeInTheDocument();
    expect(screen.queryByRole("textbox", { name: "Zcash address" })).not.toBeInTheDocument();
    expect(screen.queryByRole("textbox", { name: "Encrypted memo (optional)" })).not.toBeInTheDocument();
    fireEvent.change(screen.getByRole("textbox", { name: "ZEC amount" }), { target: { value: "0.5" } });
    fireEvent.click(screen.getByRole("button", { name: "+ Add encrypted memo (optional)" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Encrypted memo (optional)" }), { target: { value: "hi" } });
    fireEvent.click(screen.getByRole("button", { name: "Complete →" }));
    expect(setSendTo).toHaveBeenCalledWith(
      expect.objectContaining({ address: "u1alice", amount: 0.5, memoString: "hi" }),
    );
    expect(mockNavigate).toHaveBeenCalledWith(routes.SEND);
  });

  it("Tests that Full Send carries the ZNS name of a contact picked in Quick Send", () => {
    const setSendTo = jest.fn();
    renderDash({
      setSendTo,
      addressBook: [new AddressBookEntryClass("Pepe", "u1old", ServerChainNameEnum.mainChainName, "ZEC", "pepe.zec")],
    });
    pickSlot(/^Quick Send/);
    fireEvent.click(screen.getByRole("button", { name: "Send to Pepe" }));
    fireEvent.click(screen.getByRole("button", { name: "Complete →" }));
    expect(setSendTo).toHaveBeenCalledWith(expect.objectContaining({ address: "u1old", znsAlias: "pepe.zec" }));
  });

  it("Tests that Quick Send prices the send and opens the confirmation here when it is ready", async () => {
    native.parse_address.mockResolvedValue(
      JSON.stringify({
        status: "success",
        address_kind: "unified",
        chain_name: ServerChainNameEnum.mainChainName,
        receivers_available: ["orchard"],
      }),
    );
    native.get_spendable_balance_with_address.mockResolvedValue(JSON.stringify({ spendable_balance: 2 * 10 ** 8 }));
    native.send.mockResolvedValue(JSON.stringify({ fee: 10_000 }));
    renderDash({
      mixnetView: {
        ...jest.requireActual("../../rpc/components/mixnetPresenter").UNKNOWN_MIXNET_VIEW,
        sendBlocked: false,
      },
      addressBook: [new AddressBookEntryClass("Alice", "u1alice", ServerChainNameEnum.mainChainName, "ZEC")],
    });
    pickSlot(/^Quick Send/);
    const review = screen.getByRole("button", { name: "Review & send →" });
    expect(review).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Send to Alice" }));
    fireEvent.change(screen.getByRole("textbox", { name: "ZEC amount" }), { target: { value: "0.5" } });
    expect(await screen.findByText("Fee 0.0001 ZEC")).toBeInTheDocument();
    expect(screen.getByTestId("quick-fee")).toHaveTextContent("Total 0.5001 ZEC");
    await waitFor(() => expect(review).toBeEnabled());
    fireEvent.click(review);
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
    expect(mockNavigate).not.toHaveBeenCalledWith(routes.SEND);
  });

  it("Tests that Quick Send says what is wrong when the amount is over what can be spent", async () => {
    native.parse_address.mockResolvedValue(
      JSON.stringify({
        status: "success",
        address_kind: "unified",
        chain_name: ServerChainNameEnum.mainChainName,
        receivers_available: ["orchard"],
      }),
    );
    native.get_spendable_balance_with_address.mockResolvedValue(JSON.stringify({ spendable_balance: 1 * 10 ** 8 }));
    renderDash({
      addressBook: [new AddressBookEntryClass("Alice", "u1alice", ServerChainNameEnum.mainChainName, "ZEC")],
    });
    pickSlot(/^Quick Send/);
    fireEvent.click(screen.getByRole("button", { name: "Send to Alice" }));
    fireEvent.change(screen.getByRole("textbox", { name: "ZEC amount" }), { target: { value: "5" } });
    expect(await screen.findByText("Amount Exceeds Balance")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Review & send →" })).toBeDisabled();
  });

  it("Tests that Quick Send fills in the most that can be sent from the available balance", async () => {
    native.get_spendable_balance_with_address.mockResolvedValue(JSON.stringify({ spendable_balance: 2 * 10 ** 8 }));
    renderDash({
      totalBalance: { ...new TotalBalanceClass(), totalSpendableBalance: 2 },
      addressBook: [new AddressBookEntryClass("Alice", "u1alice", ServerChainNameEnum.mainChainName, "ZEC")],
    });
    pickSlot(/^Quick Send/);
    fireEvent.click(screen.getByRole("button", { name: "Send to Alice" }));
    const max = await screen.findByRole("button", { name: "Avail. 2 ZEC" });
    fireEvent.click(max);
    expect(screen.getByRole("textbox", { name: "ZEC amount" })).toHaveValue("2");
  });

  it("Tests that Quick Send drops the picked contact with Change", () => {
    renderDash({
      addressBook: [new AddressBookEntryClass("Alice", "u1alice", ServerChainNameEnum.mainChainName, "ZEC")],
    });
    pickSlot(/^Quick Send/);
    fireEvent.click(screen.getByRole("button", { name: "Send to Alice" }));
    fireEvent.click(screen.getByRole("button", { name: "Change" }));
    expect(screen.queryByText("Alice")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Send to Alice" })).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Zcash address" })).toHaveValue("");
  });

  it("Tests that Request Payment builds a shielded link from the amount and memo and copies it whole", () => {
    const address = "u1abcdefghijklmnopqrstuvwxyz";
    renderDash({ addressesUnified: [new UnifiedAddressClass(0, 0, address, true, true, false)] });
    pickSlot(/^Request Payment/);
    fireEvent.change(screen.getByRole("textbox", { name: "Amount (ZEC)" }), { target: { value: "0.5" } });
    fireEvent.change(screen.getByRole("textbox", { name: "Memo (optional)" }), { target: { value: "Lunch" } });
    const uri = screen.getByTestId("quick-request-uri");
    expect(uri).toHaveTextContent("u1abcdef…stuvwxyz");
    expect(uri).toHaveTextContent("amount=0.5");
    fireEvent.click(screen.getByRole("button", { name: "Copy payment link" }));
    const copied: string = clipboard.writeText.mock.calls[0][0];
    expect(copied.startsWith(`zcash:${address}?`)).toBe(true);
    expect(copied).toContain("amount=0.5");
  });

  it("Tests that a layout saved with Financial Insight falls back to the default panel", () => {
    expect(parseLayout({ rightSlot: "insight" }).rightSlot).toBe(DEFAULT_LAYOUT.rightSlot);
  });

  it("Tests that a view-only wallet is not offered Quick Send but can request a payment", () => {
    renderDash({ readOnly: true });
    openCustomize();
    const dialog = screen.getByRole("dialog", { name: "Customize Dashboard" });
    expect(within(dialog).getByRole("button", { name: /^Quick Send/ })).toBeDisabled();
    expect(within(dialog).getByRole("button", { name: /^Request Payment/ })).toBeEnabled();
    expect(within(dialog).queryByRole("button", { name: /^Quick Swap/ })).not.toBeInTheDocument();
  });

  it("Tests that a layout saved with Quick Swap falls back to the default panel", () => {
    expect(parseLayout({ rightSlot: "swap" }).rightSlot).toBe(DEFAULT_LAYOUT.rightSlot);
  });

  it("Tests that a send to several recipients reads as one row, as in History", () => {
    const second = Object.assign(Object.create(Object.getPrototypeOf(sent)), sent, { address: "u1other", amount: 2 });
    renderDash({ valueTransfers: [sent, second] });
    expect(screen.getByText("Recipients (2)")).toBeInTheDocument();
  });

  it("Tests that a saved layout with an unknown value keeps the rest", () => {
    expect(parseLayout({ syncBar: false, rightSlot: "nonsense" })).toEqual({
      ...DEFAULT_LAYOUT,
      syncBar: false,
    });
  });
});
