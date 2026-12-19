import React from "react";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { render } from "../../test-utils";
import {
  InfoClass,
  TotalBalanceClass,
  ValueTransferClass,
  ValueTransferKindEnum,
  ValueTransferStatusEnum,
  ServerChainNameEnum,
  SyncStatusScanRangePriorityEnum,
} from "../appstate";
import routes from "../../constants/routes.json";
import { deriveMixnetView, UNKNOWN_MIXNET_VIEW } from "../../rpc/components/mixnetPresenter";
import { _clearReverseNamesForTests } from "../../utils/reverseNames";

jest.mock("../../electronBridge");

let mockNamesOn = false;
jest.mock("../../utils/useNameProfiles", () => ({
  useNameProfiles: () => ({ enabled: mockNamesOn, setEnabled: jest.fn() }),
}));

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { ipcRenderer } = require("../../electronBridge");

const mockNavigate = jest.fn();
jest.mock("react-router-dom", () => {
  const actual = jest.requireActual("react-router-dom");
  return {
    ...actual,
    useNavigate: () => mockNavigate,
  };
});

// eslint-disable-next-line @typescript-eslint/no-require-imports
const Dashboard = require("./Dashboard").default;

const makeWallet = (chain = ServerChainNameEnum.mainChainName) =>
  ({ id: 0, fileName: "z.dat", alias: "w", chain_name: chain }) as any;

const makeBalance = (overrides: Partial<TotalBalanceClass> = {}): TotalBalanceClass => {
  const b = new TotalBalanceClass();
  return Object.assign(b, overrides);
};

const makeInfo = (overrides: Partial<InfoClass> = {}): InfoClass => {
  const i = new InfoClass();
  return Object.assign(
    i,
    {
      serverUri: "https://lightd.example",
      chainName: ServerChainNameEnum.mainChainName,
      version: "1.0",
      zingolib: "0.2",
      latestBlock: 2_500_000,
      currencyName: "ZEC",
      zecPrice: 30,
    },
    overrides,
  );
};

const makeVT = (confirmations: number, amount = 1) =>
  new ValueTransferClass(
    ValueTransferKindEnum.sent,
    confirmations,
    100,
    ValueTransferStatusEnum.confirmed,
    "txid" + amount,
    Math.floor(Date.now() / 1000),
    amount,
    "addr",
  );

beforeEach(() => {
  mockNavigate.mockReset();
});

// Shielding transmits, so the button waits for the mixnet; the default
// context is the fail-closed view.
const READY_MIXNET = deriveMixnetView({ mode: "ready" });

const renderDash = (overrides: Record<string, unknown> = {}, props: Record<string, unknown> = {}) =>
  render(<Dashboard navigateToHistory={jest.fn()} doRescan={jest.fn()} {...props} />, {
    contextOverrides: { currentWallet: makeWallet(), info: makeInfo(), ...overrides },
  });

const openPools = () => fireEvent.click(screen.getByRole("button", { name: /^Pools/ }));
const openMap = () => fireEvent.click(screen.getByRole("button", { name: /^Details/ }));

const mapRanges = [{ start_block: 100, end_block: 110, priority: SyncStatusScanRangePriorityEnum.Scanning }] as any;

