import React from "react";
import { fireEvent, screen, within } from "@testing-library/react";
import { render } from "../../test-utils";
import {
  AddressBookEntryClass,
  ValueTransferClass,
  ValueTransferKindEnum,
  ValueTransferStatusEnum,
  ServerChainNameEnum,
} from "../appstate";

jest.mock("../../electronBridge");

// The swap store is read through these hooks. Empty unless a test sets it,
// which is what every test written before swaps expects.
let mockSwapRecords: unknown[] = [];
jest.mock("../../context/ContextSwapService", () => {
  const actual = jest.requireActual("../../context/ContextSwapService");
  const React = jest.requireActual("react");
  const { swapRecordToValueTransfer } = jest.requireActual("../../swap/swapRecordToValueTransfer");
  return {
    ...actual,
    useSwapRecords: () => mockSwapRecords,
    // Memoised like the real hook: a new array every render would feed any
    // effect keyed on the list a change it never had.
    useValueTransfersWithSwaps: (vts: Array<{ time: number }>) =>
      React.useMemo(
        () =>
          ([...vts, ...mockSwapRecords.map(swapRecordToValueTransfer)] as Array<{ time: number }>).sort(
            (x: { time: number }, y: { time: number }) => y.time - x.time,
          ),
        [vts],
      ),
  };
});

jest.mock("../swap/SwapDetailModal", () => ({
  __esModule: true,
  default: ({ record, index, length }: { record: { recordId: string }; index: number; length: number }) => (
    <div>{`Swap detail ${record.recordId} ${index + 1}/${length}`}</div>
  ),
}));

afterEach(() => {
  mockSwapRecords = [];
});

// eslint-disable-next-line @typescript-eslint/no-require-imports
const History = require("./History").default;

const makeVt = (overrides: Partial<ValueTransferClass> = {}): ValueTransferClass =>
  Object.assign(
    new ValueTransferClass(
      ValueTransferKindEnum.sent,
      10,
      0,
      ValueTransferStatusEnum.confirmed,
      "abc123txid",
      1_700_000_000,
      0.5,
      "u1shortaddr",
    ),
    overrides,
  );

const labelled = (label: string, address: string) =>
  new AddressBookEntryClass(label, address, ServerChainNameEnum.mainChainName);

/** The transfer rows, without the month headings. */
const transferRows = () =>
  screen
    .getAllByRole("row")
    .slice(1)
    .filter((row) => within(row).queryAllByRole("cell").length > 1);

/** A kind filter, in the filter group: a row's title can read the same. */
const filterBy = (name: string) =>
  fireEvent.click(within(screen.getByRole("group", { name: "Filter transactions" })).getByRole("button", { name }));

const search = (value: string) =>
  fireEvent.change(screen.getByRole("searchbox", { name: "Search history" }), { target: { value } });

