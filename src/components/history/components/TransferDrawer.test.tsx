import React from "react";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { render } from "../../../test-utils";
import TransferDrawer from "./TransferDrawer";
import {
  UnifiedAddressClass,
  ValueTransferClass,
  ValueTransferKindEnum,
  ValueTransferStatusEnum,
  ValueTransferPoolEnum,
  ServerChainNameEnum,
} from "../../appstate";
import routes from "../../../constants/routes.json";
import { FfiFailure } from "../../../rpc/ffi";

jest.mock("../../../electronBridge");

const mockNavigate = jest.fn();
jest.mock("react-router-dom", () => {
  const actual = jest.requireActual("react-router-dom");
  return {
    ...actual,
    useNavigate: () => mockNavigate,
  };
});

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { native, clipboard } = require("../../../electronBridge");

const makeVt = (overrides: Partial<ValueTransferClass> = {}): ValueTransferClass =>
  Object.assign(
    new ValueTransferClass(
      ValueTransferKindEnum.sent,
      10,
      2_000_000,
      ValueTransferStatusEnum.confirmed,
      "abcdef1234567890abcdef1234567890",
      Math.floor(Date.now() / 1000),
      1.25,
      "u1somerecipient000000000000000000",
    ),
    overrides,
  );

const mainnetWallet = { id: 1, chain_name: ServerChainNameEnum.mainChainName } as any;
const regtestWallet = { id: 1, chain_name: ServerChainNameEnum.regtestChainName } as any;

type Props = React.ComponentProps<typeof TransferDrawer>;

const renderDrawer = (
  vt: ValueTransferClass = makeVt(),
  props: Partial<Props> = {},
  opts?: Parameters<typeof render>[1],
) =>
  render(
    <TransferDrawer
      item={{ key: "k", vt }}
      index={0}
      length={1}
      move={jest.fn()}
      onClose={jest.fn()}
      contactOf={new Map()}
      {...props}
    />,
    opts,
  );

const drawer = () => screen.getByRole("dialog", { name: "Transaction Details" });

beforeEach(() => {
  mockNavigate.mockReset();
  (clipboard.writeText as jest.Mock).mockReset();
  (native.remove_transaction as jest.Mock).mockReset();
  (native.parse_address as jest.Mock).mockReset();
});

