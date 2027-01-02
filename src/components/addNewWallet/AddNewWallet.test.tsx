import React from "react";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { choose, render } from "../../test-utils";
import AddNewWallet from "./AddNewWallet";
import { ipcRenderer, native } from "../../electronBridge";
import fetchServerList from "../../utils/fetchServerList";
import {
  CreationTypeEnum,
  PerformanceLevelEnum,
  ServerChainNameEnum,
  ServerClass,
  ServerSelectionEnum,
} from "../appstate";
import { SwapStore, readCurrentWalletFingerprint } from "../../swap";
import { useSwapService } from "../../context/ContextSwapService";
import { FfiFailure } from "../../rpc/ffi";

let mockFlatpak = false;
jest.mock("../../electronBridge", () => ({
  ...jest.requireActual("../../__mocks__/electronBridge"),
  get isFlatpak() {
    return mockFlatpak;
  },
}));
jest.mock("../../utils/fetchServerList");
jest.mock("../../rpc/rpc", () => ({ __esModule: true, default: { deinitialize: jest.fn() } }));
// Named rather than automocked: the delete flow only reaches `clearForWallet`
// and the fingerprint read, and a factory keeps the real store — with its
// module-level wallet binding — out of the test entirely.
jest.mock("../../swap", () => ({
  SwapStore: { clearForWallet: jest.fn(), madeAddresses: jest.fn() },
  readCurrentWalletFingerprint: jest.fn(),
  createSwapService: jest.fn(),
  swapRecordToValueTransfer: jest.fn(),
}));
jest.mock("../../context/ContextSwapService", () => ({ useSwapService: jest.fn() }));

const mockSettings = { serveruri: "", serverchain_name: "main", serverselection: "" };

const liveList = fetchServerList as jest.MockedFunction<typeof fetchServerList>;

const liveServer = (uri: string, chain = ServerChainNameEnum.mainChainName): ServerClass => ({
  uri,
  chain_name: chain,
  latency: null,
  default: false,
  obsolete: false,
});

beforeEach(() => {
  (ipcRenderer.invoke as jest.Mock).mockResolvedValue(mockSettings);
  liveList.mockReset().mockResolvedValue([]);
  (useSwapService as jest.Mock).mockReturnValue(null);
  (SwapStore.clearForWallet as jest.Mock).mockResolvedValue(undefined);
  (readCurrentWalletFingerprint as jest.Mock).mockResolvedValue(FINGERPRINT);
  (native.wallet_exists as jest.Mock).mockResolvedValue(true);
  (native.stop_sync as jest.Mock).mockResolvedValue("ok");
  (native.delete_wallet as jest.Mock).mockResolvedValue('{"status":"File deleted successfully"}');
  baseProps.navigateToLoadingScreenChangingWallet.mockClear();
  baseProps.setWallets.mockClear();
  baseProps.setCurrentWallet.mockClear();
});

const FINGERPRINT = "ufvktail16charss";

const baseProps = {
  closeModal: jest.fn(),
  setWallets: jest.fn(),
  removeAddresses: jest.fn(),
  setCurrentWallet: jest.fn(),
  navigateToLoadingScreenChangingWallet: jest.fn(),
  doSaveWallet: jest.fn(),
  clearTimers: jest.fn().mockResolvedValue(undefined),
};

const NEW = "/addnewwallet";
const inMode = (mode: "settings" | "delete") => ({ pathname: NEW, state: { mode } }) as never;

const ONE_WALLET = { wallets: [{ id: 1, alias: "Main" }] as never };

/** Picks how the wallet is added, waits for the settings read, and opens Advanced. */
const openForm = async (option: string, contextOverrides = {}) => {
  render(<AddNewWallet {...baseProps} />, { initialRoute: NEW, contextOverrides });
  fireEvent.click(screen.getByRole("button", { name: new RegExp(option) }));
  fireEvent.click(screen.getByRole("button", { name: /^Advanced/ }));
  await screen.findByRole("button", { name: "List" });
};

