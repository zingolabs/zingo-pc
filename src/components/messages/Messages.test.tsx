import React from "react";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { render } from "../../test-utils";
import {
  AddressBookEntryClass,
  ValueTransferClass,
  ValueTransferKindEnum,
  ValueTransferStatusEnum,
  ServerChainNameEnum,
} from "../appstate";
import { _clearReverseNamesForTests } from "../../utils/reverseNames";

jest.mock("../../electronBridge");

let mockNamesOn = false;
jest.mock("../../utils/useNameProfiles", () => ({
  useNameProfiles: () => ({ enabled: mockNamesOn, setEnabled: jest.fn() }),
}));

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { ipcRenderer } = require("../../electronBridge");

// Stub the transfer detail — it's tested independently.
jest.mock("../history/components/TransferDrawer", () => ({
  __esModule: true,
  default: jest.fn(() => <div data-testid="vt-modal-open" />),
}));

// eslint-disable-next-line @typescript-eslint/no-require-imports
const Messages = require("./Messages").default;
// eslint-disable-next-line @typescript-eslint/no-require-imports
const VtModalMock = require("../history/components/TransferDrawer").default as jest.Mock;

beforeEach(() => {
  VtModalMock.mockImplementation(() => <div data-testid="vt-modal-open" />);
});

const makeVt = (overrides: Partial<ValueTransferClass> = {}): ValueTransferClass =>
  Object.assign(
    new ValueTransferClass(
      ValueTransferKindEnum.received,
      10,
      0,
      ValueTransferStatusEnum.confirmed,
      "abc123txid",
      1_700_000_000,
      0.5,
      "u1shortaddr",
    ),
    { memos: ["Hello, world!"], ...overrides },
  );

describe("Messages", () => {
  it("renders without crashing", () => {
    render(<Messages />);
  });

  it("Tests that the feed says there are no memos when the wallet has none.", () => {
    render(<Messages />);
    expect(screen.getByText("No encrypted memos yet")).toBeInTheDocument();
  });

  it("renders a message bubble for each message with memos", () => {
    const vts = [makeVt({ txid: "tx1" }), makeVt({ txid: "tx2" })];
    render(<Messages />, { contextOverrides: { messages: vts } });
    // Both bubbles render — the memo is "Hello, world!"
    expect(screen.getAllByText("Hello, world!")).toHaveLength(2);
  });

  it("filters out messages with no memo content", () => {
    const valid = makeVt({ txid: "tx1", memos: ["Yo"] });
    const empty = makeVt({ txid: "tx2", memos: [] });
    render(<Messages />, { contextOverrides: { messages: [valid, empty] } });
    expect(screen.getAllByText("Yo")).toHaveLength(1);
  });

  it("opens the modal when a message bubble is clicked", async () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const VtModalMock = require("../history/components/TransferDrawer").default as jest.Mock;
    const vt = makeVt({ txid: "tx1" });
    render(<Messages />, { contextOverrides: { messages: [vt] } });
    fireEvent.click(screen.getByRole("button", { name: /Hello, world!/ }));
    await waitFor(() => {
      const lastProps = VtModalMock.mock.calls[VtModalMock.mock.calls.length - 1][0] as {
        item: { vt: { txid: string } };
      };
      expect(lastProps.item.vt.txid).toBe("tx1");
    });
  });

  it("hides 'Load more' when there are <= 100 messages", () => {
    const vts = Array.from({ length: 50 }, (_, i) => makeVt({ txid: `tx${i}` }));
    render(<Messages />, { contextOverrides: { messages: vts } });
    expect(screen.queryByRole("button", { name: /Load more/i })).not.toBeInTheDocument();
  });

  it("shows 'Load more' when there are more than 100 messages, and clicking increments", async () => {
    const vts = Array.from({ length: 150 }, (_, i) => makeVt({ txid: `tx${i}` }));
    render(<Messages />, { contextOverrides: { messages: vts } });
    const btn = await screen.findByRole("button", { name: /Load more/i });
    fireEvent.click(btn);
    // After clicking, all 150 are shown so Load more should disappear.
    await waitFor(() => {
      expect(screen.queryByRole("button", { name: /Load more/i })).not.toBeInTheDocument();
    });
  });

  it("shows fetch error banner", () => {
    render(<Messages />, {
      contextOverrides: { fetchError: { command: "msg", error: "fail" } as any },
    });
    expect(screen.getByText("msg: fail")).toBeInTheDocument();
  });

  it("builds the address book map for label lookup", () => {
    const vt = makeVt({ address: "u1known", type: ValueTransferKindEnum.sent });
    const ab = new AddressBookEntryClass("BobLabel", "u1known", ServerChainNameEnum.mainChainName);
    render(<Messages />, {
      contextOverrides: { messages: [vt], addressBook: [ab] },
    });
    expect(screen.getByText("To: BobLabel")).toBeInTheDocument();
  });

  it("closes the detail via its onClose callback", async () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const VtModalMock = require("../history/components/TransferDrawer").default as jest.Mock;
    const vt = makeVt({ txid: "tx1" });
    render(<Messages />, { contextOverrides: { messages: [vt] } });
    fireEvent.click(screen.getByRole("button", { name: /Hello, world!/ }));
    expect(await screen.findByTestId("vt-modal-open")).toBeInTheDocument();
    const props = VtModalMock.mock.calls[VtModalMock.mock.calls.length - 1][0] as { onClose: () => void };
    await act(async () => {
      props.onClose();
    });
    // After onClose, Messages unmounts the detail — so the stub disappears.
    await waitFor(() => expect(screen.queryByTestId("vt-modal-open")).not.toBeInTheDocument());
  });
});

