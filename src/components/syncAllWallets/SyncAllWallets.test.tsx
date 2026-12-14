import React from "react";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { render } from "../../test-utils";
import SyncAllWallets from "./SyncAllWallets";
import { ipcRenderer } from "../../electronBridge";
import {
  CreationTypeEnum,
  PerformanceLevelEnum,
  ServerChainNameEnum,
  ServerSelectionEnum,
  WalletType,
} from "../appstate";
import { SyncAllContext, syncAllOrder, useSyncAllRun } from "../../syncAll";
import type { SessionPoll, SyncAllDeps, SyncAllRun } from "../../syncAll";

jest.mock("../../electronBridge");

const wallet = (id: number, alias: string, chain_name: ServerChainNameEnum): WalletType => ({
  id,
  fileName: "",
  alias,
  chain_name,
  creationType: CreationTypeEnum.Main,
  uri: `https://server-${id}`,
  selection: ServerSelectionEnum.list,
  performanceLevel: PerformanceLevelEnum.High,
});

// Given out of order, so the order on screen is the run's and not the list's.
const WALLETS: WalletType[] = [
  wallet(2, "Test coins", ServerChainNameEnum.testChainName),
  wallet(1, "Savings", ServerChainNameEnum.mainChainName),
];

/** Sessions that reach the tip on their first poll, unless told otherwise. */
const fakeDeps = (overrides: Partial<SyncAllDeps> = {}): SyncAllDeps => ({
  resolveServer: async (w) => w.uri,
  walletExists: async () => true,
  open: async () => {},
  launch: async () => {},
  poll: async (): Promise<SessionPoll> => ({ kind: "running" }),
  progress: async () => ({ caughtUp: true, percent: null }),
  stop: async () => {},
  save: async () => {},
  close: async () => {},
  sleep: async () => {},
  ...overrides,
});

/** Starts a run the way the confirmation does once the user says yes. */
let startRun: () => void = () => {};

type ScreenOptions = { openWalletId?: number; confirm?: boolean };

/**
 * The dialog under the run it reads, as the app mounts them: the run above,
 * the dialog below, so the dialog can come and go while the run stays.
 */
const renderScreen = (deps: SyncAllDeps = fakeDeps(), { openWalletId, confirm }: ScreenOptions = {}) => {
  const onClose = jest.fn();
  const held: {
    run: SyncAllRun | null;
    showScreen: (show: boolean) => void;
    scheduleNext: (at: number | null) => void;
  } = { run: null, showScreen: () => {}, scheduleNext: () => {} };
  const makeDeps = () => deps;

  const Harness: React.FC = () => {
    const core = useSyncAllRun(openWalletId, makeDeps);
    const [autoEnabled, setAutoEnabled] = React.useState<boolean>(true);
    const [nextAutoRunAt, setNextAutoRunAt] = React.useState<number | null>(null);
    const run: SyncAllRun = React.useMemo(
      () => ({ ...core, autoEnabled, setAutoEnabled, nextAutoRunAt }),
      [core, autoEnabled, setAutoEnabled, nextAutoRunAt],
    );
    const [shown, setShown] = React.useState<boolean>(true);
    held.run = run;
    held.showScreen = setShown;
    held.scheduleNext = setNextAutoRunAt;
    return (
      <SyncAllContext.Provider value={run}>{shown && <SyncAllWallets onClose={onClose} />}</SyncAllContext.Provider>
    );
  };

  render(<Harness />, {
    contextOverrides: {
      wallets: WALLETS,
      currentWallet: WALLETS.find((w) => w.id === openWalletId) ?? null,
    },
    initialRoute: { pathname: "/", state: confirm ? { confirm: true } : undefined },
  });
  startRun = () => act(() => held.run!.start(syncAllOrder(WALLETS)));
  return { onClose, held };
};

/** Cancels through the dialog's own question. */
const cancelRun = () => {
  fireEvent.click(screen.getByRole("button", { name: "Cancel syncing" }));
  fireEvent.click(screen.getByRole("button", { name: "Yes, cancel" }));
};

const keepAwakeCalls = () =>
  (ipcRenderer.invoke as jest.Mock).mock.calls
    .filter(([channel]) => channel === "power:keep-awake")
    .map(([, on]) => on);