describe("Dashboard", () => {
  it("offers to add a wallet when there is none", () => {
    renderDash({ currentWallet: null });
    expect(screen.getByText("There are no wallets yet.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Add wallet/i }));
    expect(mockNavigate).toHaveBeenCalledWith(routes.ADDNEWWALLET, { state: { mode: "addnew" } });
  });

  it("retries opening the active wallet from the error state", () => {
    const reopenWallet = jest.fn();
    renderDash({ currentWalletOpenError: "Bad password", reopenWallet });
    fireEvent.click(screen.getByRole("button", { name: /Try again/i }));
    expect(reopenWallet).toHaveBeenCalled();
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it("shows why the wallet will not open, with its settings and delete", () => {
    renderDash({ currentWalletOpenError: "Bad password" });
    expect(screen.getByText("This wallet could not be opened")).toBeInTheDocument();
    expect(screen.getByText("Bad password")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Wallet settings/i }));
    expect(mockNavigate).toHaveBeenCalledWith(routes.ADDNEWWALLET, { state: { mode: "settings" } });
    fireEvent.click(screen.getByRole("button", { name: /Delete wallet/i }));
    expect(mockNavigate).toHaveBeenCalledWith(routes.ADDNEWWALLET, { state: { mode: "delete" } });
  });

  it("shows the total balance and opens the fiat currency picker from it", () => {
    renderDash({ totalBalance: makeBalance({ totalIronwoodBalance: 2, totalSaplingBalance: 0.5 }) });
    expect(screen.getByTestId("total-balance")).toHaveTextContent("2.5ZEC");
    expect(screen.getByTitle("Change fiat currency")).toBeInTheDocument();
  });

  describe("last transactions", () => {
    it("says when there are none", () => {
      renderDash({ valueTransfers: [] });
      expect(screen.getByText("No transactions yet")).toBeInTheDocument();
    });

    it("lists five and leads to History for the rest", () => {
      const navigateToHistory = jest.fn();
      const vts = [1, 2, 3, 4, 5, 6].map((n) => makeVT(5, n));
      renderDash({ valueTransfers: vts }, { navigateToHistory });
      expect(screen.getByText("Last Transactions")).toBeInTheDocument();
      expect(screen.getAllByRole("row")).toHaveLength(1 + 5);
      fireEvent.click(screen.getByRole("button", { name: /See more/ }));
      expect(navigateToHistory).toHaveBeenCalled();
    });

    it("filters by kind and says when nothing matches", () => {
      const received = Object.assign(makeVT(5, 9), { type: ValueTransferKindEnum.received });
      renderDash({ valueTransfers: [makeVT(5, 1), received] });
      // A row is a button too, named by its kind.
      fireEvent.click(screen.getByRole("button", { name: "Received", pressed: false }));
      expect(screen.getAllByRole("row")).toHaveLength(1 + 1);
      expect(screen.getByText("+9 ZEC")).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Memos" }));
      expect(screen.getByText("No transactions match this filter.")).toBeInTheDocument();
    });

    it("opens a transaction's detail from its row", () => {
      renderDash({ valueTransfers: [makeVT(5, 1)] });
      fireEvent.click(screen.getAllByRole("row")[1]);
      expect(screen.getByRole("dialog", { name: "Transaction Details" })).toBeInTheDocument();
    });

    // The pill says it failed; the figure is struck, never red.
    it("never shows a transfer amount in red, not even a failed one", () => {
      const failed = Object.assign(makeVT(0, 7), { status: ValueTransferStatusEnum.failed });
      renderDash({ valueTransfers: [failed] });
      expect(screen.getByText("● Failed")).toBeInTheDocument();
      const figure = screen.getByText("−7 ZEC");
      expect(figure).toHaveClass("txStruck");
      expect(figure).not.toHaveClass("txIn");
    });

    // On its way into a block, the pill says where it is.
    it("marks a transfer still on its way with where it is", () => {
      const pending = Object.assign(makeVT(1, 3), { status: ValueTransferStatusEnum.mempool });
      renderDash({ valueTransfers: [pending] });
      expect(screen.getByText("● In mempool")).toBeInTheDocument();
    });

    describe("to someone with a ZNS name", () => {
      const to = (address: string, amount: number, type = ValueTransferKindEnum.sent) =>
        Object.assign(makeVT(5, amount), { address, type });
      const overrides = {
        valueTransfers: [
          to("u1maria", 1),
          to("u1pedro", 2),
          to("u1own", 3, ValueTransferKindEnum.received),
          to("u1maria", 4),
          to("u1maria", 5),
          to("u1notlisted", 6),
        ],
        addressBook: [{ label: "Pedro from work", address: "u1pedro", chain: ServerChainNameEnum.mainChainName }],
      };
      beforeEach(() => {
        _clearReverseNamesForTests();
        ipcRenderer.invoke
          .mockReset()
          .mockImplementation(async (channel: string) =>
            channel === "zns:reverse" ? { ok: true, names: ["maria"] } : { ok: true, address: "u1maria" },
          );
      });
      afterEach(() => {
        mockNamesOn = false;
        ipcRenderer.invoke.mockReset();
      });

      it("names the row and its detail, asking only about the listed recipients who are not contacts", async () => {
        mockNamesOn = true;
        renderDash(overrides);
        expect(await screen.findAllByText("maria.zec")).toHaveLength(3);
        expect(screen.getByText("Pedro from work")).toBeInTheDocument();
        expect(ipcRenderer.invoke.mock.calls.filter(([c]: string[]) => c === "zns:reverse")).toEqual([
          ["zns:reverse", "u1maria", ServerChainNameEnum.mainChainName],
        ]);
        fireEvent.click(screen.getAllByText("maria.zec")[0]);
        expect(screen.getByText("Sent to maria.zec")).toBeInTheDocument();
      });

      it("asks nothing while the setting is off", () => {
        renderDash(overrides);
        expect(ipcRenderer.invoke).not.toHaveBeenCalledWith("zns:reverse", expect.anything(), expect.anything());
      });
    });
  });

  it("shows the server info card", () => {
    renderDash();
    expect(screen.getByText("Server Info")).toBeInTheDocument();
    expect(screen.getByText("https://lightd.example")).toBeInTheDocument();
    expect(screen.getByText("Mainnet")).toBeInTheDocument();
    expect(screen.getByText("ZEC Price")).toBeInTheDocument();
  });

  it("hides ZEC Price when currency is not ZEC", () => {
    renderDash({ info: makeInfo({ currencyName: "" }) });
    expect(screen.queryByText("ZEC Price")).not.toBeInTheDocument();
  });

  it("offers no fiat currency for a coin without a price", () => {
    renderDash({ info: makeInfo({ currencyName: "TAZ" }) });
    expect(screen.queryByTitle("Change fiat currency")).not.toBeInTheDocument();
  });

  it("shields the transparent balance from the balance card", async () => {
    const calculateShieldFee = jest.fn().mockResolvedValue(0.0001);
    const handleShieldButton = jest.fn();
    renderDash({
      totalBalance: makeBalance({ confirmedTransparentBalance: 1, totalTransparentBalance: 1 }),
      calculateShieldFee,
      handleShieldButton,
      mixnetView: READY_MIXNET,
    });
    await waitFor(() => expect(calculateShieldFee).toHaveBeenCalled());
    const btn = await screen.findByRole("button", { name: "Shield 1 ZEC" });
    await waitFor(() => expect(btn).toBeEnabled());
    fireEvent.click(btn);
    expect(handleShieldButton).toHaveBeenCalled();
  });

  it("does NOT compute shield fee when readOnly is true", () => {
    const calculateShieldFee = jest.fn().mockResolvedValue(0.0001);
    renderDash({ totalBalance: makeBalance({ confirmedTransparentBalance: 1 }), calculateShieldFee, readOnly: true });
    expect(calculateShieldFee).not.toHaveBeenCalled();
    expect(screen.getByText("View-Only · spending disabled")).toBeInTheDocument();
  });

  it("shows pending warning when any value transfer has 0..3 confirmations", () => {
    renderDash({ valueTransfers: [makeVT(1, 1)] });
    expect(screen.getByText(/Some transactions are waiting/)).toBeInTheDocument();
  });

  it("shows fetch error banner", () => {
    renderDash({ fetchError: { command: "info", error: "down" } as any });
    expect(screen.getByText("info: down")).toBeInTheDocument();
  });

  describe("pools drawer", () => {
    it("is closed until asked for", () => {
      renderDash({ totalBalance: makeBalance({ totalIronwoodBalance: 1 }) });
      expect(screen.queryAllByText(/^Spendable/)).toHaveLength(0);
      openPools();
      expect(screen.getAllByText(/^Spendable/).length).toBeGreaterThan(0);
    });

    it("Tests that each pool card gives its total, what is spendable and what is confirming", () => {
      renderDash({
        totalBalance: makeBalance({
          totalIronwoodBalance: 3,
          confirmedIronwoodBalance: 2,
          totalTransparentBalance: 1,
          confirmedTransparentBalance: 1,
        }),
      });
      openPools();
      expect(screen.getByText("Ironwood 75%")).toBeInTheDocument();
      expect(screen.getByText("Transparent 25%")).toBeInTheDocument();
      expect(screen.getByTestId("pool-ironwood-ready")).toHaveTextContent("2 ZEC");
      expect(screen.getByText("Confirming 1 ZEC")).toBeInTheDocument();
      expect(screen.getByText(/^Confirmed/)).toBeInTheDocument();
      expect(screen.getByTestId("pool-transparent-ready")).toHaveTextContent("1 ZEC");
    });

    it("Tests that the legacy pools are left out when they are empty, and shown when they hold funds", () => {
      const { unmount } = renderDash({ totalBalance: makeBalance({ totalIronwoodBalance: 1 }) });
      openPools();
      expect(screen.queryByText(/^Sapling \(legacy\)/)).not.toBeInTheDocument();
      expect(screen.queryByText(/^Orchard \(legacy\)/)).not.toBeInTheDocument();
      unmount();
      renderDash({ totalBalance: makeBalance({ totalIronwoodBalance: 1, totalSaplingBalance: 1 }) });
      openPools();
      expect(screen.getAllByText(/^Sapling \(legacy\)/).length).toBeGreaterThan(0);
    });

    it("leaves out pools whose flag is off", () => {
      renderDash({ orchardPool: false, saplingPool: false, transparentPool: false });
      openPools();
      expect(screen.queryByText("Ironwood")).not.toBeInTheDocument();
      expect(screen.queryByText("Sapling")).not.toBeInTheDocument();
      expect(screen.queryByText("Transparent")).not.toBeInTheDocument();
    });

    it("flags legacy Orchard on the Pools button and offers the migration inside", () => {
      renderDash({
        totalBalance: makeBalance({ totalOrchardBalance: 2 }),
        info: makeInfo({ nu63ActivationHeight: 100, walletHeight: 200, orchardMigratable: 2 }),
      });
      expect(screen.getByTestId("pools-attention")).toBeInTheDocument();
      openPools();
      expect(screen.getByText("Orchard (legacy)")).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Migrate" }));
      expect(mockNavigate).toHaveBeenCalledWith(routes.MIGRATION, { replace: true, state: {} });
    });

    it("offers a simulation before Ironwood activates", () => {
      renderDash({
        totalBalance: makeBalance({ totalOrchardBalance: 2 }),
        info: makeInfo({ nu63ActivationHeight: 500, walletHeight: 200, orchardMigratable: 2 }),
      });
      openPools();
      expect(screen.getByText(/300 blocks to go/)).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Simulate" }));
      expect(mockNavigate).toHaveBeenCalledWith(routes.MIGRATION, { replace: true, state: { simulation: true } });
    });
  });

  describe("sync card", () => {
    const showSync = (verificationProgress: number | null, stopped = false, ranges = mapRanges) =>
      renderDash({
        birthday: 100,
        syncingStatus: { scan_ranges: ranges, stopped } as any,
        verificationProgress,
      });

    it("draws every priority on the map, with its legend", () => {
      const ranges = [
        SyncStatusScanRangePriorityEnum.Scanning,
        SyncStatusScanRangePriorityEnum.RefetchingNullifiers,
        SyncStatusScanRangePriorityEnum.Scanned,
        SyncStatusScanRangePriorityEnum.ScannedWithoutMapping,
        SyncStatusScanRangePriorityEnum.Historic,
        SyncStatusScanRangePriorityEnum.ChainTip,
      ].map((priority, idx) => ({ start_block: 100 + idx * 10, end_block: 110 + idx * 10, priority }));
      showSync(50, false, ranges as any);
      openMap();
      const states = new Set(Array.from(screen.getAllByTitle(/^#/)).map((c) => c.getAttribute("data-state")));
      expect(states).toEqual(new Set(["scanning", "refetching", "scanned", "pending", "low", "high"]));
      for (const label of [
        "Scanned",
        "Scanned (spends pending)",
        "Scanning",
        "Refetching spends",
        "High priority",
        "Low priority",
      ]) {
        expect(screen.getByRole("button", { name: label })).toBeInTheDocument();
      }
    });

    it("draws a priority it does not know as still to scan", () => {
      showSync(50, false, [{ start_block: 100, end_block: 110, priority: "bogus" }] as any);
      openMap();
      expect(screen.getAllByTitle(/^#/)[0]).toHaveAttribute("data-state", "low");
    });

    it("rescans from the card", () => {
      const doRescan = jest.fn();
      renderDash({}, { doRescan });
      fireEvent.click(screen.getByRole("button", { name: "Rescan" }));
      expect(doRescan).toHaveBeenCalled();
    });

    it("opens the map from the sync pill too", () => {
      showSync(42.7);
      fireEvent.click(screen.getByRole("button", { name: /View sync details/ }));
      expect(screen.getByTestId("scan-map")).toBeInTheDocument();
    });

    it("reads as scanning while unfinished", () => {
      showSync(42.7);
      expect(screen.getByTestId("sync-headline")).toHaveTextContent("Scanning · 42.70%");
      expect(screen.getByTestId("sync-headline")).toHaveClass("headlineSyncing");
    });

    // A bare 100, as the sidebar shows the same figure.
    it("reads as synced once complete", () => {
      showSync(100);
      expect(screen.getByTestId("sync-headline")).toHaveTextContent("Synced · 100%");
      expect(screen.getByTestId("sync-headline")).not.toHaveClass("headlineSyncing");
    });

    // Rounding would show a finished figure on a wallet still scanning.
    it("never reports a hundred the wallet has not reached", () => {
      showSync(99.996);
      expect(screen.getByTestId("sync-headline")).toHaveTextContent("Scanning · 99.99%");
    });

    // The figures a stopped session left behind do not get older, and the chain does.
    it("does not call a stopped wallet synced", () => {
      showSync(100, true);
      expect(screen.getByTestId("sync-headline")).toHaveTextContent("Not syncing · last at 100%");
      expect(screen.getByText("● Not syncing")).toBeInTheDocument();
    });

    it("says only that it is syncing before the figure has been fetched", () => {
      showSync(null);
      expect(screen.getByTestId("sync-headline")).toHaveTextContent("Syncing");
      expect(screen.queryByText(/%/)).not.toBeInTheDocument();
    });

    it("counts the blocks the wallet is behind", () => {
      renderDash({ info: makeInfo({ latestBlock: 1_000, walletHeight: 990 }) });
      expect(screen.getByText("10")).toHaveClass("behindSome");
    });
  });

  // The ZEC price is a mixnet-only fetch: with Mixnet Mode off there is no
  // price and never will be, so the blank fiat gets a reason. The states on
  // the way to an answer get nothing.
  describe("the mixnet-only price notice", () => {
    const NOTICE = /ZEC price travels over the Nym mixnet only/;

    it.each(["switched_off", "unattached", "died"] as const)(
      "explains the blank price once the mixnet has settled on %s",
      (mode) => {
        renderDash({ mixnetView: deriveMixnetView({ mode }) });
        expect(screen.getByText(NOTICE)).toBeInTheDocument();
      },
    );

    it("says nothing while the tunnel is still coming up", () => {
      renderDash({ mixnetView: deriveMixnetView({ mode: "bootstrapping" }) });
      expect(screen.queryByText(NOTICE)).not.toBeInTheDocument();
    });

    it("says nothing before the first status read", () => {
      renderDash({ mixnetView: UNKNOWN_MIXNET_VIEW });
      expect(screen.queryByText(NOTICE)).not.toBeInTheDocument();
    });

    it("says nothing when the mixnet is ready and a price can be fetched", () => {
      renderDash({ mixnetView: deriveMixnetView({ mode: "ready" }) });
      expect(screen.queryByText(NOTICE)).not.toBeInTheDocument();
    });
  });
});

// The map used to scale by the server's tip, which is 0 with no connection,
// and vanished while its legend and percentage stayed.
describe("Dashboard scanning map without a connection", () => {
  it("keeps the map, the legend and the percentage", () => {
    renderDash({
      info: makeInfo({ latestBlock: 0 }),
      birthday: 100,
      syncingStatus: {
        scan_ranges: [
          { start_block: 100, end_block: 200, priority: SyncStatusScanRangePriorityEnum.Scanned },
          { start_block: 200, end_block: 300, priority: SyncStatusScanRangePriorityEnum.Scanning },
        ],
      } as any,
      verificationProgress: 100,
    });
    openMap();
    expect(screen.getAllByTitle(/^#/)).toHaveLength(104);
    expect(screen.getByRole("button", { name: "Scanned" })).toBeInTheDocument();
    expect(screen.getByTestId("sync-headline")).toHaveTextContent("Synced · 100%");
  });
});
