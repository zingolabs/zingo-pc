import React from "react";
import { fireEvent, screen, within } from "@testing-library/react";
import { render } from "../../test-utils";
import {
  AddressBookEntryClass,
  InfoClass,
  ValueTransferClass,
  ValueTransferKindEnum,
  ValueTransferStatusEnum,
} from "../appstate";
import routes from "../../constants/routes.json";
import Insight from "./Insight";

jest.mock("../../electronBridge");

const mockNavigate = jest.fn();
jest.mock("react-router-dom", () => ({
  ...jest.requireActual("react-router-dom"),
  useNavigate: () => mockNavigate,
}));

const ALICE = "u1alice" + "a".repeat(40);
const BOB = "u1bob" + "b".repeat(40);
const DAY = 24 * 60 * 60;
const now = Date.now() / 1000;

const sent = (address: string, amount: number, daysAgo: number, txid: string, memo = "", fee = 0.0001) =>
  ({
    txid,
    type: ValueTransferKindEnum.sent,
    confirmations: 10,
    blockheight: 1,
    time: now - daysAgo * DAY,
    address,
    amount,
    fee,
    memos: memo ? [memo] : undefined,
    status: ValueTransferStatusEnum.confirmed,
  }) as ValueTransferClass;

const valueTransfers = [
  sent(ALICE, 1, 1, "t1", "hello"),
  sent(ALICE, 0.5, 2, "t2"),
  sent(BOB, 0.5, 3, "t3"),
  sent(BOB, 0.2, 120, "t4"),
];

const info = Object.assign(new InfoClass(), { currencyName: "ZEC" });
const caughtUp = { percentage_total_blocks_scanned: 100, percentage_total_outputs_scanned: 100 };
const base = { info, valueTransfers, syncingStatus: caughtUp };

const rows = () => within(screen.getByRole("list")).getAllByRole("listitem");

beforeAll(() => {
  const div = document.createElement("div");
  div.setAttribute("id", "root");
  document.body.appendChild(div);
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require("react-modal").setAppElement("#root");
});

beforeEach(() => mockNavigate.mockReset());

