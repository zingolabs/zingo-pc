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
import { MenuAction, onMenuAction, takeAfterSwitch } from "../sideBar/menuBridge";
import { SyncAllContext } from "../../syncAll";
import { TotalBalanceClass } from "../appstate";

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
    render(
      <WalletSwitcher
        navigateToLoadingScreenChangingWallet={jest.fn()}
        renameWallet={jest.fn()}
        orderWallets={jest.fn()}
      />,
      {
        contextOverrides: { currentWallet: null },
      },
    );
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("renders nothing while a wallet is still loading", () => {
    render(
      <WalletSwitcher
        navigateToLoadingScreenChangingWallet={jest.fn()}
        renameWallet={jest.fn()}
        orderWallets={jest.fn()}
      />,
      {
        contextOverrides: { currentWallet: {} as WalletType },
      },
    );
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("shows the current wallet with its network", () => {
    render(
      <WalletSwitcher
        navigateToLoadingScreenChangingWallet={jest.fn()}
        renameWallet={jest.fn()}
        orderWallets={jest.fn()}
      />,
      {
        contextOverrides: { currentWallet: main, wallets: [main] },
      },
    );
    expect(screen.getByText("Main wallet")).toBeInTheDocument();
    expect(screen.getByText(/Mainnet/)).toBeInTheDocument();
  });

  it("groups the wallets by network", () => {
    render(
      <WalletSwitcher
        navigateToLoadingScreenChangingWallet={jest.fn()}
        renameWallet={jest.fn()}
        orderWallets={jest.fn()}
      />,
      {
        contextOverrides: { currentWallet: main, wallets: [test, second, main] },
      },
    );
    open();
    const mainnet = screen.getByRole("group", { name: "Mainnet" });
    const testnet = screen.getByRole("group", { name: "Testnet" });
    const names = within(mainnet)
      .getAllByRole("button")
      .filter((b) => !b.getAttribute("aria-label")?.startsWith("Options for"))
      .map((b) => b.textContent);
    expect(names[0]).toMatch(/Main wallet/);
    expect(names[1]).toMatch(/Savings/);
    expect(within(testnet).getByRole("button", { name: /^Test wallet/ })).toBeInTheDocument();
  });

  it("marks the current wallet", () => {
    render(
      <WalletSwitcher
        navigateToLoadingScreenChangingWallet={jest.fn()}
        renameWallet={jest.fn()}
        orderWallets={jest.fn()}
      />,
      {
        contextOverrides: { currentWallet: main, wallets: [main, second] },
      },
    );
    open();
    expect(screen.getByRole("button", { name: /Main wallet/, current: true })).toBeInTheDocument();
  });

  it("saves the chosen wallet and reopens", async () => {
    const reopen = jest.fn();
    const openErrorModal = jest.fn();
    render(
      <WalletSwitcher
        navigateToLoadingScreenChangingWallet={reopen}
        renameWallet={jest.fn()}
        orderWallets={jest.fn()}
      />,
      {
        contextOverrides: { currentWallet: main, wallets: [main, second], openErrorModal },
      },
    );
    open();
    fireEvent.click(screen.getByRole("button", { name: /^Savings/ }));
    await waitFor(() => expect(reopen).toHaveBeenCalledTimes(1));
    expect(openErrorModal).not.toHaveBeenCalled();
    expect(ipcRenderer.invoke).toHaveBeenCalledWith("saveSettings", { key: "currentwalletid", value: 3 });
  });

  it("does nothing when the current wallet is chosen again", () => {
    const reopen = jest.fn();
    render(
      <WalletSwitcher
        navigateToLoadingScreenChangingWallet={reopen}
        renameWallet={jest.fn()}
        orderWallets={jest.fn()}
      />,
      {
        contextOverrides: { currentWallet: main, wallets: [main, second] },
      },
    );
    open();
    fireEvent.click(screen.getByRole("button", { name: /^Main wallet/, current: true }));
    expect(reopen).not.toHaveBeenCalled();
    expect(ipcRenderer.invoke).not.toHaveBeenCalledWith("saveSettings", expect.anything());
  });

  it("goes to add a wallet", () => {
    render(
      <WalletSwitcher
        navigateToLoadingScreenChangingWallet={jest.fn()}
        renameWallet={jest.fn()}
        orderWallets={jest.fn()}
      />,
      {
        contextOverrides: { currentWallet: main, wallets: [main] },
      },
    );
    open();
    fireEvent.click(screen.getByRole("button", { name: /Add wallet/i }));
    expect(mockNavigate).toHaveBeenCalledWith("/addnewwallet", { state: { mode: "addnew" } });
  });

  it("offers a filter only past six wallets", () => {
    const many = Array.from({ length: 7 }, (_, i) => makeWallet(i + 1, `Wallet ${i + 1}`, main.chain_name));
    render(
      <WalletSwitcher
        navigateToLoadingScreenChangingWallet={jest.fn()}
        renameWallet={jest.fn()}
        orderWallets={jest.fn()}
      />,
      {
        contextOverrides: { currentWallet: many[0], wallets: many },
      },
    );
    open();
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "7" } });
    expect(screen.getByRole("button", { name: /^Wallet 7/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Wallet 2/ })).not.toBeInTheDocument();
  });

  it("has no filter with few wallets", () => {
    render(
      <WalletSwitcher
        navigateToLoadingScreenChangingWallet={jest.fn()}
        renameWallet={jest.fn()}
        orderWallets={jest.fn()}
      />,
      {
        contextOverrides: { currentWallet: main, wallets: [main, second] },
      },
    );
    open();
    expect(screen.queryByRole("searchbox")).not.toBeInTheDocument();
  });

  it("names itself on the rail", () => {
    render(
      <WalletSwitcher
        navigateToLoadingScreenChangingWallet={jest.fn()}
        renameWallet={jest.fn()}
        orderWallets={jest.fn()}
        compact
      />,
      {
        contextOverrides: { currentWallet: main, wallets: [main] },
      },
    );
    expect(screen.getByRole("button", { name: /Main wallet/ })).toHaveAttribute("title", "Main wallet");
    expect(screen.queryByText("Main wallet")).not.toBeInTheDocument();
  });

  it("Tests that a wallet's menu runs an action at once on the open wallet", () => {
    const seen: MenuAction[] = [];
    const stop = onMenuAction((a) => seen.push(a));
    render(
      <WalletSwitcher
        navigateToLoadingScreenChangingWallet={jest.fn()}
        renameWallet={jest.fn()}
        orderWallets={jest.fn()}
      />,
      {
        contextOverrides: { currentWallet: main, wallets: [main, second] },
      },
    );
    open();
    fireEvent.click(screen.getByRole("button", { name: "Options for Main wallet" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Rescan wallet" }));
    stop();
    expect(seen).toEqual(["rescan"]);
  });

  it("Tests that an action on another wallet asks first, then switches and keeps the action for it", async () => {
    const reopen = jest.fn();
    const openConfirmModal = jest.fn();
    render(
      <WalletSwitcher
        navigateToLoadingScreenChangingWallet={reopen}
        renameWallet={jest.fn()}
        orderWallets={jest.fn()}
      />,
      {
        contextOverrides: { currentWallet: main, wallets: [main, second], openConfirmModal },
      },
    );
    open();
    fireEvent.click(screen.getByRole("button", { name: "Options for Savings" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Delete wallet" }));
    expect(openConfirmModal).toHaveBeenCalledWith(
      "Switch to Savings first?",
      expect.stringContaining("first switch to Savings"),
      expect.any(Function),
      undefined,
      { label: "Switch and continue" },
    );
    expect(reopen).not.toHaveBeenCalled();
    openConfirmModal.mock.calls[0][2]();
    await waitFor(() => expect(reopen).toHaveBeenCalledTimes(1));
    expect(ipcRenderer.invoke).toHaveBeenCalledWith("saveSettings", { key: "currentwalletid", value: 3 });
    expect(takeAfterSwitch(3)).toBe("deletewallet");
  });

  it("Tests that a viewing-key wallet's menu offers its viewing key, not a seed", () => {
    const vk = { ...second, creationType: CreationTypeEnum.Ufvk };
    render(
      <WalletSwitcher
        navigateToLoadingScreenChangingWallet={jest.fn()}
        renameWallet={jest.fn()}
        orderWallets={jest.fn()}
      />,
      {
        contextOverrides: { currentWallet: main, wallets: [main, vk] },
      },
    );
    open();
    fireEvent.click(screen.getByRole("button", { name: "Options for Savings" }));
    expect(screen.getByRole("menuitem", { name: "Viewing key" })).toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: /Seed phrase/ })).not.toBeInTheDocument();
  });

  it("Tests that any wallet can be renamed without switching to it", async () => {
    const renameWallet = jest.fn().mockResolvedValue(undefined);
    const reopen = jest.fn();
    render(
      <WalletSwitcher
        navigateToLoadingScreenChangingWallet={reopen}
        renameWallet={renameWallet}
        orderWallets={jest.fn()}
      />,
      {
        contextOverrides: { currentWallet: main, wallets: [main, second] },
      },
    );
    open();
    fireEvent.click(screen.getByRole("button", { name: "Options for Savings" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Rename" }));
    const field = await screen.findByRole("textbox", { name: "Wallet name" });
    fireEvent.change(field, { target: { value: "Vault" } });
    fireEvent.click(screen.getByRole("button", { name: "Save name" }));
    await waitFor(() => expect(renameWallet).toHaveBeenCalledWith(3, "Vault"));
    expect(reopen).not.toHaveBeenCalled();
  });

  it("Tests that a wallet moves up one place among its network when its arrow is used while ordering", async () => {
    const orderWallets = jest.fn().mockResolvedValue(undefined);
    const reopen = jest.fn();
    render(
      <WalletSwitcher
        navigateToLoadingScreenChangingWallet={reopen}
        renameWallet={jest.fn()}
        orderWallets={orderWallets}
      />,
      { contextOverrides: { currentWallet: main, wallets: [main, second, test] } },
    );
    open();
    fireEvent.click(screen.getByRole("button", { name: "Order list" }));
    expect(screen.queryByRole("button", { name: "Options for Savings" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Move Savings down" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Move Test wallet up" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Move Savings up" }));
    await waitFor(() => expect(orderWallets).toHaveBeenCalledWith([3, 1]));
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(screen.getByRole("button", { name: "Options for Savings" })).toBeInTheDocument();
    expect(reopen).not.toHaveBeenCalled();
  });

  it("Tests that a wallet dropped on another of its network takes its place while ordering", async () => {
    const orderWallets = jest.fn().mockResolvedValue(undefined);
    const third = makeWallet(4, "Travel", ServerChainNameEnum.mainChainName);
    render(
      <WalletSwitcher
        navigateToLoadingScreenChangingWallet={jest.fn()}
        renameWallet={jest.fn()}
        orderWallets={orderWallets}
      />,
      { contextOverrides: { currentWallet: main, wallets: [main, second, third] } },
    );
    open();
    fireEvent.click(screen.getByRole("button", { name: "Order list" }));
    const rowOf = (name: string) =>
      screen.getByRole("button", { name: `Move ${name} up` }).closest("[draggable]") as HTMLElement;
    const dataTransfer = { setData: jest.fn(), effectAllowed: "" };
    fireEvent.dragStart(rowOf("Travel"), { dataTransfer });
    fireEvent.dragOver(rowOf("Main wallet"), { dataTransfer });
    fireEvent.drop(rowOf("Main wallet"), { dataTransfer });
    await waitFor(() => expect(orderWallets).toHaveBeenCalledWith([4, 1, 3]));
  });

  it("Tests that the list offers no ordering when no network has two wallets", () => {
    render(
      <WalletSwitcher
        navigateToLoadingScreenChangingWallet={jest.fn()}
        renameWallet={jest.fn()}
        orderWallets={jest.fn()}
      />,
      { contextOverrides: { currentWallet: main, wallets: [main, test] } },
    );
    open();
    expect(screen.queryByRole("button", { name: "Order list" })).not.toBeInTheDocument();
  });

  it("Tests that the wallets of a network follow the order the user gave them", () => {
    render(
      <WalletSwitcher
        navigateToLoadingScreenChangingWallet={jest.fn()}
        renameWallet={jest.fn()}
        orderWallets={jest.fn()}
      />,
      {
        contextOverrides: {
          currentWallet: main,
          wallets: [
            { ...main, order: 1 },
            { ...second, order: 0 },
          ],
        },
      },
    );
    open();
    const names = within(screen.getByRole("group", { name: "Mainnet" }))
      .getAllByRole("button")
      .filter((b) => !b.getAttribute("aria-label")?.startsWith("Options for"))
      .map((b) => b.textContent);
    expect(names[0]).toMatch(/Savings/);
    expect(names[1]).toMatch(/Main wallet/);
  });

  it("Tests that the open wallet shows its balance and another its last Sync all result", () => {
    const totalBalance = Object.assign(new TotalBalanceClass(), { totalOrchardBalance: 1.5 });
    render(
      <SyncAllContext.Provider value={{ progress: { 3: { kind: "synced" } } } as never}>
        <WalletSwitcher
          navigateToLoadingScreenChangingWallet={jest.fn()}
          renameWallet={jest.fn()}
          orderWallets={jest.fn()}
        />
      </SyncAllContext.Provider>,
      { contextOverrides: { currentWallet: main, wallets: [main, second], totalBalance } },
    );
    open();
    expect(screen.getByRole("button", { name: /^Main wallet/, current: true })).toHaveTextContent(/1\.5/);
    expect(screen.getByRole("button", { name: /^Savings/ })).toHaveTextContent("Synced");
  });
  it("Tests that a right-click on a wallet opens its menu and Escape closes it", () => {
    render(
      <WalletSwitcher
        navigateToLoadingScreenChangingWallet={jest.fn()}
        renameWallet={jest.fn()}
        orderWallets={jest.fn()}
      />,
      {
        contextOverrides: { currentWallet: main, wallets: [main, second] },
      },
    );
    open();
    fireEvent.contextMenu(screen.getByRole("button", { name: /^Savings/ }));
    expect(screen.getByRole("menu")).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "Delete wallet" })).toBeInTheDocument();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
  });

  it("Tests that a closed wallet shows its saved balance and a seed not backed up says so", () => {
    const saved = { ...second, savedBalance: 2.25, backedUp: false };
    render(
      <WalletSwitcher
        navigateToLoadingScreenChangingWallet={jest.fn()}
        renameWallet={jest.fn()}
        orderWallets={jest.fn()}
      />,
      {
        contextOverrides: { currentWallet: main, wallets: [main, saved] },
      },
    );
    open();
    const row = screen.getByRole("button", { name: /^Savings/ });
    expect(row).toHaveTextContent(/2\.25/);
    expect(row).toHaveTextContent("Not backed up");
  });
});