describe("Messages — search", () => {
  const vts = [
    makeVt({ txid: "tx1", memos: ["Factura número 34"] }),
    makeVt({ txid: "tx2", memos: ["See you tomorrow"] }),
  ];

  it("narrows the messages by their text, ignoring accents", () => {
    render(<Messages />, { contextOverrides: { messages: vts } });
    fireEvent.change(screen.getByRole("searchbox", { name: "Search messages" }), { target: { value: "numero" } });
    expect(screen.getByText("Factura número 34")).toBeInTheDocument();
    expect(screen.queryByText("See you tomorrow")).not.toBeInTheDocument();
  });

  it("says so when nothing matches", () => {
    render(<Messages />, { contextOverrides: { messages: vts } });
    fireEvent.change(screen.getByRole("searchbox", { name: "Search messages" }), { target: { value: "zzz" } });
    expect(screen.getByText("No messages match that")).toBeInTheDocument();
  });

  // A search looks through every message, not only the loaded hundred.
  it("searches beyond the messages loaded so far", () => {
    const many = [
      makeVt({ txid: "old", memos: ["the oldest one"], time: 1_600_000_000 }),
      ...Array.from({ length: 150 }, (_, i) => makeVt({ txid: `tx${i}` })),
    ];
    render(<Messages />, { contextOverrides: { messages: many } });
    expect(screen.queryByText("the oldest one")).not.toBeInTheDocument();
    fireEvent.change(screen.getByRole("searchbox", { name: "Search messages" }), { target: { value: "oldest" } });
    expect(screen.getByText("the oldest one")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /load more/i })).not.toBeInTheDocument();
  });
});

describe("Messages — feed", () => {
  it("Tests that the newest memo comes first, under its month.", () => {
    render(<Messages />, {
      contextOverrides: {
        messages: [
          makeVt({ txid: "a", memos: ["older"], time: 1_700_000_000 }),
          makeVt({ txid: "b", memos: ["newer"], time: 1_705_000_000 }),
        ],
      },
    });
    const cards = screen.getAllByRole("button", { name: /older|newer/ });
    expect(cards[0]).toHaveTextContent("newer");
    expect(screen.getByText("January 2024")).toBeInTheDocument();
    expect(screen.getByText("2 memos")).toBeInTheDocument();
  });

  it("Tests that the filter keeps only the memos received or sent when chosen.", () => {
    render(<Messages />, {
      contextOverrides: {
        messages: [
          makeVt({ txid: "in", memos: ["came in"] }),
          makeVt({ txid: "out", memos: ["went out"], type: ValueTransferKindEnum.sent }),
        ],
      },
    });
    fireEvent.click(screen.getByRole("button", { name: "Sent" }));
    expect(screen.getByText("went out")).toBeInTheDocument();
    expect(screen.queryByText("came in")).not.toBeInTheDocument();
    expect(screen.getByText("1 memo")).toBeInTheDocument();
  });

  it("Tests that copying the memo does not open the transfer when pressed.", () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const VtModalMock = require("../history/components/TransferDrawer").default as jest.Mock;
    VtModalMock.mockClear();
    render(<Messages />, { contextOverrides: { messages: [makeVt()] } });
    fireEvent.click(screen.getByRole("button", { name: "Copy memo" }));
    expect(VtModalMock).not.toHaveBeenCalled();
    expect(screen.getByRole("status")).toHaveTextContent("Memo copied to Clipboard");
  });

  it("Tests that a failed memo says so.", () => {
    render(<Messages />, {
      contextOverrides: { messages: [makeVt({ status: ValueTransferStatusEnum.failed, confirmations: 0 })] },
    });
    expect(screen.getByText("Failed")).toBeInTheDocument();
  });
});

describe("Messages — names from the network", () => {
  const sent = ValueTransferKindEnum.sent;
  const contextOverrides = {
    currentWallet: { id: 1, chain_name: ServerChainNameEnum.mainChainName } as any,
    messages: [
      makeVt({ txid: "tx-maria", address: "u1maria", type: sent, memos: ["Rent"] }),
      makeVt({ txid: "tx-pedro", address: "u1pedro", type: sent, memos: ["Lunch"] }),
      makeVt({ txid: "tx-in", address: "u1own", memos: ["Thanks"] }),
    ],
    addressBook: [new AddressBookEntryClass("Pedro from work", "u1pedro", ServerChainNameEnum.mainChainName)],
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
  });

  it("Tests that a memo to someone who is not a contact is named, and found by that name.", async () => {
    mockNamesOn = true;
    render(<Messages />, { contextOverrides });
    expect(await screen.findByText("To: maria.zec")).toBeInTheDocument();
    expect(screen.getByText("To: Pedro from work")).toBeInTheDocument();
    expect(ipcRenderer.invoke.mock.calls.filter(([c]: string[]) => c === "zns:reverse")).toEqual([
      ["zns:reverse", "u1maria", ServerChainNameEnum.mainChainName],
    ]);

    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "maria.zec" } });
    expect(screen.getByText("Rent")).toBeInTheDocument();
    expect(screen.queryByText("Lunch")).not.toBeInTheDocument();
  });

  it("Tests that nothing is asked while the setting is off.", () => {
    render(<Messages />, { contextOverrides });
    expect(ipcRenderer.invoke).not.toHaveBeenCalled();
  });
});
