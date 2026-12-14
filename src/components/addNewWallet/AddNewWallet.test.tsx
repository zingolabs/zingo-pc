import React from "react";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { render } from "../../test-utils";
import AddNewWallet from "./AddNewWallet";
import { ipcRenderer, native } from "../../electronBridge";
import fetchServerList from "../../utils/fetchServerList";
import { CreationTypeEnum, ServerChainNameEnum, ServerClass } from "../appstate";
import { SwapStore, readCurrentWalletFingerprint } from "../../swap";
import { useSwapService } from "../../context/ContextSwapService";

jest.mock("../../electronBridge");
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
  (native.delete_wallet as jest.Mock).mockResolvedValue("ok");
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

describe("AddNewWallet modes", () => {
  it("Tests that Add wallet opens on Create new with Cancel before Create wallet", () => {
    render(<AddNewWallet {...baseProps} />, { initialRoute: NEW });
    expect(screen.getByRole("heading", { name: "Add wallet" })).toBeInTheDocument();
    const buttons = screen.getAllByRole("button");
    const cancelIdx = buttons.findIndex((b) => /^cancel$/i.test(b.textContent ?? ""));
    const actionIdx = buttons.findIndex((b) => /^create wallet$/i.test(b.textContent ?? ""));
    expect(cancelIdx).toBeGreaterThanOrEqual(0);
    expect(cancelIdx).toBeLessThan(actionIdx);
  });

  it("Tests that each way in has its own fields and action", () => {
    render(<AddNewWallet {...baseProps} />, { initialRoute: NEW });
    fireEvent.click(screen.getByRole("button", { name: "From seed" }));
    expect(screen.getByLabelText("24-word seed phrase")).toBeInTheDocument();
    expect(screen.getByLabelText("Birthday block *")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Restore wallet" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Viewing key" }));
    expect(screen.getByLabelText("Unified Full Viewing Key (view-only)")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Import view-only" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "DAT file" }));
    expect(screen.getByLabelText("Existing DAT filename")).toBeInTheDocument();
    expect(screen.queryByLabelText("Birthday block *")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add DAT wallet" })).toBeInTheDocument();
  });

  it("Tests that the start screen's Restore opens on the seed tab", () => {
    render(<AddNewWallet {...baseProps} />, {
      initialRoute: { pathname: NEW, state: { mode: "addnew", type: "seed" } } as never,
    });
    expect(screen.getByLabelText("24-word seed phrase")).toBeInTheDocument();
  });

  it("Tests that a refusal says why in the dialog", async () => {
    render(<AddNewWallet {...baseProps} />, { initialRoute: NEW });
    await screen.findByRole("button", { name: "List" });
    fireEvent.click(screen.getByRole("button", { name: "From seed" }));
    fireEvent.click(screen.getByRole("button", { name: "List" }));
    fireEvent.click(screen.getByRole("button", { name: "Restore wallet" }));
    expect(await screen.findByText("Enter your seed phrase.")).toBeInTheDocument();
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

describe("AddNewWallet server picker", () => {
  // The server block only appears once the settings read has resolved a chain.
  const openList = async () => {
    render(<AddNewWallet {...baseProps} />, { initialRoute: NEW });
    fireEvent.click(await screen.findByRole("button", { name: "List" }));
    return screen.findByRole("listbox");
  };

  it("offers the registry's servers when it answers", async () => {
    liveList.mockImplementation(async (chain) =>
      chain === ServerChainNameEnum.mainChainName ? [liveServer("https://one.zec.rocks:443")] : [],
    );

    const list = await openList();

    expect(await within(list).findByRole("option", { name: /one\.zec\.rocks/ })).toBeInTheDocument();
    // the static mainnet entries gave way to the live ones
    expect(within(list).queryByRole("option", { name: /na\.zec\.rocks/ })).toBeNull();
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
    render(<AddNewWallet {...baseProps} />, { initialRoute: NEW });
    fireEvent.click(await screen.findByRole("button", { name: "Regtest" }));
    expect(screen.getByText("Regtest wallets need a custom lightwalletd URI.")).toBeInTheDocument();
    expect(screen.getByLabelText("Custom server URI")).toBeInTheDocument();
  });

  it("Tests that a custom server can be tested before the wallet is created", async () => {
    render(<AddNewWallet {...baseProps} />, { initialRoute: NEW });
    fireEvent.click(await screen.findByRole("button", { name: "Regtest" }));
    fireEvent.change(screen.getByLabelText("Custom server URI"), { target: { value: "http://127.0.0.1:9067" } });
    expect(screen.getByRole("button", { name: "Test server" })).toBeInTheDocument();
  });
});

describe("AddNewWallet automatic server", () => {
  // The case that needed care. `init_new` dials the chosen server to build the
  // wallet, so Automatic has to resolve one for the chain being created —
  // never the app's saved URI, which belongs to whatever chain it was last on.
  it("resolves a server for the chain being created, not the one last used", async () => {
    liveList.mockResolvedValue([liveServer("https://testnet.example:443", ServerChainNameEnum.testChainName)]);
    render(<AddNewWallet {...baseProps} />, { initialRoute: NEW });

    fireEvent.click(await screen.findByRole("button", { name: "Testnet" }));
    fireEvent.click(screen.getByRole("button", { name: "Auto" }));

    await waitFor(() => expect(liveList).toHaveBeenCalledWith(ServerChainNameEnum.testChainName));
  });

  // Changing the chain afterwards has to re-resolve. Automatic says how to
  // pick, not which server, so it survives the change — and the server it
  // resolved for the previous chain must not.
  it("re-resolves when the chain changes underneath it", async () => {
    liveList.mockResolvedValue([liveServer("https://mainnet.example:443")]);
    render(<AddNewWallet {...baseProps} />, { initialRoute: NEW });

    fireEvent.click(await screen.findByRole("button", { name: "Mainnet" }));
    fireEvent.click(screen.getByRole("button", { name: "Auto" }));
    await waitFor(() => expect(liveList).toHaveBeenCalledWith(ServerChainNameEnum.mainChainName));

    liveList.mockClear();
    fireEvent.click(screen.getByRole("button", { name: "Testnet" }));

    await waitFor(() => expect(liveList).toHaveBeenCalledWith(ServerChainNameEnum.testChainName));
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

    await waitFor(() => expect(baseProps.setCurrentWallet).toHaveBeenCalledWith(null));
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
    await waitFor(() => expect(baseProps.setCurrentWallet).toHaveBeenCalledWith(null));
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