describe("Insight", () => {
  it("Tests that the loading state shows when nothing is found while the wallet still syncs", () => {
    render(<Insight />, { contextOverrides: { info } });
    expect(screen.getAllByText("Calculating spending summary…").length).toBeGreaterThan(0);
  });

  it("Tests that the empty state shows when the synced wallet never sent", () => {
    render(<Insight />, { contextOverrides: { info, syncingStatus: caughtUp } });
    expect(screen.getByText("No spending data yet")).toBeInTheDocument();
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
  });

  it("Tests that the recipients rank by amount with the network fees last when the metric is the amount", () => {
    render(<Insight />, { contextOverrides: base });
    const list = rows();
    expect(list).toHaveLength(3);
    expect(list[0]).toHaveTextContent("1.5 ZEC");
    expect(list[1]).toHaveTextContent("0.5 ZEC");
    expect(list[2]).toHaveTextContent("Network fees");
    expect(list[2]).toHaveTextContent("0.0003 ZEC");
    expect(screen.getByText("Total sent")).toBeInTheDocument();
    expect(screen.getByText("3 entries", { exact: false })).toBeInTheDocument();
  });

  it("Tests that the fees leave and the rows count sends when the metric is Sends", () => {
    render(<Insight />, { contextOverrides: base });
    fireEvent.click(screen.getByRole("button", { name: "Sends" }));
    const list = rows();
    expect(list).toHaveLength(2);
    expect(list[0]).toHaveTextContent("2 sends");
    expect(list[1]).toHaveTextContent("1 send");
    expect(screen.queryByText("Network fees")).not.toBeInTheDocument();
    expect(screen.getByText("2 recipients")).toBeInTheDocument();
    expect(screen.getByText("Total sends")).toBeInTheDocument();
  });

  it("Tests that a range chip takes older sends in when All is picked", () => {
    render(<Insight />, { contextOverrides: base });
    expect(rows()[1]).toHaveTextContent("0.5 ZEC");
    expect(screen.getByRole("button", { name: "3M" })).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(screen.getByRole("button", { name: "All" }));
    expect(screen.getByRole("button", { name: "All" })).toHaveAttribute("aria-pressed", "true");
    expect(rows()[1]).toHaveTextContent("0.7 ZEC");
  });

  it("Tests that Zoom out shows the whole history when the range is shorter", () => {
    render(<Insight />, { contextOverrides: base });
    fireEvent.click(screen.getByRole("button", { name: "Zoom out" }));
    expect(screen.queryByRole("button", { name: "Zoom out" })).not.toBeInTheDocument();
    expect(rows()[1]).toHaveTextContent("0.7 ZEC");
  });

  it("Tests that a recipient opens its sends, amount and memo bytes when clicked", () => {
    render(<Insight />, { contextOverrides: base });
    const first = rows()[0];
    fireEvent.click(within(first).getAllByRole("button")[0]);
    expect(first).toHaveTextContent("2 sends");
    expect(first).toHaveTextContent("5 B memo");
    expect(screen.getByRole("img", { name: "Where it went · 1.5 ZEC" })).toHaveTextContent(/· 75%/);
    expect(rows()[1].className).toMatch(/rowDimmed/);
    fireEvent.click(screen.getByRole("button", { name: "Clear selection" }));
    expect(first).not.toHaveTextContent("5 B memo");
  });

  it("Tests that a slice of the donut selects its recipient when clicked", () => {
    render(<Insight />, { contextOverrides: base });
    fireEvent.click(screen.getByTestId(`insight-arc-${BOB}`));
    expect(rows()[1]).toHaveTextContent("1 send");
    expect(within(rows()[1]).getAllByRole("button")[0]).toHaveAttribute("aria-expanded", "true");
  });

  it("Tests that a week shows its breakdown and total when hovered", () => {
    render(<Insight />, { contextOverrides: base });
    const weeks = screen.getAllByTestId(/^insight-week-/);
    const newest = weeks[weeks.length - 1];
    fireEvent.mouseEnter(newest);
    const tip = screen.getByTestId("insight-tip");
    expect(tip).toHaveTextContent("Total");
    expect(tip).toHaveTextContent("1.5 ZEC");
    fireEvent.mouseLeave(newest);
    expect(screen.queryByTestId("insight-tip")).not.toBeInTheDocument();
  });

  it("Tests that a contact shows by name and an unsaved address offers to save it when the book holds one of them", () => {
    const addressBook = [new AddressBookEntryClass("Alice", ALICE)];
    render(<Insight />, { contextOverrides: { ...base, addressBook } });
    expect(rows()[0]).toHaveTextContent("Alice");
    expect(within(rows()[0]).queryByRole("button", { name: "Save as contact" })).not.toBeInTheDocument();
    expect(rows()[1]).toHaveTextContent("#");
    fireEvent.click(within(rows()[1]).getByRole("button", { name: "Save as contact" }));
    expect(within(screen.getByRole("dialog")).getByDisplayValue(BOB)).toBeInTheDocument();
  });

  it("Tests that the save dialog files the address as a contact when a name is given", () => {
    const addAddressBookEntry = jest.fn();
    render(<Insight />, { contextOverrides: { ...base, addAddressBookEntry } });
    fireEvent.click(within(rows()[1]).getByRole("button", { name: "Save as contact" }));
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Bob" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(addAddressBookEntry).toHaveBeenCalledWith("Bob", BOB, expect.anything(), expect.anything());
  });

  it("Tests that the amounts and the axis are masked when discreet mode is on", () => {
    render(<Insight />, { contextOverrides: { ...base, discreet: true } });
    expect(rows()[0]).not.toHaveTextContent("1.5");
    expect(rows()[0]).toHaveTextContent("•••• ZEC");
    expect(screen.getByRole("img", { name: /Activity/ })).toHaveTextContent("••••");
  });

  it("Tests that a contact keeps only its first letter when discreet mode is on", () => {
    const addressBook = [new AddressBookEntryClass("Alice", ALICE)];
    render(<Insight />, { contextOverrides: { ...base, addressBook, discreet: true } });
    expect(rows()[0]).toHaveTextContent("A.....");
    expect(rows()[0]).not.toHaveTextContent("Alice");
  });

  it("Tests that the fiat value shows beside each share when the price is known", () => {
    render(<Insight />, { contextOverrides: { ...base, fiat: { currency: "USD", price: 40 } } });
    expect(rows()[0]).toHaveTextContent("USD 60.00");
  });

  it("Tests that Back to Settings opens the Tools tab when clicked", () => {
    render(<Insight />, { contextOverrides: base });
    fireEvent.click(screen.getByRole("button", { name: /Back to Settings/ }));
    expect(mockNavigate).toHaveBeenCalledWith(routes.SETTINGS, { state: { tab: "tools" } });
  });
});