describe("TransferDrawer", () => {
  it("heads with what the transfer was, its amount and its state", () => {
    renderDrawer();
    expect(within(drawer()).getByText("Sent")).toBeInTheDocument();
    expect(within(drawer()).getByText("−1.25")).toBeInTheDocument();
    // The count has its own row; the pill only says the state.
    expect(within(drawer()).getByText("Confirmed")).toBeInTheDocument();
    expect(within(drawer()).getByText("10")).toBeInTheDocument();
  });

  it("calls onClose from its close button", () => {
    const onClose = jest.fn();
    renderDrawer(makeVt(), { onClose });
    fireEvent.click(within(drawer()).getByRole("button", { name: "Close" }));
    expect(onClose).toHaveBeenCalled();
  });

  it("copies the TXID and the address from their own buttons", () => {
    const vt = makeVt();
    renderDrawer(vt);
    fireEvent.click(screen.getByRole("button", { name: "Copy TXID" }));
    expect(clipboard.writeText).toHaveBeenCalledWith(vt.txid);
    fireEvent.click(screen.getByRole("button", { name: "Copy address" }));
    expect(clipboard.writeText).toHaveBeenCalledWith(vt.address);
  });

  it("Tests that a send to a contact heads with the contact's name", () => {
    renderDrawer(makeVt(), { contactOf: new Map([["u1somerecipient000000000000000000", "Alice"]]) });
    expect(screen.getByText("Sent to Alice")).toBeInTheDocument();
    expect(screen.getByText("To")).toBeInTheDocument();
  });

  const openWallet = { id: 1, alias: "Main", chain_name: ServerChainNameEnum.mainChainName } as any;
  const savings = {
    id: 2,
    alias: "Savings",
    chain_name: ServerChainNameEnum.mainChainName,
    savedAddress: "u1somerecipient000000000000000000",
  } as any;
  const withWallets = { contextOverrides: { currentWallet: openWallet, wallets: [openWallet, savings] } };

  it("Tests that a send to another of the user's wallets heads with its name, tagged Other wallet, with no contact save", () => {
    renderDrawer(makeVt(), {}, withWallets);
    expect(screen.getByText("Sent to Savings")).toBeInTheDocument();
    expect(screen.getByText("Other wallet")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /save.*contact/i })).not.toBeInTheDocument();
  });

  it("Tests that a send to a contact that is also another wallet names both", () => {
    renderDrawer(makeVt(), { contactOf: new Map([["u1somerecipient000000000000000000", "Alice"]]) }, withWallets);
    expect(screen.getByText("Sent to Alice")).toBeInTheDocument();
    expect(screen.getByText("Wallet · Savings")).toBeInTheDocument();
  });

  it("Tests that a send shows the address type when zingolib parses its address.", async () => {
    (native.parse_address as jest.Mock).mockResolvedValue(
      JSON.stringify({
        status: "success",
        address_kind: "unified",
        chain_name: "main",
        receivers_available: ["transparent"],
        transparent_receiver: "pq_p2sh",
      }),
    );
    renderDrawer(makeVt());
    expect(await screen.findByText("Post-quantum transparent")).toBeInTheDocument();
    expect(screen.getByText("Address type")).toBeInTheDocument();
  });

  it("Tests that the explorer is offered in the footer on mainnet and not on regtest or for a failed transfer", () => {
    const { unmount } = renderDrawer(makeVt(), {}, { contextOverrides: { currentWallet: regtestWallet } });
    expect(screen.queryByRole("button", { name: "View in block explorer" })).not.toBeInTheDocument();
    unmount();
    const view = renderDrawer(makeVt(), {}, { contextOverrides: { currentWallet: mainnetWallet } });
    expect(screen.getByRole("button", { name: "View in block explorer" })).toBeInTheDocument();
    view.unmount();
    renderDrawer(
      makeVt({ status: ValueTransferStatusEnum.failed, confirmations: 0 }),
      {},
      {
        contextOverrides: { currentWallet: mainnetWallet },
      },
    );
    expect(screen.queryByRole("button", { name: "View in block explorer" })).not.toBeInTheDocument();
  });

  it("Tests that the OP_RETURN text shows under its own label when the transaction carries one", () => {
    renderDrawer(makeVt({ opReturnData: ["OUT:ABCDEF"] }));
    expect(screen.getByText("OP_RETURN")).toBeInTheDocument();
    expect(screen.getByText("OUT:ABCDEF")).toBeInTheDocument();
  });

  it("Tests that no OP_RETURN label shows when the transaction carries none", () => {
    renderDrawer();
    expect(screen.queryByText("OP_RETURN")).not.toBeInTheDocument();
  });

  it("shows the pools, source → destination", () => {
    renderDrawer(
      makeVt({
        poolsSentFrom: [ValueTransferPoolEnum.orchard, ValueTransferPoolEnum.sapling],
        poolsReceived: [ValueTransferPoolEnum.ironwood],
      }),
    );
    expect(screen.getByText("Pool")).toBeInTheDocument();
    expect(
      screen.getByText((_, el) => el?.tagName === "DD" && el.textContent === "Orchard, Sapling (legacy) → Ironwood"),
    ).toBeInTheDocument();
  });

  it("shows the memo, and who to reply to", () => {
    const own = new UnifiedAddressClass(0, 0, "u1mine", true, true, false);
    renderDrawer(
      makeVt({ memos: ["hello there\nReply to: \nu1mine"] }),
      {},
      {
        contextOverrides: { addressesUnified: [own] },
      },
    );
    expect(screen.getByText(/hello there/)).toBeInTheDocument();
    expect(screen.getByText("Reply to · This wallet's address")).toBeInTheDocument();
  });

  it("lists the recipients of a send to several", () => {
    const a = makeVt({ address: "u1a", amount: 1 });
    const b = makeVt({ address: "u1b", amount: 2 });
    render(
      <TransferDrawer
        item={{ key: "k", vt: a, recipients: [a, b] }}
        index={0}
        length={1}
        move={jest.fn()}
        onClose={jest.fn()}
        contactOf={new Map([["u1b", "Bob"]])}
      />,
    );
    expect(screen.getByText("Recipients (2)")).toBeInTheDocument();
    expect(screen.getByText("Bob")).toBeInTheDocument();
    expect(within(drawer()).getByText("−3")).toBeInTheDocument();
  });

  it("Tests that a recipient row opens that recipient, with its full address, and steps back to the list", () => {
    const onClose = jest.fn();
    const a = makeVt({ address: "u1aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", amount: 1, memos: ["for a"] });
    const b = makeVt({ address: "u1bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb", amount: 2, memos: [] });
    render(
      <TransferDrawer
        item={{ key: "k", vt: a, recipients: [a, b] }}
        index={0}
        length={1}
        move={jest.fn()}
        onClose={onClose}
        contactOf={new Map([["u1bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb", "Bob"]])}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /^Bob/ }));
    expect(screen.getByText("Sent to Bob")).toBeInTheDocument();
    expect(screen.getByText("2 / 2")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Previous transaction" }));
    expect(screen.getByText("Recipient #1")).toBeInTheDocument();
    expect(screen.getByText("u1aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa")).toBeInTheDocument();
    expect(screen.getByText("for a")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save contact" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "← Back to recipients (2)" }));
    expect(screen.getByText("Recipients (2)")).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
  });
});

