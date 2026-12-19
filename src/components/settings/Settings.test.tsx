import React from "react";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { render } from "../../test-utils";
import { BlockExplorerEnum, InfoClass } from "../appstate";
import { SyncAllContext } from "../../syncAll";
import type { SyncAllRun } from "../../syncAll";
import Settings from "./Settings";

let mockSandboxed = false;
let mockFlatpak = false;
jest.mock("../../electronBridge", () => {
  const actual = jest.requireActual("../../__mocks__/electronBridge");
  return {
    ...actual,
    get isSandboxed() {
      return mockSandboxed;
    },
    get isFlatpak() {
      return mockFlatpak;
    },
  };
});

const mockRunMenuAction = jest.fn();
jest.mock("../sideBar/menuBridge", () => ({
  runMenuAction: (action: string) => mockRunMenuAction(action),
}));

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { ipcRenderer, shell } = require("../../electronBridge");

const explorers = {
  blockExplorerMainnetTransaction: BlockExplorerEnum.Zcashexplorer,
  blockExplorerMainnetTransactionCustom: "",
  blockExplorerMainnetAddress: BlockExplorerEnum.Zcashexplorer,
  blockExplorerMainnetAddressCustom: "",
  blockExplorerTestnetTransaction: BlockExplorerEnum.Zcashexplorer,
  blockExplorerTestnetTransactionCustom: "",
  blockExplorerTestnetAddress: BlockExplorerEnum.Zcashexplorer,
  blockExplorerTestnetAddressCustom: "",
};

const renderSettings = (
  options: { overrides?: any; tab?: string; pickFolder?: boolean; run?: Partial<SyncAllRun> } = {},
) => {
  const run = { phase: "idle", autoEnabled: false, setAutoEnabled: jest.fn(), nextAutoRunAt: null, ...options.run };
  render(
    <SyncAllContext.Provider value={run as SyncAllRun}>
      <Settings />
    </SyncAllContext.Provider>,
    {
      contextOverrides: { ...explorers, setBlockExplorer: jest.fn(), ...options.overrides },
      initialRoute: {
        pathname: "/settings",
        state: options.tab ? { tab: options.tab, pickFolder: options.pickFolder } : null,
      },
    },
  );
  return { run };
};

const openTab = (name: RegExp) => fireEvent.click(screen.getByRole("tab", { name }));

beforeEach(() => {
  mockSandboxed = false;
  mockFlatpak = false;
  mockRunMenuAction.mockReset();
  ipcRenderer.invoke.mockReset();
  ipcRenderer.invoke.mockResolvedValue(undefined);
  shell.openExternal.mockReset();
});

