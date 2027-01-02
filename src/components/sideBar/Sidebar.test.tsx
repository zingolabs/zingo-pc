import React from "react";
import { act, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { render } from "../../test-utils";
import { InfoClass, ServerChainNameEnum } from "../appstate";
import routes from "../../constants/routes.json";
import type { SyncAllRun } from "../../syncAll";

// Stable shared mock surfaces — avoids the auto-mock's per-test reset losing them.
// The bridge returns a disposer, so the mock must too — a component that
// forgot to unsubscribe would otherwise pass here and leak in the app.
const mockOn = jest.fn((_channel: string, _listener: (...args: any[]) => void) => jest.fn());
const mockInvoke = jest.fn();
jest.mock("../../electronBridge", () => ({
  native: {},
  ipcRenderer: { on: mockOn, invoke: mockInvoke, send: jest.fn() },
  clipboard: { writeText: jest.fn() },
  shell: { openExternal: jest.fn() },
  fs: { promises: { readFile: jest.fn(), writeFile: jest.fn() }, existsSync: jest.fn() },
  isSandboxed: false,
}));

// Override parseZcashURITargets without referencing out-of-scope vars (using the `mock*` prefix exemption).
let mockParseZcashURIImpl: (uri: string, chain?: string) => Promise<any> = async (uri: string) => uri;
jest.mock("../../utils/uris", () => ({
  parseZcashURITargets: (uri: string, chain?: string) => mockParseZcashURIImpl(uri, chain),
  ZcashURITarget: class {},
}));

const mockNavigate = jest.fn();
const mockLocation = { pathname: "/dashboard" };
jest.mock("react-router-dom", () => {
  const actual = jest.requireActual("react-router-dom");
  return {
    ...actual,
    useNavigate: () => mockNavigate,
    useLocation: () => mockLocation,
  };
});

// Stub modal children to keep tests focused on Sidebar itself.
jest.mock("./components/PayURIModal", () => ({
  __esModule: true,
  default: jest.fn(() => null),
}));

// eslint-disable-next-line @typescript-eslint/no-require-imports
const Sidebar = require("./Sidebar").default;
// Required here like the Sidebar, and for its reason: it reaches the bridge mocked above.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { SyncAllContext } = require("../../syncAll");
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { runMenuAction, runAfterSwitch, takeAfterSwitch } = require("./menuBridge");
// eslint-disable-next-line @typescript-eslint/no-require-imports
const PayURIModalMock = require("./components/PayURIModal").default as jest.Mock;

const lastPayURIModalProps = (): any => {
  const calls = PayURIModalMock.mock.calls;
  return calls.length ? calls[calls.length - 1][0] : undefined;
};

// Fetch listeners from mockOn.mock.calls (last registration per channel wins).
const getListener = (channel: string): ((...args: any[]) => any) | undefined => {
  for (let i = mockOn.mock.calls.length - 1; i >= 0; i--) {
    if (mockOn.mock.calls[i][0] === channel) return mockOn.mock.calls[i][1];
  }
  return undefined;
};
const installIpcCapture = () => {
  mockInvoke.mockResolvedValue(null);
  // `resetMocks` wipes implementations before every test, and `on` has to
  // keep returning a disposer or the component cannot unsubscribe on unmount.
  mockOn.mockImplementation(() => jest.fn());
};

const makeWallet = (chain = ServerChainNameEnum.mainChainName) =>
  ({ id: 1, fileName: "z.dat", alias: "w", chain_name: chain }) as any;

const renderSidebar = (overrides: any = {}) => {
  return render(
    <Sidebar doRescan={jest.fn()} navigateToLoadingScreenChangingWallet={jest.fn()} setBlockExplorer={jest.fn()} />,
    { contextOverrides: { currentWallet: makeWallet(), info: new InfoClass(), ...overrides } },
  );
};

beforeEach(() => {
  cleanup();
  mockNavigate.mockReset();
  PayURIModalMock.mockImplementation(() => null);
  installIpcCapture();
  mockParseZcashURIImpl = async (uri: string) => uri;
});

describe("Sidebar", () => {
  describe("menu visibility", () => {
    it("hides Send when readOnly is true", () => {
      renderSidebar({ readOnly: true });
      expect(screen.queryByText("Send")).not.toBeInTheDocument();
    });

    it("Tests that Send and Swap are hidden when the wallet is Offline", () => {
      renderSidebar({ currentWallet: { ...makeWallet(), uri: "", selection: "offline" } });
      expect(screen.queryByText("Send")).not.toBeInTheDocument();
      expect(screen.queryByText("Swap")).not.toBeInTheDocument();
      expect(screen.getByText("Receive")).toBeInTheDocument();
    });

    it("hides Receive/History/Messages/Insight when no current wallet", () => {
      renderSidebar({ currentWallet: null });
      expect(screen.queryByText("Receive")).not.toBeInTheDocument();
      expect(screen.queryByText("History")).not.toBeInTheDocument();
      expect(screen.queryByText("Messages")).not.toBeInTheDocument();
      expect(screen.queryByText("Financial Insight")).not.toBeInTheDocument();
    });

    it("hides wallet-dependent items when currentWalletOpenError is set", () => {
      renderSidebar({ currentWalletOpenError: "boom" });
      expect(screen.queryByText("Send")).not.toBeInTheDocument();
      expect(screen.queryByText("Receive")).not.toBeInTheDocument();
    });
  });

  describe("rail", () => {
    it("collapses to icons from its header button and keeps the names for assistive tech", () => {
      renderSidebar();
      expect(screen.getByText("Dashboard")).toBeInTheDocument();
      act(() => {
        screen.getByRole("button", { name: /Collapse sidebar/ }).click();
      });
      expect(screen.queryByText("Dashboard")).not.toBeInTheDocument();
      expect(screen.getByRole("link", { name: "Dashboard" })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: /Expand sidebar/ })).toBeInTheDocument();
    });

    it("toggles with Ctrl+Shift+B but leaves Ctrl+B alone", () => {
      renderSidebar();
      act(() => {
        window.dispatchEvent(new KeyboardEvent("keydown", { key: "b", ctrlKey: true }));
      });
      expect(screen.getByText("Dashboard")).toBeInTheDocument();
      act(() => {
        window.dispatchEvent(new KeyboardEvent("keydown", { key: "B", ctrlKey: true, shiftKey: true }));
      });
      expect(screen.queryByText("Dashboard")).not.toBeInTheDocument();
    });
  });

  describe("Nym tile", () => {
    const view = (statusKey: string, narration: string | null = null) => ({
      mixnetView: { statusKey, narration, sendBlocked: true, recovery: "none" },
    });

    it.each([
      ["mixnet.status.ready", "ready", "Ready"],
      ["mixnet.status.bootstrapping", "connecting", "Connecting"],
      ["mixnet.status.retrying", "retrying", "Retrying"],
      ["mixnet.status.died", "lost", "No network"],
      ["mixnet.status.unknown", "lost", "No network"],
    ])("Tests that %s shows as %s", (statusKey, phase, word) => {
      renderSidebar(view(statusKey));
      expect(screen.getByTestId("mixnet-icon")).toHaveAttribute("data-phase", phase);
      expect(screen.getByText(word)).toBeInTheDocument();
    });

    it("Tests that the tooltip has the step it is on while it connects", () => {
      renderSidebar(view("mixnet.status.bootstrapping", "opening the tunnel"));
      expect(screen.getByRole("button", { name: "Nym mixnet settings" }).title).toContain("opening the tunnel");
    });
  });

  describe("lock", () => {
    const renderLock = (lockApp?: () => void) =>
      render(<Sidebar doRescan={jest.fn()} navigateToLoadingScreenChangingWallet={jest.fn()} lockApp={lockApp} />, {
        contextOverrides: { currentWallet: makeWallet() },
      });
    const press = () =>
      act(() => {
        window.dispatchEvent(new KeyboardEvent("keydown", { key: "L", ctrlKey: true, shiftKey: true }));
      });

    it("Tests that its button and the shortcut in its tooltip lock the app", () => {
      const lockApp = jest.fn();
      renderLock(lockApp);
      fireEvent.click(screen.getByRole("button", { name: "Lock the app (Ctrl+Shift+L)" }));
      press();
      expect(lockApp).toHaveBeenCalledTimes(2);
    });

    it("Tests that there is no button without system authentication", () => {
      renderLock();
      press();
      expect(screen.queryByRole("button", { name: /Lock the app/ })).not.toBeInTheDocument();
    });
  });

  describe("IPC menu handlers", () => {
    it("'about' opens the about modal", () => {
      const openErrorModal = jest.fn();
      renderSidebar({ openErrorModal });
      act(() => getListener("about")?.({}));
      expect(openErrorModal).toHaveBeenCalledWith("Zingo PC", expect.anything());
    });

    it("'payuri' with empty uri opens the PayURI modal", () => {
      renderSidebar();
      act(() => getListener("payuri")?.({}, ""));
      // PayURIModal is re-rendered after openPayURIModal sets state; latest props show isOpen=true.
      expect(lastPayURIModalProps()?.isOpen).toBe(true);
    });

    it("'payuri' with no wallet shows error", () => {
      const openErrorModal = jest.fn();
      renderSidebar({ openErrorModal, currentWallet: null, wallets: [] });
      act(() => getListener("payuri")?.({}, "zcash:abc"));
      expect(openErrorModal).toHaveBeenCalledWith("Pay URI", expect.stringContaining("No wallet configured"));
    });

    it("'payuri' on a watch-only wallet shows error", () => {
      const openErrorModal = jest.fn();
      renderSidebar({ openErrorModal, readOnly: true });
      act(() => getListener("payuri")?.({}, "zcash:abc"));
      expect(openErrorModal).toHaveBeenCalledWith("Pay URI", expect.stringContaining("watch-only"));
    });

    it("'payuri' with valid wallet calls payURI which navigates to /send", async () => {
      const setSendTo = jest.fn();
      renderSidebar({ setSendTo });
      mockParseZcashURIImpl = async () => "u1resolved";
      await act(async () => {
        getListener("payuri")?.({}, "zcash:u1resolved");
        await Promise.resolve();
      });
      expect(setSendTo).toHaveBeenCalledWith({ address: "u1resolved" });
      expect(mockNavigate).toHaveBeenCalledWith(routes.SEND);
    });

    it("Tests that 'payuri' keeps the request for Send and says so when the wallet is Offline", async () => {
      const setSendTo = jest.fn();
      const openErrorModal = jest.fn();
      renderSidebar({ setSendTo, openErrorModal, currentWallet: { ...makeWallet(), uri: "", selection: "offline" } });
      mockParseZcashURIImpl = async () => "u1resolved";
      await act(async () => {
        getListener("payuri")?.({}, "zcash:u1resolved");
        await Promise.resolve();
      });
      expect(setSendTo).toHaveBeenCalledWith({ address: "u1resolved" });
      expect(mockNavigate).not.toHaveBeenCalledWith(routes.SEND);
      await waitFor(() =>
        expect(openErrorModal).toHaveBeenCalledWith("URI Error", expect.stringContaining("Zingo is offline")),
      );
    });

    it("'payuri' surfaces parse errors", async () => {
      const openErrorModal = jest.fn();
      renderSidebar({ openErrorModal });
      mockParseZcashURIImpl = async () => "Error: malformed";
      await act(async () => {
        getListener("payuri")?.({}, "zcash:weird");
        await Promise.resolve();
      });
      expect(openErrorModal).toHaveBeenCalledWith("URI Error", expect.anything());
    });

    it("'payuri' calls setSendTo when parser returns an object", async () => {
      const setSendTo = jest.fn();
      renderSidebar({ setSendTo });
      mockParseZcashURIImpl = async () => [{ address: "u1foo", amount: 2 }];
      await act(async () => {
        getListener("payuri")?.({}, "zcash:u1foo?amount=2");
        await Promise.resolve();
      });
      expect(setSendTo).toHaveBeenCalledWith([{ address: "u1foo", amount: 2 }]);
    });

    // A ZIP 321 request can name several recipients, and all of them reach
    // the Send screen as one batch rather than only the first.
    it("'payuri' hands every recipient of a multi-recipient request to setSendTo", async () => {
      const setSendTo = jest.fn();
      renderSidebar({ setSendTo });
      mockParseZcashURIImpl = async () => [
        { address: "u1one", amount: 1 },
        { address: "u1two", amount: 2 },
      ];
      await act(async () => {
        getListener("payuri")?.({}, "zcash:?address=u1one&amount=1&address.1=u1two&amount.1=2");
        await Promise.resolve();
      });
      expect(setSendTo).toHaveBeenCalledWith([
        { address: "u1one", amount: 1 },
        { address: "u1two", amount: 2 },
      ]);
    });

    it("'blockexplorer' opens Settings on the explorers", () => {
      renderSidebar();
      act(() => getListener("blockexplorer")?.({}));
      expect(mockNavigate).toHaveBeenCalledWith(routes.SETTINGS, { state: { tab: "explorers" } });
    });

    it("'fiatcurrency' opens Settings on General, where the currency is", () => {
      renderSidebar();
      act(() => getListener("fiatcurrency")?.({}));
      expect(mockNavigate).toHaveBeenCalledWith(routes.SETTINGS, { state: { tab: "general" } });
    });

    it("an action started from a screen runs as the menu's does", () => {
      renderSidebar();
      act(() => runMenuAction("payuri"));
      expect(lastPayURIModalProps()?.isOpen).toBe(true);
    });

    it("'seed' shows error when no current wallet", async () => {
      const openErrorModal = jest.fn();
      renderSidebar({ openErrorModal, currentWallet: null });
      await act(async () => {
        await getListener("seed")?.({});
      });
      expect(openErrorModal).toHaveBeenCalledWith("Wallet Seed Phrase/Viewing Key", expect.any(String));
    });

    const answerReveal = (answer: unknown) =>
      mockInvoke.mockImplementation(async (channel: string) => (channel === "secrets:reveal" ? answer : null));

    /** Asks for the seed from the menu. */
    const openSeedModal = async (overrides: any = {}) => {
      const view = renderSidebar(overrides);
      await act(async () => {
        await getListener("seed")?.({});
      });
      return view;
    };

    /** Presses Show and waits for the answer to land. */
    const showSeed = async (name = "Show") => {
      fireEvent.click(screen.getByRole("button", { name }));
      await waitFor(() => expect(screen.queryByRole("button", { busy: true })).not.toBeInTheDocument());
    };

    it("Tests that 'seed' opens the dialog with nothing revealed and nothing read", async () => {
      await openSeedModal();
      expect(screen.getByRole("button", { name: "Show" })).toBeInTheDocument();
      expect(mockInvoke).not.toHaveBeenCalledWith("secrets:reveal", expect.anything());
    });

    it("Tests that the seed and the UFVK show when the person confirms", async () => {
      answerReveal({ revealed: true, seed: "word1 word2 word3", ufvk: "uview1abc" });
      await openSeedModal();
      await showSeed();
      expect(mockInvoke).toHaveBeenCalledWith("secrets:reveal", true);
      expect(screen.getByText("word1")).toBeInTheDocument();
      expect(screen.getByText("word3")).toBeInTheDocument();
      expect(screen.getByText("uview1abc")).toBeInTheDocument();
    });

    it("Tests that a read-only wallet asks for the viewing key alone", async () => {
      answerReveal({ revealed: true, seed: "", ufvk: "uview1xyz" });
      await openSeedModal({ readOnly: true });
      await showSeed();
      expect(mockInvoke).toHaveBeenCalledWith("secrets:reveal", false);
      expect(screen.queryByText("uview1xyz")).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Show" }));
      expect(screen.getByText("uview1xyz")).toBeInTheDocument();
    });

    it("Tests that the words stay veiled until Show words is pressed", async () => {
      answerReveal({ revealed: true, seed: "word1 word2 word3", ufvk: "uview1abc" });
      await openSeedModal();
      await showSeed();
      expect(screen.getByRole("list", { hidden: true })).toHaveAttribute("aria-hidden", "true");
      fireEvent.click(screen.getByRole("button", { name: "Show words" }));
      expect(screen.getByRole("list")).not.toHaveAttribute("aria-hidden");
    });

    it("Tests that a wallet not known to be backed up offers the backup", async () => {
      await openSeedModal();
      expect(screen.getByText("Not backed up")).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Back up" }));
      expect(mockNavigate).toHaveBeenCalledWith(routes.SEEDBACKUP);
    });

    it("Tests that nothing shows when the person declines", async () => {
      answerReveal({ revealed: false });
      await openSeedModal();
      await showSeed();
      expect(screen.getByRole("button", { name: "Show" })).toBeInTheDocument();
      expect(screen.queryByText("word1")).not.toBeInTheDocument();
    });

    it("Tests that the values are gone when the dialog is closed and opened again", async () => {
      answerReveal({ revealed: true, seed: "word1 word2 word3", ufvk: "uview1abc" });
      await openSeedModal();
      await showSeed();
      expect(screen.getByText("word1")).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Done" }));
      await act(async () => {
        await getListener("seed")?.({});
      });
      expect(screen.queryByText("word1")).not.toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Show" })).toBeInTheDocument();
    });

    // Its backup shows the words as well, and ends with them checked.
    it("Tests that a wallet never backed up goes to the backup instead", async () => {
      await openSeedModal({ currentWallet: { ...makeWallet(), backedUp: false } });
      expect(mockNavigate).toHaveBeenCalledWith(routes.SEEDBACKUP);
      expect(screen.queryByRole("button", { name: "Show" })).not.toBeInTheDocument();
    });

    it("Tests that a backed-up wallet offers to check the words again", async () => {
      answerReveal({ revealed: true, seed: "word1 word2 word3", ufvk: "uview1abc" });
      await openSeedModal({ currentWallet: { ...makeWallet(), backedUp: true } });
      expect(screen.getByText("Seed phrase backed up")).toBeInTheDocument();
      await showSeed();
      fireEvent.click(screen.getByRole("button", { name: "Verify again" }));
      expect(mockNavigate).toHaveBeenCalledWith(routes.SEEDBACKUP, { state: { step: "confirm" } });
    });

    it("'rescan' delegates to doRescan when wallet is loaded", async () => {
      const doRescan = jest.fn();
      render(
        <Sidebar doRescan={doRescan} navigateToLoadingScreenChangingWallet={jest.fn()} setBlockExplorer={jest.fn()} />,
        { contextOverrides: { currentWallet: makeWallet() } },
      );
      await act(async () => {
        await getListener("rescan")?.({});
      });
      expect(doRescan).toHaveBeenCalled();
    });

    it("Tests that an action kept for a wallet runs once that wallet is open", async () => {
      const doRescan = jest.fn();
      runAfterSwitch(1, "rescan");
      render(
        <Sidebar doRescan={doRescan} navigateToLoadingScreenChangingWallet={jest.fn()} setBlockExplorer={jest.fn()} />,
        { contextOverrides: { currentWallet: makeWallet() } },
      );
      await waitFor(() => expect(doRescan).toHaveBeenCalledTimes(1));
    });

    it("Tests that an action kept for another wallet is dropped when a different one opens", async () => {
      const doRescan = jest.fn();
      runAfterSwitch(7, "rescan");
      render(
        <Sidebar doRescan={doRescan} navigateToLoadingScreenChangingWallet={jest.fn()} setBlockExplorer={jest.fn()} />,
        { contextOverrides: { currentWallet: makeWallet() } },
      );
      expect(takeAfterSwitch(7)).toBeNull();
      expect(doRescan).not.toHaveBeenCalled();
    });

    it("Tests that the menu's Back up Seed Phrase opens the backup, and not for a viewing-key wallet", async () => {
      const openErrorModal = jest.fn();
      renderSidebar({ openErrorModal });
      await act(async () => {
        await getListener("backupseed")?.({});
      });
      expect(mockNavigate).toHaveBeenCalledWith(routes.SEEDBACKUP);
      cleanup();
      mockNavigate.mockReset();
      installIpcCapture();
      renderSidebar({ openErrorModal, readOnly: true });
      await act(async () => {
        await getListener("backupseed")?.({});
      });
      expect(mockNavigate).not.toHaveBeenCalled();
      expect(openErrorModal).toHaveBeenCalledWith("Back up seed phrase", expect.any(String));
    });

    it("'rescan' shows error without a current wallet", async () => {
      const openErrorModal = jest.fn();
      renderSidebar({ openErrorModal, currentWallet: null });
      await act(async () => {
        await getListener("rescan")?.({});
      });
      expect(openErrorModal).toHaveBeenCalledWith("Rescan Wallet", expect.any(String));
    });

    it("'addnewwallet' navigates", () => {
      renderSidebar();
      act(() => getListener("addnewwallet")?.({}));
      expect(mockNavigate).toHaveBeenCalledWith(routes.ADDNEWWALLET, { state: { mode: "addnew" } });
    });

    describe("'syncallwallets'", () => {
      const syncAllRun = (overrides: Partial<SyncAllRun> = {}): SyncAllRun => ({
        phase: "idle",
        wallets: [],
        progress: {},
        endedIds: [],
        cancelling: false,
        skipping: false,
        start: jest.fn(),
        cancel: jest.fn(),
        skip: jest.fn(),
        dismiss: jest.fn(),
        releaseForScreen: jest.fn(),
        setWatched: jest.fn(),
        autoEnabled: false,
        setAutoEnabled: jest.fn(),
        nextAutoRunAt: null,
        ...overrides,
      });

      const renderUnderRun = (run: SyncAllRun, overrides: any = {}) =>
        render(
          <SyncAllContext.Provider value={run}>
            <Sidebar
              doRescan={jest.fn()}
              navigateToLoadingScreenChangingWallet={jest.fn()}
              setBlockExplorer={jest.fn()}
            />
          </SyncAllContext.Provider>,
          { contextOverrides: { currentWallet: makeWallet(), info: new InfoClass(), ...overrides } },
        );

      // Nothing starts on the menu press: the dialog opens on its question.
      it("opens the dialog asking first, and starts nothing", () => {
        const run = syncAllRun();
        renderUnderRun(run, { wallets: [makeWallet()] });

        act(() => getListener("syncallwallets")?.({}));

        expect(mockNavigate).toHaveBeenCalledWith(routes.SYNCALL, { state: { confirm: true } });
        expect(run.start).not.toHaveBeenCalled();
      });

      it("shows the run rather than asking again while one is going", () => {
        const run = syncAllRun({ phase: "running" });
        renderUnderRun(run, { wallets: [makeWallet()] });

        act(() => getListener("syncallwallets")?.({}));

        expect(mockNavigate).toHaveBeenCalledWith(routes.SYNCALL);
      });

      it("says so when there is no wallet to sync", () => {
        const openErrorModal = jest.fn();
        renderUnderRun(syncAllRun(), { openErrorModal, wallets: [] });

        act(() => getListener("syncallwallets")?.({}));

        expect(openErrorModal).toHaveBeenCalledWith("Sync all Wallets", expect.any(String));
        expect(mockNavigate).not.toHaveBeenCalled();
      });
    });

    it("'settingswallet' navigates to settings mode when wallet is loaded", () => {
      renderSidebar();
      act(() => getListener("settingswallet")?.({}));
      expect(mockNavigate).toHaveBeenCalledWith(routes.ADDNEWWALLET, { state: { mode: "settings" } });
    });

    it("'settingswallet' shows error without a current wallet", () => {
      const openErrorModal = jest.fn();
      renderSidebar({ openErrorModal, currentWallet: null });
      act(() => getListener("settingswallet")?.({}));
      expect(openErrorModal).toHaveBeenCalledWith("Wallet Settings", expect.any(String));
    });

    it("'deletewallet' navigates to delete mode when wallet is loaded", () => {
      renderSidebar();
      act(() => getListener("deletewallet")?.({}));
      expect(mockNavigate).toHaveBeenCalledWith(routes.ADDNEWWALLET, { state: { mode: "delete" } });
    });

    it("'deletewallet' shows error without a current wallet", () => {
      const openErrorModal = jest.fn();
      renderSidebar({ openErrorModal, currentWallet: null });
      act(() => getListener("deletewallet")?.({}));
      expect(openErrorModal).toHaveBeenCalledWith("Delete Wallet", expect.any(String));
    });
  });

  describe("pending URI on cold start", () => {
    it("consumes get-pending-uri once wallet is ready", async () => {
      mockInvoke.mockResolvedValue("zcash:u1pending");
      const setSendTo = jest.fn();
      renderSidebar({ setSendTo });
      await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
      });
      expect(mockInvoke).toHaveBeenCalledWith("get-pending-uri");
    });

    it("opens 'No wallet configured' when noWallets state triggers a pending URI", async () => {
      const openErrorModal = jest.fn();
      mockInvoke.mockResolvedValue("zcash:u1pending");
      renderSidebar({ openErrorModal, currentWallet: null, wallets: [] });
      await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
      });
      expect(openErrorModal).toHaveBeenCalledWith("Pay URI", expect.stringContaining("No wallet configured"));
    });

    it("opens 'watch-only' message when read-only wallet triggers a pending URI", async () => {
      const openErrorModal = jest.fn();
      mockInvoke.mockResolvedValue("zcash:u1pending");
      renderSidebar({ openErrorModal, readOnly: true });
      await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
      });
      expect(openErrorModal).toHaveBeenCalledWith("Pay URI", expect.stringContaining("watch-only"));
    });
  });
});

describe("Sidebar — the menu's Migration entry", () => {
  const migrationSent = () =>
    mockInvoke.mock.calls.filter(([channel]) => channel === "menu:migration").map(([, v]) => v);
  const withOrchard = () => Object.assign(new InfoClass(), { orchardMigratable: 0.5 });

  it("Tests that the entry shows only with Orchard to move or a migration running, and never read-only", () => {
    renderSidebar();
    expect(migrationSent().at(-1)).toBe(false);
    cleanup();

    renderSidebar({ info: withOrchard() });
    expect(migrationSent().at(-1)).toBe(true);
    cleanup();

    renderSidebar({ info: Object.assign(new InfoClass(), { migrationInProgress: true }) });
    expect(migrationSent().at(-1)).toBe(true);
    cleanup();

    renderSidebar({ info: withOrchard(), readOnly: true });
    expect(migrationSent().at(-1)).toBe(false);
  });
});
