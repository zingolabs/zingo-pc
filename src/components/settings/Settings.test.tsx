import React from "react";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { choose, render } from "../../test-utils";
import { BlockExplorerEnum, InfoClass } from "../appstate";
import { SyncAllContext } from "../../syncAll";
import type { SyncAllRun } from "../../syncAll";
import Settings from "./Settings";
import APP_VERSION from "../../version";
import { parseAppVersion, resetNewRelease } from "../../updates/newRelease";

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
  resetNewRelease();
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

    it("Tests that the wallpaper row names Green valley and opens its picker", () => {
      renderSettings();
      const row = screen.getByRole("button", { name: /Wallpaper/ });
      expect(row).toHaveTextContent("Green valley");
      fireEvent.click(row);
      expect(screen.getByRole("dialog", { name: "Wallpaper" })).toBeInTheDocument();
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
      choose(screen.getByRole("combobox", { name: "Mainnet · Addresses" }), "Custom");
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
      fireEvent.click(tx);
      expect(screen.getByRole("option", { name: "ZecBlock Private" })).toBeInTheDocument();
      fireEvent.click(tx);
      fireEvent.click(addr);
      expect(screen.getByRole("option", { name: "ZecBlock" })).toBeInTheDocument();
      expect(screen.queryByRole("option", { name: "ZecBlock Private" })).not.toBeInTheDocument();
    });

    it("Tests that Cancel drops the draft", () => {
      renderSettings({ tab: "explorers" });
      const tx = screen.getByRole("combobox", { name: "Mainnet · Transactions" });
      choose(tx, "ZecBlock");
      fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
      expect(tx).toHaveTextContent("Zcash Explorer App");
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
      ["Show seed", "Open settings", "Rescan", "Open Migration", "Delete wallet"].forEach((name) =>
        fireEvent.click(screen.getByRole("button", { name })),
      );
      expect(mockRunMenuAction.mock.calls.map((c) => c[0])).toEqual([
        "seed",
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

    it("Tests that a viewing-key wallet gets its viewing key and no migration", () => {
      renderSettings({ tab: "wallet", overrides: { readOnly: true } });
      expect(screen.getByRole("button", { name: "Show viewing key" })).toBeInTheDocument();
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

    const ready = { mixnetView: { statusKey: "mixnet.status.ready", narration: null, sendBlocked: false } };
    const answer = (release: object) =>
      ipcRenderer.invoke.mockImplementation(async (channel: string) =>
        channel === "updates:latest"
          ? { release, fresh: false, checkedAt: Date.now() }
          : channel === "loadSettings"
            ? {}
            : undefined,
      );

    it("Tests that opening About asks at once, and a newer release is named with a link to its page", async () => {
      const url = "https://github.com/zingolabs/zingo-pc/releases/tag/zingo-pc-99.0.0-1";
      answer({ version: "99.0.0", build: 1, url });
      renderSettings({ tab: "about", overrides: ready });
      expect(await screen.findByText("Zingo 99.0.0 (1) is available")).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "View release" }));
      expect(shell.openExternal).toHaveBeenCalledWith(url);
    });

    it("Tests that the latest version is said with when it was checked", async () => {
      const [a, b, c, build] = parseAppVersion(APP_VERSION) as number[];
      answer({ version: `${a}.${b}.${c}`, build, url: "u" });
      renderSettings({ tab: "about", overrides: ready });
      expect(await screen.findByText(/^You have the latest version\. Checked Today · /)).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Open GitHub" })).toBeInTheDocument();
    });

    it("Tests that nothing is asked before Nym is ready", async () => {
      answer({ version: "99.0.0", build: 1, url: "u" });
      renderSettings({ tab: "about" });
      await waitFor(() => expect(ipcRenderer.invoke).toHaveBeenCalledWith("loadSettings"));
      expect(ipcRenderer.invoke).not.toHaveBeenCalledWith("updates:latest");
      expect(screen.getByText("Opens the latest releases page on GitHub.")).toBeInTheDocument();
    });

    it("Tests that the Mac App Store build has no update link", () => {
      mockSandboxed = true;
      renderSettings({ tab: "about" });
      expect(screen.queryByRole("button", { name: "Open GitHub" })).not.toBeInTheDocument();
      expect(screen.getByRole("button", { name: "GitHub Issues" })).toBeInTheDocument();
    });
  });
});
