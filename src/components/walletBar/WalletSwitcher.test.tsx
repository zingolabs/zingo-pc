import React from "react";
import { fireEvent, render, screen, waitFor, within } from "../../test-utils";
import WalletSwitcher from "./WalletSwitcher";
import {
  WalletType,
  ServerChainNameEnum,
  CreationTypeEnum,
  PerformanceLevelEnum,
  ServerSelectionEnum,
} from "../appstate";
import { ipcRenderer } from "../../electronBridge";

jest.mock("../../electronBridge");

const mockNavigate = jest.fn();
jest.mock("react-router-dom", () => ({
  ...jest.requireActual("react-router-dom"),
  useNavigate: () => mockNavigate,
}));

const makeWallet = (id: number, alias: string, chain_name: ServerChainNameEnum): WalletType => ({
  id,
  alias,
  chain_name,
  uri: "https://server",
  fileName: "wallet.dat",
  creationType: CreationTypeEnum.Seed,
  performanceLevel: PerformanceLevelEnum.High,
  selection: ServerSelectionEnum.auto,
});

const main = makeWallet(1, "Main wallet", ServerChainNameEnum.mainChainName);
const second = makeWallet(3, "Savings", ServerChainNameEnum.mainChainName);
const test = makeWallet(2, "Test wallet", ServerChainNameEnum.testChainName);

const open = () => fireEvent.click(screen.getByRole("button", { expanded: false }));

beforeEach(() => {
  mockNavigate.mockReset();
  (ipcRenderer.invoke as jest.Mock).mockReset().mockResolvedValue({});
});

describe("WalletSwitcher", () => {
  it("renders nothing with no wallet", () => {
    render(<WalletSwitcher navigateToLoadingScreenChangingWallet={jest.fn()} />, {
      contextOverrides: { currentWallet: null },
    });
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("renders nothing while a wallet is still loading", () => {
    render(<WalletSwitcher navigateToLoadingScreenChangingWallet={jest.fn()} />, {
      contextOverrides: { currentWallet: {} as WalletType },
    });
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("shows the current wallet with its network", () => {
    render(<WalletSwitcher navigateToLoadingScreenChangingWallet={jest.fn()} />, {
      contextOverrides: { currentWallet: main, wallets: [main] },
    });
    expect(screen.getByText("Main wallet")).toBeInTheDocument();
    expect(screen.getByText(/Mainnet/)).toBeInTheDocument();
  });

  it("groups the wallets by network", () => {
    render(<WalletSwitcher navigateToLoadingScreenChangingWallet={jest.fn()} />, {
      contextOverrides: { currentWallet: main, wallets: [test, second, main] },
    });
    open();
    const mainnet = screen.getByRole("group", { name: "Mainnet" });
    const testnet = screen.getByRole("group", { name: "Testnet" });
    const names = within(mainnet)
      .getAllByRole("button")
      .map((b) => b.textContent);
    expect(names[0]).toMatch(/Main wallet/);
    expect(names[1]).toMatch(/Savings/);
    expect(within(testnet).getByRole("button", { name: /Test wallet/ })).toBeInTheDocument();
  });

  it("marks the current wallet", () => {
    render(<WalletSwitcher navigateToLoadingScreenChangingWallet={jest.fn()} />, {
      contextOverrides: { currentWallet: main, wallets: [main, second] },
    });
    open();
    expect(screen.getByRole("button", { name: /Main wallet/, current: true })).toBeInTheDocument();
  });

  it("saves the chosen wallet and reopens", async () => {
    const reopen = jest.fn();
    const openErrorModal = jest.fn();
    render(<WalletSwitcher navigateToLoadingScreenChangingWallet={reopen} />, {
      contextOverrides: { currentWallet: main, wallets: [main, second], openErrorModal },
    });
    open();
    fireEvent.click(screen.getByRole("button", { name: /Savings/ }));
    await waitFor(() => expect(reopen).toHaveBeenCalledTimes(1));
    expect(openErrorModal).toHaveBeenCalledWith("Change Wallet", expect.any(String));
    expect(ipcRenderer.invoke).toHaveBeenCalledWith("saveSettings", { key: "currentwalletid", value: 3 });
  });

  it("does nothing when the current wallet is chosen again", () => {
    const reopen = jest.fn();
    render(<WalletSwitcher navigateToLoadingScreenChangingWallet={reopen} />, {
      contextOverrides: { currentWallet: main, wallets: [main, second] },
    });
    open();
    fireEvent.click(screen.getByRole("button", { name: /Main wallet/, current: true }));
    expect(reopen).not.toHaveBeenCalled();
    expect(ipcRenderer.invoke).not.toHaveBeenCalledWith("saveSettings", expect.anything());
  });

  it("goes to add a wallet", () => {
    render(<WalletSwitcher navigateToLoadingScreenChangingWallet={jest.fn()} />, {
      contextOverrides: { currentWallet: main, wallets: [main] },
    });
    open();
    fireEvent.click(screen.getByRole("button", { name: /Add wallet/i }));
    expect(mockNavigate).toHaveBeenCalledWith("/addnewwallet", { state: { mode: "addnew" } });
  });

  it("offers a filter only past six wallets", () => {
    const many = Array.from({ length: 7 }, (_, i) => makeWallet(i + 1, `Wallet ${i + 1}`, main.chain_name));
    render(<WalletSwitcher navigateToLoadingScreenChangingWallet={jest.fn()} />, {
      contextOverrides: { currentWallet: many[0], wallets: many },
    });
    open();
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "7" } });
    expect(screen.getByRole("button", { name: /Wallet 7/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Wallet 2/ })).not.toBeInTheDocument();
  });

  it("has no filter with few wallets", () => {
    render(<WalletSwitcher navigateToLoadingScreenChangingWallet={jest.fn()} />, {
      contextOverrides: { currentWallet: main, wallets: [main, second] },
    });
    open();
    expect(screen.queryByRole("searchbox")).not.toBeInTheDocument();
  });

  it("names itself on the rail", () => {
    render(<WalletSwitcher navigateToLoadingScreenChangingWallet={jest.fn()} compact />, {
      contextOverrides: { currentWallet: main, wallets: [main] },
    });
    expect(screen.getByRole("button", { name: /Main wallet/ })).toHaveAttribute("title", "Main wallet");
    expect(screen.queryByText("Main wallet")).not.toBeInTheDocument();
  });
});