describe("AddNewWallet steps", () => {
  it("Tests that the first wallet starts on the four ways in, full screen with the wallpaper switch", () => {
    render(<AddNewWallet {...baseProps} />, { initialRoute: NEW });
    expect(screen.getByRole("heading", { name: "Add a wallet" })).toBeInTheDocument();
    expect(screen.getByText("1 / 3")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Create a new wallet/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Restore from seed phrase/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Import UFVK" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Open .dat file" })).toBeInTheDocument();
    expect(screen.getByTestId("wallpaper")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Change wallpaper: Green valley" }));
    expect(screen.getByRole("dialog", { name: "Wallpaper" })).toBeInTheDocument();
  });

  it("Tests that the currency in use shows on the first screen and is changed there", () => {
    const setFiatCurrency = jest.fn();
    render(<AddNewWallet {...baseProps} />, {
      initialRoute: NEW,
      contextOverrides: { fiat: { currency: "EUR", price: 0 }, setFiatCurrency },
    });
    fireEvent.click(screen.getByRole("button", { name: "Change currency: EUR" }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: /GBP/ }));
    expect(setFiatCurrency).toHaveBeenCalledWith("GBP");
  });

  it("Tests that the language is changed from the first screen", () => {
    render(<AddNewWallet {...baseProps} />, { initialRoute: NEW });
    fireEvent.click(screen.getByRole("button", { name: "Change language: English" }));
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByRole("button", { name: /Español/ })).toBeInTheDocument();
  });

  it("Tests that only a sandboxed build offers the data of another installation", async () => {
    const { unmount } = render(<AddNewWallet {...baseProps} />, { initialRoute: NEW });
    expect(screen.queryByRole("button", { name: /Import from another installation/ })).not.toBeInTheDocument();
    unmount();

    mockFlatpak = true;
    try {
      render(<AddNewWallet {...baseProps} />, { initialRoute: NEW });
      fireEvent.click(screen.getByRole("button", { name: /Import from another installation/ }));
      const dialog = screen.getByRole("dialog", { name: "Import data from another installation" });
      (ipcRenderer.invoke as jest.Mock).mockResolvedValueOnce({
        ok: true,
        sourceDir: "/home/me/.config/Zingo PC",
        present: ["wallets.json"],
      });
      fireEvent.click(within(dialog).getByRole("button", { name: /Choose folder/ }));
      expect(await within(dialog).findByText("wallets.json")).toBeInTheDocument();
      expect(within(dialog).queryByText("AddressBook.json")).not.toBeInTheDocument();
    } finally {
      mockFlatpak = false;
    }
  });

  it("Tests that another wallet is added in a dialog, without the wallpaper", () => {
    render(<AddNewWallet {...baseProps} />, { initialRoute: NEW, contextOverrides: ONE_WALLET });
    expect(screen.getByRole("dialog", { name: "Add wallet" })).toBeInTheDocument();
    expect(screen.queryByTestId("wallpaper")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Change wallpaper/ })).not.toBeInTheDocument();
  });

  it("Tests that each way in has its own fields", async () => {
    render(<AddNewWallet {...baseProps} />, { initialRoute: NEW });
    fireEvent.click(screen.getByRole("button", { name: /Restore from seed phrase/ }));
    expect(screen.getByText("2 / 3")).toBeInTheDocument();
    expect(screen.getByLabelText("Seed phrase (24 words)")).toBeInTheDocument();
    expect(screen.getByLabelText("Wallet birthday")).toBeInTheDocument();
    fireEvent.click(await screen.findByRole("button", { name: "Use default (419200)" }));
    expect(screen.getByLabelText("Wallet birthday")).toHaveValue("419200");
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    fireEvent.click(screen.getByRole("button", { name: "Import UFVK" }));
    expect(screen.getByLabelText("Unified Full Viewing Key")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    fireEvent.click(screen.getByRole("button", { name: "Open .dat file" }));
    expect(screen.getByLabelText("Wallet filename (in Zcash folder)")).toBeInTheDocument();
    expect(screen.queryByLabelText("Wallet birthday")).not.toBeInTheDocument();
  });

  it("Tests that a caller naming the way in opens on its fields", () => {
    render(<AddNewWallet {...baseProps} />, {
      initialRoute: { pathname: NEW, state: { mode: "addnew", type: "seed" } } as never,
    });
    expect(screen.getByLabelText("Seed phrase (24 words)")).toBeInTheDocument();
  });

  it("Tests that Continue says why it cannot go on", async () => {
    await openForm("Restore from seed phrase");
    fireEvent.click(screen.getByRole("button", { name: "List" }));
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(await screen.findByText("Enter your seed phrase.")).toBeInTheDocument();
  });

  it("Tests that the review sums up the wallet and creates it from there", async () => {
    (native.init_new as jest.Mock).mockRejectedValue(new Error("offline"));
    (native.wallet_exists as jest.Mock).mockResolvedValue(false);
    await openForm("Create a new wallet");
    fireEvent.click(screen.getByRole("button", { name: "List" }));
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(await screen.findByRole("heading", { name: "Ready to go" })).toBeInTheDocument();
    expect(screen.getByText("Wallet 1")).toBeInTheDocument();
    expect(screen.getByText("Mainnet")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Create wallet" }));
    await waitFor(() => expect(native.init_new).toHaveBeenCalled());
  });

  // Setting the new wallet in the context mounts this screen again, on its first step.
  it("Tests that a created wallet stays on the review until the start screen takes over", async () => {
    (native.init_new as jest.Mock).mockResolvedValue("{}");
    (native.wallet_exists as jest.Mock).mockResolvedValue(false);
    await openForm("Create a new wallet");
    fireEvent.click(screen.getByRole("button", { name: "List" }));
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    fireEvent.click(await screen.findByRole("button", { name: "Create wallet" }));

    await waitFor(() => expect(baseProps.navigateToLoadingScreenChangingWallet).toHaveBeenCalled(), { timeout: 3000 });
    expect(screen.getByRole("heading", { name: "Ready to go" })).toBeInTheDocument();
    expect(baseProps.setWallets).not.toHaveBeenCalled();
    expect(baseProps.setCurrentWallet).not.toHaveBeenCalled();
  });

  it("Tests that Wallet settings shows the name, network and file", async () => {
    render(<AddNewWallet {...baseProps} />, {
      initialRoute: inMode("settings"),
      contextOverrides: {
        currentWallet: {
          id: 4,
          alias: "Savings",
          fileName: "zingo-wallet-4.dat",
          chain_name: ServerChainNameEnum.mainChainName,
          creationType: CreationTypeEnum.Seed,
        } as never,
      },
    });
    expect(screen.getByRole("heading", { name: "Wallet settings" })).toBeInTheDocument();
    expect(await screen.findByDisplayValue("Savings")).toBeInTheDocument();
    expect(screen.getByText("zingo-wallet-4.dat")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save & reopen" })).toBeInTheDocument();
  });
});

describe("AddNewWallet settings server", () => {
  const serverMoved = jest.fn();
  const custom = {
    id: 4,
    alias: "Savings",
    fileName: "zingo-wallet-4.dat",
    chain_name: ServerChainNameEnum.mainChainName,
    creationType: CreationTypeEnum.Seed,
    uri: "https://old.example:443",
    selection: ServerSelectionEnum.custom,
    performanceLevel: PerformanceLevelEnum.High,
  };

  const saveWithServer = async (uri: string) => {
    render(<AddNewWallet {...baseProps} serverMoved={serverMoved} />, {
      initialRoute: inMode("settings"),
      contextOverrides: { currentWallet: custom as never },
    });
    fireEvent.change(await screen.findByLabelText("Custom server URI"), { target: { value: uri } });
    fireEvent.click(screen.getByRole("button", { name: "Save & reopen" }));
  };

  beforeEach(() => {
    serverMoved.mockClear();
    baseProps.closeModal.mockClear();
    (native.change_server as jest.Mock).mockReset();
  });

  it("Tests that a wallet whose server alone changes moves there without reopening", async () => {
    (native.change_server as jest.Mock).mockResolvedValue("server set");

    await saveWithServer("https://new.example:443");

    await waitFor(() => expect(serverMoved).toHaveBeenCalled());
    expect(native.change_server).toHaveBeenCalledWith("https://new.example:443");
    expect(baseProps.setCurrentWallet).toHaveBeenCalledWith(
      expect.objectContaining({ uri: "https://new.example:443" }),
    );
    expect(baseProps.navigateToLoadingScreenChangingWallet).not.toHaveBeenCalled();
    expect(baseProps.closeModal).toHaveBeenCalled();
  });

  it("Tests that saving the settings keeps what the form does not edit", async () => {
    (native.change_server as jest.Mock).mockResolvedValue("server set");
    render(<AddNewWallet {...baseProps} serverMoved={serverMoved} />, {
      initialRoute: inMode("settings"),
      contextOverrides: {
        currentWallet: { ...custom, backedUp: false, lastKnownPath: "C:/wallets/zingo-wallet-4.dat" } as never,
      },
    });
    fireEvent.change(await screen.findByLabelText("Custom server URI"), {
      target: { value: "https://new.example:443" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save & reopen" }));

    await waitFor(() =>
      expect(ipcRenderer.invoke).toHaveBeenCalledWith(
        "wallets:update",
        expect.objectContaining({
          uri: "https://new.example:443",
          backedUp: false,
          lastKnownPath: "C:/wallets/zingo-wallet-4.dat",
        }),
      ),
    );
  });

  it("Tests that a typed server on another network is refused before the wallet moves", async () => {
    (native.probe_server as jest.Mock).mockResolvedValueOnce('{"outcome":"verified","chain_name":"test"}');

    await saveWithServer("https://testnet.example:443");

    expect(
      await screen.findByText(
        "https://testnet.example:443 is on Testnet, and this wallet is on Mainnet. Settings were not saved.",
      ),
    ).toBeInTheDocument();
    expect(native.change_server).not.toHaveBeenCalled();
    expect(baseProps.setCurrentWallet).not.toHaveBeenCalled();
  });

  it("Tests that a server that does not answer saves nothing", async () => {
    (native.change_server as jest.Mock).mockRejectedValue(new Error("Indexer"));
    const consoleError = jest.spyOn(console, "error").mockImplementation(() => {});

    await saveWithServer("https://down.example:443");

    expect(
      await screen.findByText("https://down.example:443 did not answer. Settings were not saved."),
    ).toBeInTheDocument();
    expect(baseProps.setCurrentWallet).not.toHaveBeenCalled();
    expect(serverMoved).not.toHaveBeenCalled();
    consoleError.mockRestore();
  });

  it("Tests that a wallet taken Offline lets go of its server without reopening", async () => {
    (native.change_server as jest.Mock).mockResolvedValue("server set");
    render(<AddNewWallet {...baseProps} serverMoved={serverMoved} />, {
      initialRoute: inMode("settings"),
      contextOverrides: { currentWallet: custom as never },
    });

    fireEvent.click(await screen.findByRole("switch", { name: "Offline" }));
    fireEvent.click(screen.getByRole("button", { name: "Save & reopen" }));

    await waitFor(() => expect(serverMoved).toHaveBeenCalled());
    expect(native.change_server).toHaveBeenCalledWith("");
    expect(baseProps.setCurrentWallet).toHaveBeenCalledWith(
      expect.objectContaining({ uri: "", selection: ServerSelectionEnum.offline }),
    );
    expect(baseProps.navigateToLoadingScreenChangingWallet).not.toHaveBeenCalled();
  });
});

describe("AddNewWallet offline", () => {
  it("Tests that a wallet created Offline names no server and asks none for its tip", async () => {
    (native.init_new as jest.Mock).mockReset().mockResolvedValue("{}");
    (native.get_latest_block_server as jest.Mock).mockClear();
    (native.wallet_exists as jest.Mock).mockResolvedValue(false);
    await openForm("Create a new wallet");

    fireEvent.click(screen.getByRole("switch", { name: "Offline" }));
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    fireEvent.click(await screen.findByRole("button", { name: "Create wallet" }));

    await waitFor(() => expect(native.init_new).toHaveBeenCalledWith("", "main", "High", 3, expect.any(String)));
    await waitFor(() =>
      expect(ipcRenderer.invoke).toHaveBeenCalledWith(
        "wallets:add",
        expect.objectContaining({ uri: "", selection: ServerSelectionEnum.offline }),
      ),
    );
    expect(native.get_latest_block_server).not.toHaveBeenCalled();
  });

  it("Tests that leaving Offline goes back to Automatic", async () => {
    await openForm("Create a new wallet");

    fireEvent.click(screen.getByRole("switch", { name: "Offline" }));
    expect(screen.getByRole("switch", { name: "Offline" })).toHaveAttribute("aria-checked", "true");
    fireEvent.click(screen.getByRole("switch", { name: "Offline" }));

    expect(await screen.findByText(/zec\.global/)).toBeInTheDocument();
    expect(screen.getByRole("switch", { name: "Offline" })).toHaveAttribute("aria-checked", "false");
  });
});

describe("AddNewWallet server picker", () => {
  // The server block only appears once the settings read has resolved a chain.
  const openList = async () => {
    await openForm("Create a new wallet");
    fireEvent.click(screen.getByRole("button", { name: "List" }));
    return screen.findByRole("listbox");
  };

  it("offers the registry's servers and then the static ones when it answers", async () => {
    liveList.mockImplementation(async (chain) =>
      chain === ServerChainNameEnum.mainChainName ? [liveServer("https://one.zec.rocks:443")] : [],
    );

    const list = await openList();

    expect(await within(list).findByRole("option", { name: /one\.zec\.rocks/ })).toBeInTheDocument();
    expect(within(list).getByRole("option", { name: /na\.zec\.rocks/ })).toBeInTheDocument();
  });

  it("keeps the static list for a chain the registry says nothing about", async () => {
    const list = await openList();

    expect(await within(list).findByRole("option", { name: /^https:\/\/zec\.rocks:443/ })).toBeInTheDocument();
  });

  it("Tests that each listed server shows its round trip", async () => {
    liveList.mockImplementation(async (chain) =>
      chain === ServerChainNameEnum.mainChainName ? [liveServer("https://one.zec.rocks:443")] : [],
    );
    (native.get_latest_block_server as jest.Mock).mockResolvedValue("3000000");

    const list = await openList();

    expect((await within(list).findAllByText(/\d+ ms/)).length).toBeGreaterThan(0);
  });

  it("Tests that a regtest wallet can only use a custom server", async () => {
    await openForm("Create a new wallet");
    choose(screen.getByLabelText("Network"), "Regtest");
    expect(screen.getByText("Regtest wallets need a custom lightwalletd URI.")).toBeInTheDocument();
    expect(screen.getByLabelText("Custom server URI")).toBeInTheDocument();
  });

  it("Tests that a custom server can be tested before the wallet is created", async () => {
    await openForm("Create a new wallet");
    choose(screen.getByLabelText("Network"), "Regtest");
    fireEvent.change(screen.getByLabelText("Custom server URI"), { target: { value: "http://127.0.0.1:9067" } });
    expect(screen.getByRole("button", { name: "Test server" })).toBeInTheDocument();
  });
});

describe("AddNewWallet automatic server", () => {
  // `init_new` dials the chosen server to build the wallet, so Automatic names
  // our server for the chain being created, never the one last used.
  it("Tests that Automatic names our server for the chain being created", async () => {
    await openForm("Create a new wallet");

    choose(screen.getByLabelText("Network"), "Testnet");
    fireEvent.click(screen.getByRole("button", { name: "Automatic" }));

    expect(await screen.findByText(/testnet\.zec\.global/)).toBeInTheDocument();
  });

  it("Tests that Automatic follows the chain when it changes underneath it", async () => {
    await openForm("Create a new wallet");

    choose(screen.getByLabelText("Network"), "Mainnet");
    fireEvent.click(screen.getByRole("button", { name: "Automatic" }));
    expect(await screen.findByText(/https:\/\/zec\.global/)).toBeInTheDocument();

    choose(screen.getByLabelText("Network"), "Testnet");
    expect(await screen.findByText(/testnet\.zec\.global/)).toBeInTheDocument();
  });
});

describe("AddNewWallet delete", () => {
  const walletOfType = (creationType: CreationTypeEnum) =>
    ({
      id: 1,
      alias: "Savings",
      fileName: "zingo-wallet.dat",
      uri: "https://mainnet.example:443",
      chain_name: ServerChainNameEnum.mainChainName,
      creationType,
    }) as never;

  const openDelete = (creationType: CreationTypeEnum) =>
    render(<AddNewWallet {...baseProps} />, {
      initialRoute: inMode("delete"),
      contextOverrides: { currentWallet: walletOfType(creationType) },
    });

  /** The dialog is the question: its button is the answer. */
  const confirmDelete = async (creationType: CreationTypeEnum) => {
    openDelete(creationType);
    fireEvent.click(screen.getByRole("button", { name: /^delete wallet$/i }));
  };

  it("Tests that the dialog names the wallet and nothing happens until Delete wallet", () => {
    openDelete(CreationTypeEnum.Seed);
    expect(screen.getByRole("heading", { name: "Delete wallet" })).toBeInTheDocument();
    expect(screen.getByText("Savings")).toBeInTheDocument();
    expect(screen.getByText(/backed up its seed phrase/)).toBeInTheDocument();
    expect(baseProps.clearTimers).not.toHaveBeenCalled();
  });

  // The wallet file goes, so the records that describe swaps made from it have
  // nothing left to belong to.
  it("clears the swap bucket when the wallet file is deleted with the wallet", async () => {
    await confirmDelete(CreationTypeEnum.Seed);

    await waitFor(() => expect(SwapStore.clearForWallet).toHaveBeenCalledWith(FINGERPRINT));
    await waitFor(() => expect(native.delete_wallet).toHaveBeenCalled());
  });

  it("Tests that deleting the last wallet goes back to the start screen, not to the Dashboard", async () => {
    (ipcRenderer.invoke as jest.Mock).mockImplementation(async (channel: string) =>
      channel === "wallets:all" ? [] : mockSettings,
    );
    baseProps.closeModal.mockClear();
    await confirmDelete(CreationTypeEnum.Seed);

    await waitFor(() => expect(baseProps.navigateToLoadingScreenChangingWallet).toHaveBeenCalled(), { timeout: 3000 });
    expect(baseProps.closeModal).not.toHaveBeenCalled();
  });

  it("Tests that a wallet whose file cannot be deleted stays in the list, says why and opens again on leaving", async () => {
    (native.delete_wallet as jest.Mock).mockRejectedValue(
      new FfiFailure({ code: "Wallet", message: "deleting file: access denied" }),
    );
    (ipcRenderer.invoke as jest.Mock).mockClear();
    (SwapStore.clearForWallet as jest.Mock).mockClear();
    await confirmDelete(CreationTypeEnum.Seed);

    expect(await screen.findByText(/still in the list: .*access denied/)).toBeInTheDocument();
    expect(ipcRenderer.invoke).not.toHaveBeenCalledWith("wallets:remove", 1);
    expect(SwapStore.clearForWallet).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(baseProps.navigateToLoadingScreenChangingWallet).toHaveBeenCalled();
  });

  it("Tests that the address book tags of the addresses the swaps made go when the swap bucket is cleared", async () => {
    (SwapStore.madeAddresses as jest.Mock).mockResolvedValue(["u1bought"]);
    await confirmDelete(CreationTypeEnum.Seed);

    await waitFor(() => expect(SwapStore.clearForWallet).toHaveBeenCalledWith(FINGERPRINT));
    expect(baseProps.removeAddresses).toHaveBeenCalledWith(["u1bought"]);
  });

  // A wallet opened from an existing .DAT is not destroyed by this flow — the
  // file stays put and can be opened again, so the records stay with the file.
  it("keeps the swap bucket when the wallet was opened from a file left on disk", async () => {
    await confirmDelete(CreationTypeEnum.File);

    await waitFor(() => expect(baseProps.navigateToLoadingScreenChangingWallet).toHaveBeenCalled());
    expect(SwapStore.clearForWallet).not.toHaveBeenCalled();
    expect(baseProps.removeAddresses).not.toHaveBeenCalled();
    expect(native.delete_wallet).not.toHaveBeenCalled();
  });

  // The dashboard's "wallet file not found" error offers Delete Wallet: with no
  // file there are no keys to read, so the delete only takes the list entry.
  it("Tests that the entry leaves the list when the wallet file is missing", async () => {
    (native.wallet_exists as jest.Mock).mockResolvedValue(false);
    openDelete(CreationTypeEnum.Seed);
    // Only the entry can go, and the dialog says so.
    expect(await screen.findByRole("heading", { name: "Remove from list" })).toBeInTheDocument();
    expect(screen.getByText(/Its file is not on this computer/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));

    await waitFor(() => expect(ipcRenderer.invoke).toHaveBeenCalledWith("wallets:remove", 1));
    await waitFor(() => expect(baseProps.navigateToLoadingScreenChangingWallet).toHaveBeenCalled());
    expect(native.stop_sync).not.toHaveBeenCalled();
    expect(readCurrentWalletFingerprint).not.toHaveBeenCalled();
    expect(SwapStore.clearForWallet).not.toHaveBeenCalled();
    expect(native.delete_wallet).not.toHaveBeenCalled();
  });

  // The in-flight warning tells the user what they lose. For a file-backed
  // wallet that is the tracking, not the record.
  it("warns that a file-backed wallet keeps its in-flight swap record", async () => {
    (useSwapService as jest.Mock).mockReturnValue({ hasInflightDeposits: jest.fn().mockResolvedValue(true) });
    openDelete(CreationTypeEnum.File);

    const warning = await screen.findByText(/open the file again/);
    expect(warning).not.toHaveTextContent("seed phrase");
  });

  it("warns that a seed-backed wallet loses its in-flight swap record", async () => {
    (useSwapService as jest.Mock).mockReturnValue({ hasInflightDeposits: jest.fn().mockResolvedValue(true) });
    openDelete(CreationTypeEnum.Seed);

    expect(await screen.findByText(/removes the record that tracks it/)).toBeInTheDocument();
  });
});