describe("History", () => {
  it("renders the 'History' header", () => {
    render(<History />);
    expect(screen.getByRole("heading", { name: "History" })).toBeInTheDocument();
  });

  it("says there is no activity yet, and leads to Receive", () => {
    render(<History />, { contextOverrides: { valueTransfers: [] } });
    expect(screen.getByText("No activity yet")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Receive" })).toBeInTheDocument();
  });

  it("lists every transfer, under the month it falls in", () => {
    render(<History />, {
      contextOverrides: { valueTransfers: [makeVt({ txid: "tx1" }), makeVt({ txid: "tx2", time: 1_600_000_000 })] },
    });
    expect(transferRows()).toHaveLength(2);
    expect(screen.getByText("November 2023")).toBeInTheDocument();
    expect(screen.getByText("September 2020")).toBeInTheDocument();
  });

  it("names a transfer by its contact", () => {
    render(<History />, {
      contextOverrides: { valueTransfers: [makeVt({ address: "u1dave" })], addressBook: [labelled("Dave", "u1dave")] },
    });
    expect(screen.getByText("Dave")).toBeInTheDocument();
  });

  it("keeps only a contact's first letter while discreet mode is on", () => {
    render(<History />, {
      contextOverrides: {
        valueTransfers: [makeVt({ address: "u1dave" })],
        addressBook: [labelled("Dave", "u1dave")],
        discreet: true,
      },
    });
    expect(screen.getByText("D.....")).toBeInTheDocument();
    expect(screen.queryByText("Dave")).not.toBeInTheDocument();
  });

  it("keeps only an address's first two characters while discreet mode is on", () => {
    render(<History />, {
      contextOverrides: { valueTransfers: [makeVt({ address: "u1stranger" })], discreet: true },
    });
    expect(screen.getByText("u1.....")).toBeInTheDocument();
  });

  // zingolib reports a send to several as one transfer per recipient.
  it("reads a send to several recipients as one send", () => {
    render(<History />, {
      contextOverrides: {
        valueTransfers: [
          makeVt({ txid: "batch", address: "u1a", amount: 1 }),
          makeVt({ txid: "batch", address: "u1b", amount: 2 }),
        ],
      },
    });
    expect(transferRows()).toHaveLength(1);
    expect(screen.getByText("Recipients (2)")).toBeInTheDocument();
    expect(screen.getByText(/−3/)).toBeInTheDocument();
  });

  it("shows 'Load more' past a hundred transfers, with how many remain", () => {
    const vts = Array.from({ length: 150 }, (_, i) => makeVt({ txid: `tx${i}` }));
    render(<History />, { contextOverrides: { valueTransfers: vts } });
    expect(transferRows()).toHaveLength(100);
    fireEvent.click(screen.getByRole("button", { name: "Load more · 50 remaining" }));
    expect(transferRows()).toHaveLength(150);
    expect(screen.queryByRole("button", { name: /Load more/ })).not.toBeInTheDocument();
  });

  it("shows the fetch error banner", () => {
    render(<History />, { contextOverrides: { fetchError: { command: "hist", error: "fail" } as any } });
    expect(screen.getByText("hist: fail")).toBeInTheDocument();
  });

  it("filters by kind", () => {
    render(<History />, {
      contextOverrides: {
        valueTransfers: [
          makeVt({ txid: "sent1" }),
          makeVt({ txid: "recv1", type: ValueTransferKindEnum.received, address: undefined }),
          makeVt({ txid: "shield1", type: ValueTransferKindEnum.shield, address: undefined }),
        ],
      },
    });
    filterBy("Received");
    expect(transferRows()).toHaveLength(1);
    filterBy("Shielding");
    expect(transferRows()).toHaveLength(1);
    expect(screen.getByText("Internal move")).toBeInTheDocument();
  });
});

describe("History — the transfer detail", () => {
  const three = () => ({
    valueTransfers: [
      makeVt({ txid: "tx-new", time: 3000, address: "u1new" }),
      makeVt({ txid: "tx-mid", time: 2000, address: "u1mid" }),
      makeVt({ txid: "tx-old", time: 1000, address: "u1old" }),
    ],
    addressBook: [labelled("New", "u1new"), labelled("Mid", "u1mid"), labelled("Old", "u1old")],
  });

  it("opens beside the list and closes", () => {
    render(<History />, { contextOverrides: three() });
    fireEvent.click(screen.getByText("Mid"));
    const drawer = screen.getByRole("dialog", { name: "Transaction Details" });
    expect(within(drawer).getByText("2 / 3")).toBeInTheDocument();
    expect(within(drawer).getByText("Sent to Mid")).toBeInTheDocument();

    fireEvent.click(within(drawer).getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("steps through the list with its arrows and the keyboard", () => {
    render(<History />, { contextOverrides: three() });
    fireEvent.click(screen.getByText("New"));
    const drawer = () => screen.getByRole("dialog", { name: "Transaction Details" });
    expect(within(drawer()).getByRole("button", { name: "Previous transaction" })).toBeDisabled();

    fireEvent.click(within(drawer()).getByRole("button", { name: "Next transaction" }));
    expect(within(drawer()).getByText("Sent to Mid")).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "ArrowDown" });
    expect(within(drawer()).getByText("Sent to Old")).toBeInTheDocument();
    expect(within(drawer()).getByRole("button", { name: "Next transaction" })).toBeDisabled();
    fireEvent.keyDown(window, { key: "ArrowUp" });
    expect(within(drawer()).getByText("2 / 3")).toBeInTheDocument();
  });

  it("marks the row whose detail is open", () => {
    render(<History />, { contextOverrides: three() });
    fireEvent.click(screen.getByText("Mid"));
    expect(transferRows()[1].className).toMatch(/active/);
  });
});

describe("History grouped by swap", () => {
  const hash = (seed: string) => seed.repeat(32);
  const swapRecord = {
    recordId: "rec-out",
    depositAddress: "t1deposit",
    provider: "FLASHNET",
    direction: "OUTBOUND",
    routeId: "route",
    sellAsset: { swapKitId: "ZEC.ZEC", chain: "ZEC", symbol: "ZEC", ticker: "ZEC", chainId: "zcash", decimals: 8 },
    receiveAsset: { swapKitId: "BTC.BTC", chain: "BTC", symbol: "BTC", ticker: "BTC", chainId: "bitcoin", decimals: 8 },
    sellAmountHumanDecimal: "0.01",
    expectedReceiveAmount: "0.0001",
    minReceiveAmount: "0.00009",
    destinationAddress: "bc1qswap",
    sourceAddress: "t1ephemeral",
    status: "REFUNDED",
    providerData: { kind: "FLASHNET" },
    broadcast: { txId: hash("b2"), allTxIds: [hash("a1"), hash("b2")] },
    observedDepositTxHash: hash("b2"),
    refundInfo: { refundTxHash: hash("c3") },
    fiatValueBasis: { sellUsdUnitPrice: 1, receiveUsdUnitPrice: 1, capturedAt: 0 },
    createdAtMs: 1_000_000,
    updatedAtMs: 1_000_000,
  };
  const context = () => ({
    valueTransfers: [
      makeVt({ txid: hash("a1"), time: 1001, address: "t1hop" }),
      makeVt({ txid: hash("b2"), time: 1100, address: "t1depositaddr" }),
      makeVt({ txid: hash("e5"), time: 5000, address: "u1unrelated" }),
      makeVt({ txid: hash("c3"), time: 9000, address: "t1refund", type: ValueTransferKindEnum.received }),
    ],
    addressBook: [
      labelled("Hop", "t1hop"),
      labelled("Deposit", "t1depositaddr"),
      labelled("Unrelated", "u1unrelated"),
      labelled("Refund", "t1refund"),
    ],
  });
  const order = () => screen.getAllByText(/^(Swap refunded|Hop|Deposit|Unrelated|Refund)$/).map((el) => el.textContent);

  it("offers no switch to a wallet without swaps", () => {
    render(<History />, { contextOverrides: context() });

    expect(screen.queryByRole("switch", { name: "Group swaps" })).not.toBeInTheDocument();
    expect(order()).toEqual(["Refund", "Unrelated", "Deposit", "Hop"]);
  });

  // One line per swap: its deposit, hop and refund are in its detail.
  it("groups by swap by default, a swap's transactions folded into it", () => {
    mockSwapRecords = [swapRecord];
    render(<History />, { contextOverrides: context() });

    expect(screen.getByRole("switch", { name: "Group swaps" })).toHaveAttribute("aria-checked", "true");
    expect(order()).toEqual(["Unrelated", "Swap refunded"]);
  });

  it("lists every transaction in time order when the switch is off", () => {
    mockSwapRecords = [swapRecord];
    render(<History />, { contextOverrides: context() });

    fireEvent.click(screen.getByRole("switch", { name: "Group swaps" }));

    expect(order()).toEqual(["Refund", "Unrelated", "Deposit", "Hop", "Swap refunded"]);
  });

  it("filters to swaps and their transactions", () => {
    mockSwapRecords = [swapRecord];
    render(<History />, { contextOverrides: context() });
    fireEvent.click(screen.getByRole("switch", { name: "Group swaps" }));
    filterBy("Swaps");

    expect(order()).toEqual(["Refund", "Deposit", "Hop", "Swap refunded"]);
  });

  // The grouped row opens a summary that lists its wallet transactions, oldest first.
  it("opens a swap's summary with its wallet transactions", () => {
    mockSwapRecords = [swapRecord];
    render(<History />, { contextOverrides: context() });
    fireEvent.click(screen.getByText("Swap refunded"));

    const drawer = screen.getByRole("dialog", { name: "Transaction Details" });
    expect(within(drawer).getByText("Wallet transactions")).toBeInTheDocument();
    const legs = within(drawer)
      .getAllByRole("button", { name: /^(Sent to yourself|Payment to|Refund)/ })
      .map((el) => el.textContent?.match(/^(Sent to yourself|Payment to Flashnet|Refund)/)?.[0]);
    expect(legs).toEqual(["Sent to yourself", "Payment to Flashnet", "Refund"]);
    expect(screen.queryByText(/^Swap detail/)).not.toBeInTheDocument();
  });

  // Grouped, a swap's transactions have no row of their own: the summary opens them.
  it("opens a wallet transaction from the swap's summary and comes back to it", () => {
    mockSwapRecords = [swapRecord];
    render(<History />, { contextOverrides: context() });
    fireEvent.click(screen.getByText("Swap refunded"));
    fireEvent.click(screen.getByRole("button", { name: /^Refund/ }));

    expect(screen.queryByText("Wallet transactions")).not.toBeInTheDocument();
    expect(screen.getByText("3 / 3")).toBeInTheDocument();
    expect(screen.getByRole("dialog", { name: "Transaction Details" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.getByText("Wallet transactions")).toBeInTheDocument();
  });

  // Its fields are the record's, not zingolib's.
  it("opens the swap's full detail from its summary", () => {
    mockSwapRecords = [swapRecord];
    render(<History />, { contextOverrides: context() });
    fireEvent.click(screen.getByText("Swap refunded"));
    fireEvent.click(screen.getByRole("button", { name: "View swap details" }));

    expect(screen.getByText("Swap detail rec-out 2/2")).toBeInTheDocument();
    expect(screen.queryByRole("dialog", { name: "Transaction Details" })).not.toBeInTheDocument();
  });
});

describe("History — search", () => {
  // The longest list in the wallet: a search reaches all of it, not only the
  // hundred rows loaded.
  it("narrows the rows by address, memo or id", () => {
    const vts = [
      makeVt({ txid: "tx-coffee", address: "u1coffee", memos: ["Factura número 34"] }),
      makeVt({ txid: "tx-rent", address: "u1rent", memos: ["alquiler de marzo"] }),
    ];
    render(<History />, {
      contextOverrides: {
        valueTransfers: vts,
        addressBook: [labelled("Coffee", "u1coffee"), labelled("Rent", "u1rent")],
      },
    });

    search("numero");
    expect(screen.getByText("Coffee")).toBeInTheDocument();
    expect(screen.queryByText("Rent")).not.toBeInTheDocument();

    search("u1rent");
    expect(screen.getByText("Rent")).toBeInTheDocument();
    expect(screen.queryByText("Coffee")).not.toBeInTheDocument();
  });

  // An empty history and a search that found nothing are different facts.
  it("says a search found nothing, not that there are no transactions, and clears it", () => {
    render(<History />, { contextOverrides: { valueTransfers: [makeVt({ txid: "tx1" })] } });
    search("zzz");
    expect(screen.getByText("No transactions found")).toBeInTheDocument();
    expect(screen.queryByText("No activity yet")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Clear search" }));
    expect(transferRows()).toHaveLength(1);
  });

  it("searches past the rows already loaded", () => {
    const vts = [
      ...Array.from({ length: 150 }, (_, i) => makeVt({ txid: `tx${i}` })),
      makeVt({ txid: "tx-oldest", address: "u1oldest", memos: ["the oldest one"], time: 1 }),
    ];
    render(<History />, {
      contextOverrides: { valueTransfers: vts, addressBook: [labelled("Oldest", "u1oldest")] },
    });
    search("oldest");
    expect(screen.getByText("Oldest")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Load more/i })).not.toBeInTheDocument();
  });
});