describe("Settings", () => {
  it("Tests that the tabs switch the panel and General is first", () => {
    renderSettings();
    expect(screen.getByRole("tab", { name: /General/ })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("heading", { name: "General" })).toBeInTheDocument();
    openTab(/About/);
    expect(screen.getByRole("heading", { name: "About Zingo PC & Help" })).toBeInTheDocument();
  });

  it("Tests that the tab the menu asks for opens first", () => {
    renderSettings({ tab: "explorers" });
    expect(screen.getByRole("tab", { name: /Block Explorers/ })).toHaveAttribute("aria-selected", "true");
  });

  it("Tests that Import Data is offered only on the sandboxed builds", () => {
    renderSettings({ tab: "import" });
    expect(screen.queryByRole("tab", { name: /Import Data/ })).not.toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /General/ })).toHaveAttribute("aria-selected", "true");
  });

  describe("General", () => {
    it("Tests that the currency picker searches and saves the choice", () => {
      const setFiatCurrency = jest.fn();
      renderSettings({ overrides: { setFiatCurrency } });
      fireEvent.click(screen.getByRole("button", { name: /Currency/ }));
      const dialog = screen.getByRole("dialog");
      fireEvent.change(within(dialog).getByRole("searchbox", { name: "Search currency or code" }), {
        target: { value: "euro" },
      });
      expect(within(dialog).queryByRole("button", { name: /^USD/ })).not.toBeInTheDocument();
      fireEvent.click(within(dialog).getByRole("button", { name: /^EUR/ }));
      expect(setFiatCurrency).toHaveBeenCalledWith("EUR");
    });

    it("Tests that the language picker lists every language by its own name", () => {
      renderSettings();
      fireEvent.click(screen.getByRole("button", { name: /Language/ }));
      const dialog = screen.getByRole("dialog");
      expect(within(dialog).getByRole("button", { name: /English/ })).toHaveAttribute("aria-pressed", "true");
      expect(within(dialog).getByRole("button", { name: /Español/ })).toBeInTheDocument();
    });

    it("Tests that Manage Nym opens the mixnet screen", () => {
      renderSettings();
      fireEvent.click(screen.getByRole("button", { name: "Manage Nym" }));
      expect(mockRunMenuAction).toHaveBeenCalledWith("mixnet-settings");
    });

    it("Tests that the wallets folder shows on the Mac App Store build only", async () => {
      mockSandboxed = true;
      ipcRenderer.invoke.mockImplementation(async (channel: string) =>
        channel === "wallet-dir:path" ? "/Users/me/Wallets" : undefined,
      );
      renderSettings();
      expect(await screen.findByText("/Users/me/Wallets")).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Change folder…" }));
      expect(ipcRenderer.invoke).toHaveBeenCalledWith("wallet-dir:change");
    });
  });

  describe("Block Explorers", () => {
    it("Tests that Save is off until something changes and a custom explorer has its URL", () => {
      const setBlockExplorer = jest.fn();
      renderSettings({ tab: "explorers", overrides: { setBlockExplorer } });
      const save = screen.getByRole("button", { name: "Save" });
      expect(save).toBeDisabled();
      fireEvent.change(screen.getByRole("combobox", { name: "Mainnet · Addresses" }), {
        target: { value: BlockExplorerEnum.Custom },
      });
      expect(save).toBeDisabled();
      fireEvent.change(screen.getByRole("textbox", { name: "Mainnet · Addresses custom URL" }), {
        target: { value: "https://ex.example/address" },
      });
      fireEvent.click(save);
      expect(setBlockExplorer).toHaveBeenCalledWith(
        expect.objectContaining({
          blockExplorerMainnetAddress: BlockExplorerEnum.Custom,
          blockExplorerMainnetAddressCustom: "https://ex.example/address/",
          blockExplorerMainnetTransactionCustom: "",
        }),
      );
    });

    it("Tests that only Mainnet transactions offer ZecBlock Private", () => {
      renderSettings({ tab: "explorers" });
      const tx = screen.getByRole("combobox", { name: "Mainnet · Transactions" });
      const addr = screen.getByRole("combobox", { name: "Mainnet · Addresses" });
      expect(within(tx).getByRole("option", { name: "ZecBlock Private" })).toBeInTheDocument();
      expect(within(addr).queryByRole("option", { name: "ZecBlock Private" })).not.toBeInTheDocument();
    });

    it("Tests that Cancel drops the draft", () => {
      renderSettings({ tab: "explorers" });
      const tx = screen.getByRole("combobox", { name: "Mainnet · Transactions" });
      fireEvent.change(tx, { target: { value: BlockExplorerEnum.ZecBlock } });
      fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
      expect(tx).toHaveDisplayValue("Zcash Explorer App");
    });
  });

  describe("App Security", () => {
    const answer = (settings: object, availability: string, saved?: boolean) =>
      ipcRenderer.invoke.mockImplementation(async (channel: string) => {
        if (channel === "loadSettings") return settings;
        if (channel === "auth:check") return availability;
        if (channel === "saveSettings") return { saved };
        return undefined;
      });

    it("Tests that the switch saves the setting", async () => {
      answer({ requireDeviceAuth: false }, "available", true);
      renderSettings({ tab: "security" });
      const toggle = screen.getByRole("switch", { name: "Require device authentication" });
      await waitFor(() => expect(toggle).toBeEnabled());
      fireEvent.click(toggle);
      expect(ipcRenderer.invoke).toHaveBeenCalledWith("saveSettings", { key: "requireDeviceAuth", value: true });
      await waitFor(() => expect(toggle).toBeEnabled());
      expect(toggle).toHaveAttribute("aria-checked", "true");
    });

    it("Tests that a declined turn-off leaves it on", async () => {
      answer({ requireDeviceAuth: true }, "available", false);
      renderSettings({ tab: "security" });
      const toggle = screen.getByRole("switch", { name: "Require device authentication" });
      await waitFor(() => expect(toggle).toHaveAttribute("aria-checked", "true"));
      fireEvent.click(toggle);
      await waitFor(() => expect(toggle).toBeEnabled());
      expect(toggle).toHaveAttribute("aria-checked", "true");
    });

    it("Tests that the switch shows the stored value and can be turned off when the system has no authentication", async () => {
      answer({ requireDeviceAuth: true }, "not_configured", true);
      renderSettings({ tab: "security" });
      expect(await screen.findByText(/Windows Hello is not configured/)).toBeInTheDocument();
      expect(screen.getByText(/asks you to confirm in a dialog/)).toBeInTheDocument();
      const toggle = screen.getByRole("switch", { name: "Require device authentication" });
      await waitFor(() => expect(toggle).toBeEnabled());
      expect(toggle).toHaveAttribute("aria-checked", "true");
      fireEvent.click(toggle);
      expect(ipcRenderer.invoke).toHaveBeenCalledWith("saveSettings", { key: "requireDeviceAuth", value: false });
      await waitFor(() => expect(toggle).toHaveAttribute("aria-checked", "false"));
    });

    it("Tests that names are off until turned on, and that the text says who sees the lookups", async () => {
      answer({ requireDeviceAuth: true }, "available", true);
      renderSettings({ tab: "security" });
      const toggle = screen.getByRole("switch", { name: "Show names from Zcash.me and ZNS" });
      await waitFor(() => expect(ipcRenderer.invoke).toHaveBeenCalledWith("loadSettings"));
      expect(toggle).toHaveAttribute("aria-checked", "false");
      expect(screen.getByText(/Zcash\.me and the ZNS indexer.*see/)).toBeInTheDocument();
      fireEvent.click(toggle);
      expect(ipcRenderer.invoke).toHaveBeenCalledWith("saveSettings", { key: "name_profiles_enabled", value: true });
      expect(toggle).toHaveAttribute("aria-checked", "true");
    });
  });

  describe("Background Sync", () => {
    it("Tests that the switch sets automatic sync and Sync all now starts a run", () => {
      const { run } = renderSettings({ tab: "sync" });
      fireEvent.click(screen.getByRole("switch", { name: "Sync all wallets automatically" }));
      expect(run.setAutoEnabled).toHaveBeenCalledWith(true);
      fireEvent.click(screen.getByRole("button", { name: "Sync all now" }));
      expect(mockRunMenuAction).toHaveBeenCalledWith("syncallwallets");
      expect(screen.queryByRole("button", { name: "Status" })).not.toBeInTheDocument();
    });

    it("Tests that a run counts down to the next one and offers its status", () => {
      renderSettings({ tab: "sync", run: { autoEnabled: true, phase: "done", nextAutoRunAt: Date.now() + 65_000 } });
      expect(screen.getByTestId("sync-all-next-run")).toHaveTextContent(/Next sync in 1:0\d/);
      expect(screen.getByRole("button", { name: "Status" })).toBeInTheDocument();
    });
  });

  describe("Import Data", () => {
    const scanned = { ok: true, sourceDir: "/old/Zingo PC", present: ["wallets.json", "swap-storage"] };

    it("Tests that the folder the menu asks for is scanned and applied", async () => {
      mockFlatpak = true;
      ipcRenderer.invoke.mockImplementation(async (channel: string) =>
        channel === "import:scan" ? scanned : undefined,
      );
      renderSettings({ tab: "import", pickFolder: true });
      expect(await screen.findByText("/old/Zingo PC")).toBeInTheDocument();
      expect(screen.getByText("wallets.json")).toBeInTheDocument();
      expect(screen.getByText("Swap history")).toBeInTheDocument();
      expect(screen.queryByText("AddressBook.json")).not.toBeInTheDocument();
      fireEvent.click(
        within(screen.getByRole("group", { name: "swap-storage" })).getByRole("button", { name: "Skip" }),
      );
      fireEvent.click(screen.getByRole("button", { name: "Apply & Restart" }));
      await waitFor(() => expect(screen.getByRole("button", { name: "Apply & Restart" })).toBeEnabled());
      expect(ipcRenderer.invoke).toHaveBeenCalledWith("import:apply", {
        sourceDir: "/old/Zingo PC",
        choices: { settings: "skip", wallets: "merge", addressBook: "skip", swaps: "skip" },
      });
    });

    it("Tests that nothing is scanned while every wallet is syncing", () => {
      mockSandboxed = true;
      renderSettings({ tab: "import", pickFolder: true, run: { phase: "running" } });
      expect(ipcRenderer.invoke).not.toHaveBeenCalledWith("import:scan");
      expect(screen.getByRole("button", { name: "Choose folder…" })).toBeDisabled();
    });
  });

  describe("Wallet", () => {
    it("Tests that each action on the open wallet opens what the Wallet menu opens", () => {
      renderSettings({ tab: "wallet", overrides: { info: { ...new InfoClass(), orchardMigratable: 1 } } });
      ["Show seed", "Back up seed", "Open settings", "Rescan", "Open Migration", "Delete wallet"].forEach((name) =>
        fireEvent.click(screen.getByRole("button", { name })),
      );
      expect(mockRunMenuAction.mock.calls.map((c) => c[0])).toEqual([
        "seed",
        "backupseed",
        "settingswallet",
        "rescan",
        "migration",
        "deletewallet",
      ]);
    });

    it("Tests that migration is not offered with no legacy Orchard to move", () => {
      renderSettings({ tab: "wallet", overrides: { info: { ...new InfoClass(), orchardMigratable: 0 } } });
      expect(screen.queryByRole("button", { name: "Open Migration" })).not.toBeInTheDocument();
    });

    it("Tests that a viewing-key wallet gets its viewing key and no backup or migration", () => {
      renderSettings({ tab: "wallet", overrides: { readOnly: true } });
      expect(screen.getByRole("button", { name: "Show viewing key" })).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Back up seed" })).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Open Migration" })).not.toBeInTheDocument();
    });
  });

  describe("Tools", () => {
    it("Tests that each tool opens what the menu opens", () => {
      renderSettings({ tab: "tools" });
      fireEvent.click(screen.getByRole("button", { name: "Open Pay URI" }));
      fireEvent.click(screen.getByRole("button", { name: "Open Insight" }));
      expect(mockRunMenuAction.mock.calls.map((c) => c[0])).toEqual(["payuri", "insight"]);
      // The Nym panel, Doctor included, is under General.
      expect(screen.queryByRole("button", { name: "Run Nym Doctor" })).not.toBeInTheDocument();
    });

    it("Tests that a viewing-key wallet gets no Pay URI", () => {
      renderSettings({ tab: "tools", overrides: { readOnly: true } });
      expect(screen.queryByRole("button", { name: "Open Pay URI" })).not.toBeInTheDocument();
    });
  });

  describe("About", () => {
    it("Tests that updates point at GitHub except on the Mac App Store", () => {
      renderSettings({ tab: "about" });
      fireEvent.click(screen.getByRole("button", { name: "Open GitHub" }));
      expect(shell.openExternal).toHaveBeenCalledWith("https://github.com/zingolabs/zingo-pc/releases");
    });

    it("Tests that the Mac App Store build has no update link", () => {
      mockSandboxed = true;
      renderSettings({ tab: "about" });
      expect(screen.queryByRole("button", { name: "Open GitHub" })).not.toBeInTheDocument();
      expect(screen.getByRole("button", { name: "GitHub Issues" })).toBeInTheDocument();
    });
  });
});