beforeEach(() => {
  (ipcRenderer.invoke as jest.Mock).mockReset();
  (ipcRenderer.invoke as jest.Mock).mockResolvedValue(undefined);
});

describe("SyncAllWallets", () => {
  // The next run is scheduled from the moment one ends, which is later than the
  // dialog last read the clock: 15 minutes must not read as 16.
  it("counts the next automatic run from the moment it was scheduled", () => {
    const now = jest.spyOn(Date, "now").mockReturnValue(1_000_000);
    const { held } = renderScreen();
    now.mockReturnValue(1_020_000);
    act(() => held.scheduleNext(1_020_000 + 15 * 60 * 1000));
    expect(screen.getByText(/next in 15 min/)).toBeInTheDocument();
    now.mockRestore();
  });

  // With no run there is still something to show: the wallets a run would take.
  it("lists the wallets a run would take when there is no run", () => {
    renderScreen();

    expect(screen.getByTestId("sync-all-summary")).toHaveTextContent("Ready · 2 wallets");
    expect(screen.getByTestId("sync-all-wallet-1")).toBeInTheDocument();
    expect(screen.getByTestId("sync-all-wallet-2")).toBeInTheDocument();
  });

  // The confirmation is the one place the user is told what a run costs
  // before it starts.
  it("asks before a run, says what it costs, and starts on yes", async () => {
    const { held } = renderScreen(fakeDeps(), { confirm: true });

    expect(screen.getByText("Sync all wallets?")).toBeInTheDocument();
    expect(screen.getByText(/sending and shielding take longer/i)).toBeInTheDocument();
    expect(held.run?.phase).toBe("idle");

    fireEvent.click(screen.getByRole("button", { name: "Start sync" }));

    await waitFor(() => expect(screen.getByTestId("sync-all-summary")).toHaveTextContent("2 of 2 wallets synced"));
    // Mainnet first, whatever order the app holds them in.
    expect(held.run?.wallets.map((w) => w.id)).toEqual([1, 2]);
  });

  it("starts nothing when the question is cancelled", () => {
    const { onClose, held } = renderScreen(fakeDeps(), { confirm: true });

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

    expect(onClose).toHaveBeenCalled();
    expect(held.run?.phase).toBe("idle");
  });

  it("syncs every wallet, keeps the computer awake meanwhile, and reports", async () => {
    const { onClose, held } = renderScreen();

    startRun();

    await waitFor(() => expect(screen.getByTestId("sync-all-summary")).toHaveTextContent("2 of 2 wallets synced"));
    expect(keepAwakeCalls()).toEqual([true, false]);
    // In the order the run takes them, whatever order the app holds them in.
    expect(held.run?.wallets.map((w) => w.id)).toEqual([1, 2]);

    // Closing a finished run puts it away.
    fireEvent.click(screen.getAllByRole("button", { name: "Close" })[1]);
    expect(onClose).toHaveBeenCalled();
    expect(held.run?.phase).toBe("idle");
  });

  it("shows why a wallet could not be synced, and still counts the others", async () => {
    let opened = 0;
    renderScreen(
      fakeDeps({
        open: async (w) => {
          opened = w.id;
        },
        poll: async (): Promise<SessionPoll> =>
          opened === 1
            ? { kind: "failed", reason: "no tree state", recovery: "server_unavailable" }
            : { kind: "running" },
      }),
    );

    startRun();

    await waitFor(() => expect(screen.getByTestId("sync-all-summary")).toHaveTextContent("1 of 2 wallets synced"));
    expect(screen.getByTestId("sync-all-summary")).toHaveTextContent("1 failed");
    expect(screen.getByTestId("sync-all-wallet-1")).toHaveTextContent("This server cannot serve this wallet.");
    expect(screen.getByTestId("sync-all-wallet-1")).toHaveTextContent("https://server-1");
    expect(screen.getByTestId("sync-all-wallet-2")).toHaveTextContent("Synced");
  });

  // Its own session syncs it. Two clients on one wallet file would each
  // overwrite the other's scans.
  it("leaves the wallet that is open in the app to its own sync, and lists it first", async () => {
    const opened: number[] = [];
    renderScreen(
      fakeDeps({
        open: async (w) => {
          opened.push(w.id);
        },
      }),
      { openWalletId: 2 },
    );

    startRun();

    await waitFor(() => expect(screen.getByTestId("sync-all-summary")).toHaveTextContent("1 of 2 wallets synced"));
    expect(opened).toEqual([1]);
    expect(screen.getByTestId("sync-all-wallet-2")).toHaveTextContent("Open in the app");
    const listed = screen.getAllByTestId(/^sync-all-wallet-/);
    expect(listed.map((row) => row.getAttribute("data-testid"))).toEqual(["sync-all-wallet-2", "sync-all-wallet-1"]);
  });

  // The run is not the dialog's. Leaving and coming back finds it where it
  // has got to, which is what lets the user use the app meanwhile.
  it("goes on while the dialog is away, and shows where it has got to on return", async () => {
    let release: () => void = () => {};
    let opened = 0;
    const { held } = renderScreen(
      fakeDeps({
        open: async (w) => {
          opened = w.id;
        },
        progress: async () => ({ caughtUp: opened === 1, percent: 12.5 }),
        sleep: () => new Promise<void>((resolve) => (release = resolve)),
      }),
    );

    startRun();
    await waitFor(() => expect(screen.getByTestId("sync-all-wallet-2")).toHaveTextContent("Syncing 12.50%"));

    act(() => held.showScreen(false));
    expect(screen.queryByText("Sync all wallets")).not.toBeInTheDocument();
    expect(held.run?.phase).toBe("running");

    act(() => held.showScreen(true));
    expect(screen.getByTestId("sync-all-wallet-2")).toHaveTextContent("Syncing 12.50%");
    expect(screen.getByTestId("sync-all-wallet-2")).toHaveTextContent("In hand");
    expect(screen.getByTestId("sync-all-wallet-1")).toHaveTextContent("Synced");

    cancelRun();
    release();
    await waitFor(() => expect(held.run?.phase).toBe("done"));
  });

  it("stops and saves the wallet in hand when the run is cancelled", async () => {
    let release: () => void = () => {};
    const done: string[] = [];
    renderScreen(
      fakeDeps({
        progress: async () => ({ caughtUp: false, percent: null }),
        sleep: () => new Promise<void>((resolve) => (release = resolve)),
        save: async () => {
          done.push("save");
        },
        close: async () => {
          done.push("close");
        },
      }),
    );

    startRun();
    await waitFor(() => expect(screen.getByTestId("sync-all-wallet-1")).toHaveTextContent("Opening…"));

    cancelRun();
    expect(screen.getByRole("button", { name: "Cancelling…" })).toBeDisabled();
    release();

    await waitFor(() => expect(screen.getByTestId("sync-all-summary")).toHaveTextContent("0 of 2 wallets synced"));
    expect(done).toEqual(["save", "close"]);
    expect(keepAwakeCalls()).toEqual([true, false]);
    expect(screen.getByTestId("sync-all-wallet-2")).toHaveTextContent("Not synced");
  });

  // A wallet far behind would otherwise hold every run at the same place.
  it("skips the wallet in hand and goes on to the next", async () => {
    let release: () => void = () => {};
    let opened = 0;
    renderScreen(
      fakeDeps({
        open: async (w) => {
          opened = w.id;
        },
        // The first wallet never reaches the tip; the second does at once.
        progress: async () => ({ caughtUp: opened !== 1, percent: opened === 1 ? 3 : null }),
        sleep: () => new Promise<void>((resolve) => (release = resolve)),
      }),
    );

    startRun();
    await waitFor(() => expect(screen.getByTestId("sync-all-wallet-1")).toHaveTextContent("Syncing 3.00%"));

    fireEvent.click(screen.getByRole("button", { name: "Skip" }));
    expect(screen.getByRole("button", { name: "Skipping…" })).toBeDisabled();
    release();

    await waitFor(() => expect(screen.getByTestId("sync-all-summary")).toHaveTextContent("1 of 2 wallets synced"));
    expect(screen.getByTestId("sync-all-wallet-1")).toHaveTextContent("Skipped");
    expect(screen.getByTestId("sync-all-wallet-2")).toHaveTextContent("Synced");
  });

  // Cancelling gives up every wallet still waiting. It says what it will do,
  // and does nothing until the user says yes.
  it("asks before cancelling the sync, and does not cancel unasked", async () => {
    let release: () => void = () => {};
    const { held } = renderScreen(
      fakeDeps({
        progress: async () => ({ caughtUp: false, percent: null }),
        sleep: () => new Promise<void>((resolve) => (release = resolve)),
      }),
    );

    startRun();
    await waitFor(() => expect(screen.getByTestId("sync-all-wallet-1")).toHaveTextContent("Opening…"));

    fireEvent.click(screen.getByRole("button", { name: "Cancel syncing" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Cancel the current background sweep?");
    expect(held.run?.cancelling).toBe(false);

    fireEvent.click(screen.getByRole("button", { name: "Keep going" }));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(held.run?.cancelling).toBe(false);

    cancelRun();
    expect(held.run?.cancelling).toBe(true);
    release();
    await waitFor(() => expect(held.run?.phase).toBe("done"));
  });

  // The user picks, in the app, the wallet the run has in hand. Opening it
  // waits until the run has stopped, saved and closed it: only then is the
  // file free.
  it("lets go of the wallet in hand before the app opens it", async () => {
    let release: () => void = () => {};
    const done: string[] = [];
    const { held } = renderScreen(
      fakeDeps({
        progress: async () => ({ caughtUp: false, percent: null }),
        sleep: () => new Promise<void>((resolve) => (release = resolve)),
        close: async () => {
          done.push("closed");
        },
      }),
    );

    startRun();
    await waitFor(() => expect(screen.getByTestId("sync-all-wallet-1")).toHaveTextContent("Opening…"));

    let released = false;
    const releasing = held.run!.releaseForScreen(1).then(() => {
      released = true;
      done.push("free to open");
    });
    expect(released).toBe(false);
    release();
    await act(async () => {
      await releasing;
    });

    expect(done).toEqual(["closed", "free to open"]);
    expect(screen.getByTestId("sync-all-wallet-1")).toHaveTextContent("Open in the app");

    cancelRun();
    release();
  });
});

describe("a run the app started by itself", () => {
  /** Starts a run as the scheduler does, with the dialog up or away. */
  const startAutomatic = (held: { run: SyncAllRun | null }) => act(() => held.run!.start(syncAllOrder(WALLETS), true));

  // It comes round every few minutes. A line to dismiss each time, for a run
  // nobody asked for and that has nothing to say, would be noise.
  it("puts itself away when it ends with nothing to report and nobody watching", async () => {
    const { held } = renderScreen();
    act(() => held.showScreen(false));

    startAutomatic(held);

    await waitFor(() => expect(held.run?.phase).toBe("idle"));
    expect(held.run?.wallets).toEqual([]);
  });

  it("stays to say so when a wallet could not be synced", async () => {
    const { held } = renderScreen(
      fakeDeps({ poll: async (): Promise<SessionPoll> => ({ kind: "failed", reason: "no", recovery: "abort" }) }),
    );
    act(() => held.showScreen(false));

    startAutomatic(held);

    await waitFor(() => expect(held.run?.phase).toBe("done"));
  });

  it("is not taken from under a user who is reading it", async () => {
    const { held } = renderScreen();

    startAutomatic(held);

    await waitFor(() => expect(screen.getByTestId("sync-all-summary")).toHaveTextContent("2 of 2 wallets synced"));
    expect(held.run?.phase).toBe("done");
  });

  // A wallet app that never lets a laptop sleep is not a trade the user
  // made by leaving a setting on.
  it("does not keep the computer awake", async () => {
    const { held } = renderScreen();
    act(() => held.showScreen(false));

    startAutomatic(held);

    await waitFor(() => expect(held.run?.phase).toBe("idle"));
    expect(keepAwakeCalls()).toEqual([]);
  });
});

describe("the automatic sync setting in the dialog", () => {
  it("shows the setting and changes it as it is ticked", () => {
    const { held } = renderScreen();

    const box = screen.getByRole("checkbox", { name: "Auto-sync all wallets every 15 minutes" });
    expect(box).toBeChecked();
    fireEvent.click(box);

    expect(held.run?.autoEnabled).toBe(false);
    expect(box).not.toBeChecked();
  });
});
