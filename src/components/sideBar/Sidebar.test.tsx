import React from "react";
import { act, cleanup, screen } from "@testing-library/react";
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
const { runMenuAction } = require("./menuBridge");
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
  describe("connection status", () => {
    it("shows DISCONNECTED when latestBlock is 0", () => {
      renderSidebar({ info: Object.assign(new InfoClass(), { latestBlock: 0 }) });
      expect(screen.getByText(/Not Connected/i)).toBeInTheDocument();
    });

    it("shows CONNECTING when latestBlock is set but no verificationProgress", () => {
      renderSidebar({ info: Object.assign(new InfoClass(), { latestBlock: 100 }), verificationProgress: null });
      expect(screen.getByText(/Connecting\.\.\./i)).toBeInTheDocument();
    });

    it("shows SYNCING when verificationProgress < 100", () => {
      renderSidebar({ info: Object.assign(new InfoClass(), { latestBlock: 100 }), verificationProgress: 42 });
      expect(screen.getByText("Syncing")).toBeInTheDocument();
      expect(screen.getByText("42%")).toBeInTheDocument();
    });

    it("shows CONNECTED with green check when walletHeight matches latestBlock", () => {
      renderSidebar({
        info: Object.assign(new InfoClass(), { latestBlock: 100, walletHeight: 100 }),
        verificationProgress: 100,
      });
      expect(screen.getByText(/100/)).toBeInTheDocument();
    });

    it("shows CONNECTED with yellow check and 'blocks behind' when walletHeight lags", () => {
      renderSidebar({
        info: Object.assign(new InfoClass(), { latestBlock: 100, walletHeight: 90 }),
        verificationProgress: 100,
      });
      expect(screen.getByText(/10 blocks behind/)).toBeInTheDocument();
    });
  });

  describe("menu visibility", () => {
    it("hides Send when readOnly is true", () => {
      renderSidebar({ readOnly: true });
      expect(screen.queryByText("Send")).not.toBeInTheDocument();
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
      // PayURIModal is re-rendered after openPayURIModal sets state; latest props show modalIsOpen=true.
      expect(lastPayURIModalProps()?.modalIsOpen).toBe(true);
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
      expect(lastPayURIModalProps()?.modalIsOpen).toBe(true);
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

    /** Opens the seed modal and renders what it was given, as the app's modal would. */
    const openSeedModal = async (overrides: any = {}) => {
      const openErrorModal = jest.fn();
      renderSidebar({ openErrorModal, ...overrides });
      await act(async () => {
        await getListener("seed")?.({});
      });
      expect(openErrorModal).toHaveBeenCalledTimes(1);
      expect(openErrorModal.mock.calls[0][0]).toBe("Wallet Seed Phrase / Viewing Key");
      cleanup();
      return render(openErrorModal.mock.calls[0][1]);
    };

    it("Tests that 'seed' opens the modal with nothing revealed and nothing read", async () => {
      await openSeedModal();
      expect(screen.getByRole("button", { name: "Show seed phrase / viewing key" })).toBeInTheDocument();
      expect(mockInvoke).not.toHaveBeenCalledWith("secrets:reveal", expect.anything());
    });

    it("Tests that the seed and the UFVK show when the person confirms", async () => {
      answerReveal({ revealed: true, seed: "word1 word2 word3", ufvk: "uview1abc" });
      await openSeedModal();
      await act(async () => {
        screen.getByRole("button", { name: "Show seed phrase / viewing key" }).click();
      });
      expect(mockInvoke).toHaveBeenCalledWith("secrets:reveal", true);
      expect(screen.getByText("word1 word2 word3")).toBeInTheDocument();
      expect(screen.getByText("uview1abc")).toBeInTheDocument();
    });

    it("Tests that a read-only wallet asks for the viewing key alone", async () => {
      answerReveal({ revealed: true, seed: "", ufvk: "uview1xyz" });
      await openSeedModal({ readOnly: true });
      await act(async () => {
        screen.getByRole("button", { name: "Show viewing key" }).click();
      });
      expect(mockInvoke).toHaveBeenCalledWith("secrets:reveal", false);
      expect(screen.getByText("uview1xyz")).toBeInTheDocument();
    });

    it("Tests that nothing shows when the person declines", async () => {
      answerReveal({ revealed: false });
      await openSeedModal();
      await act(async () => {
        screen.getByRole("button", { name: "Show seed phrase / viewing key" }).click();
      });
      expect(screen.getByRole("button", { name: "Show seed phrase / viewing key" })).toBeInTheDocument();
      expect(screen.queryByText(/This is your wallet/)).not.toBeInTheDocument();
    });

    it("Tests that the values are gone when the modal is closed and opened again", async () => {
      answerReveal({ revealed: true, seed: "word1 word2 word3", ufvk: "uview1abc" });
      const { unmount } = await openSeedModal();
      await act(async () => {
        screen.getByRole("button", { name: "Show seed phrase / viewing key" }).click();
      });
      expect(screen.getByText("word1 word2 word3")).toBeInTheDocument();
      unmount();
      await openSeedModal();
      expect(screen.queryByText("word1 word2 word3")).not.toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Show seed phrase / viewing key" })).toBeInTheDocument();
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

      // Nothing starts on the menu press. The user is told what a run does,
      // and it begins when they confirm, on whichever screen they are.
      it("asks first, and starts the run where the user is once confirmed", () => {
        const run = syncAllRun();
        const openConfirmModal = jest.fn();
        const testnet = { ...makeWallet(ServerChainNameEnum.testChainName), id: 2 };
        const mainnet = { ...makeWallet(), id: 5 };
        renderUnderRun(run, { openConfirmModal, wallets: [testnet, mainnet] });

        act(() => getListener("syncallwallets")?.({}));

        expect(openConfirmModal).toHaveBeenCalledWith("Sync all Wallets", expect.anything(), expect.any(Function));
        expect(run.start).not.toHaveBeenCalled();
        expect(mockNavigate).not.toHaveBeenCalled();

        act(() => openConfirmModal.mock.calls[0][2]());

        // In the order the run takes them: mainnet first.
        expect((run.start as jest.Mock).mock.calls[0][0].map((w: any) => w.id)).toEqual([5, 2]);
        expect(mockNavigate).not.toHaveBeenCalled();
      });

      it("shows the run rather than asking again while one is going", () => {
        const run = syncAllRun({ phase: "running" });
        const openConfirmModal = jest.fn();
        renderUnderRun(run, { openConfirmModal, wallets: [makeWallet()] });

        act(() => getListener("syncallwallets")?.({}));

        expect(openConfirmModal).not.toHaveBeenCalled();
        expect(mockNavigate).toHaveBeenCalledWith(routes.SYNCALL);
      });

      it("says so when there is no wallet to sync", () => {
        const openErrorModal = jest.fn();
        const openConfirmModal = jest.fn();
        renderUnderRun(syncAllRun(), { openErrorModal, openConfirmModal, wallets: [] });

        act(() => getListener("syncallwallets")?.({}));

        expect(openErrorModal).toHaveBeenCalledWith("Sync all Wallets", expect.any(String));
        expect(openConfirmModal).not.toHaveBeenCalled();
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