describe("TransferDrawer — actions", () => {
  // Named in place, as every other screen saves a contact.
  it("saves a contact without leaving the detail", async () => {
    const vt = makeVt({ address: "u1noLabel" });
    const addAddressBookEntry = jest.fn();
    renderDrawer(vt, {}, { contextOverrides: { addAddressBookEntry, currentWallet: mainnetWallet } });
    fireEvent.click(screen.getByRole("button", { name: "Save contact" }));
    fireEvent.change(await screen.findByRole("textbox", { name: /name/i }), { target: { value: "Bob" } });
    fireEvent.click(screen.getByRole("button", { name: /^save$/i }));

    expect(addAddressBookEntry).toHaveBeenCalledWith("Bob", "u1noLabel", ServerChainNameEnum.mainChainName, "ZEC");
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it("offers no 'Save contact' for an address already saved", () => {
    renderDrawer(makeVt(), { contactOf: new Map([["u1somerecipient000000000000000000", "Alice"]]) });
    expect(screen.queryByRole("button", { name: /save.*contact/i })).not.toBeInTheDocument();
  });

  it("sends more to the same address", () => {
    const setSendTo = jest.fn();
    const onClose = jest.fn();
    renderDrawer(
      makeVt(),
      { onClose, contactOf: new Map([["u1somerecipient000000000000000000", "Alice"]]) },
      { contextOverrides: { setSendTo } },
    );
    expect(screen.queryByRole("button", { name: /save.*contact/i })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Send more" }));
    expect(setSendTo).toHaveBeenCalled();
    expect(onClose).toHaveBeenCalled();
    expect(mockNavigate).toHaveBeenCalledWith(routes.SEND);
  });

  it("Tests that Save contact takes the slot while the address is not saved, and Send more does not show", () => {
    renderDrawer(makeVt());
    expect(screen.getByRole("button", { name: "Save contact" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Send more" })).not.toBeInTheDocument();
  });

  it("Tests that a failed send goes back to Send with its address, amount and memo when Try again is pressed", () => {
    const setSendTo = jest.fn();
    renderDrawer(
      makeVt({ status: ValueTransferStatusEnum.failed, confirmations: 0, memos: ["lunch"] }),
      {},
      {
        contextOverrides: { setSendTo },
      },
    );
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(setSendTo).toHaveBeenCalledWith(
      expect.objectContaining({ address: "u1somerecipient000000000000000000", amount: 1.25, memoString: "lunch" }),
    );
    expect(mockNavigate).toHaveBeenCalledWith(routes.SEND);
  });

  it("offers no 'Send more' to a view-only wallet", () => {
    renderDrawer(makeVt(), {}, { contextOverrides: { readOnly: true } });
    expect(screen.queryByRole("button", { name: "Send more" })).not.toBeInTheDocument();
  });

  it("steps with its arrows and the keyboard", () => {
    const move = jest.fn();
    renderDrawer(makeVt(), { index: 1, length: 3, move });
    fireEvent.click(screen.getByRole("button", { name: "Previous transaction" }));
    fireEvent.click(screen.getByRole("button", { name: "Next transaction" }));
    fireEvent.keyDown(window, { key: "ArrowDown" });
    expect(move.mock.calls).toEqual([[-1], [1], [1]]);
    expect(screen.getByText("2 / 3")).toBeInTheDocument();
  });

  it("does not step off either end of the list", () => {
    renderDrawer(makeVt(), { index: 0, length: 1 });
    expect(screen.getByRole("button", { name: "Previous transaction" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Next transaction" })).toBeDisabled();
  });
});

describe("TransferDrawer — on its way", () => {
  it("Tests that a transfer in the mempool says so in its one pill, with no list of steps", () => {
    renderDrawer(makeVt({ confirmations: 0, status: ValueTransferStatusEnum.mempool }));
    expect(within(drawer()).getByText("In mempool")).toBeInTheDocument();
    expect(screen.queryByText("Transmitted")).not.toBeInTheDocument();
  });

  it("Tests that the pill counts the confirmations, never Confirmed, while under the minimum", () => {
    renderDrawer(makeVt({ confirmations: 1, status: ValueTransferStatusEnum.confirmed }));
    expect(screen.getByText("Confirming 1 of 3")).toBeInTheDocument();
    expect(screen.queryByText("Confirmed")).not.toBeInTheDocument();
  });

  it("Tests that the pill says Confirmed once past the minimum", () => {
    renderDrawer();
    expect(screen.getByText("Confirmed")).toBeInTheDocument();
  });
});

describe("TransferDrawer — removing a failed transaction", () => {
  const failed = () => makeVt({ confirmations: 0, status: ValueTransferStatusEnum.failed });

  it("asks first, and removes it on confirmation", async () => {
    (native.remove_transaction as jest.Mock).mockResolvedValue(JSON.stringify({ status: "Success" }));
    const onClose = jest.fn();
    const vt = failed();
    renderDrawer(vt, { onClose });
    expect(screen.getByText(/The network rejected this transaction/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    expect(screen.getByText("Remove this transaction from history?")).toBeInTheDocument();
    expect(native.remove_transaction).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(native.remove_transaction).toHaveBeenCalledWith(vt.txid);
  });

  it("can be cancelled", () => {
    renderDrawer(failed());
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByText("Remove this transaction from history?")).not.toBeInTheDocument();
  });

  it("says why when zingolib refuses", async () => {
    (native.remove_transaction as jest.Mock).mockRejectedValue(
      new FfiFailure({ code: "Wallet", message: "not allowed" }),
    );
    const consoleErrorSpy = jest.spyOn(console, "error").mockImplementation(() => {});
    const onClose = jest.fn();
    renderDrawer(failed(), { onClose });
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));

    expect(await screen.findByText("not allowed")).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
    consoleErrorSpy.mockRestore();
  });

  it("says why when the call throws", async () => {
    (native.remove_transaction as jest.Mock).mockRejectedValue(new Error("boom"));
    const consoleErrorSpy = jest.spyOn(console, "error").mockImplementation(() => {});
    renderDrawer(failed());
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("boom");
    consoleErrorSpy.mockRestore();
  });

  it("offers no Remove on a transfer that did not fail", () => {
    renderDrawer();
    expect(screen.queryByRole("button", { name: "Remove" })).not.toBeInTheDocument();
  });
});
