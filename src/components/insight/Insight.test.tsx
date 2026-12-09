import React from "react";
import { fireEvent, screen } from "@testing-library/react";
import { render } from "../../test-utils";
import { AddressBookEntryClass, InfoClass, ServerChainNameEnum } from "../appstate";
import routes from "../../constants/routes.json";

jest.mock("../../electronBridge");

const mockNavigate = jest.fn();
jest.mock("react-router-dom", () => ({
  ...jest.requireActual("react-router-dom"),
  useNavigate: () => mockNavigate,
}));

// eslint-disable-next-line @typescript-eslint/no-require-imports
const Insight = require("./Insight").default;
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { native } = require("../../electronBridge");

const install = (sent: object, sends: object, memo: object) => {
  (native.get_total_value_to_address as jest.Mock).mockResolvedValue(JSON.stringify(sent));
  (native.get_total_spends_to_address as jest.Mock).mockResolvedValue(JSON.stringify(sends));
  (native.get_total_memobytes_to_address as jest.Mock).mockResolvedValue(JSON.stringify(memo));
};

const ALICE = "u1alice" + "a".repeat(40);
const BOB = "u1bob" + "b".repeat(40);

const installData = () =>
  install(
    { fee: 20_000, [ALICE]: 150_000_000, [BOB]: 50_000_000 },
    { fee: 5, [ALICE]: 3, [BOB]: 1 },
    { fee: 10, [ALICE]: 0, [BOB]: 120 },
  );

const info = Object.assign(new InfoClass(), { currencyName: "ZEC" });

beforeEach(() => {
  mockNavigate.mockReset();
  (native.get_total_value_to_address as jest.Mock).mockReset();
  (native.get_total_spends_to_address as jest.Mock).mockReset();
  (native.get_total_memobytes_to_address as jest.Mock).mockReset();
});

describe("Insight", () => {
  it("Tests that the loading state shows while the totals load", () => {
    (native.get_total_value_to_address as jest.Mock).mockReturnValue(new Promise(() => {}));
    (native.get_total_spends_to_address as jest.Mock).mockReturnValue(new Promise(() => {}));
    (native.get_total_memobytes_to_address as jest.Mock).mockReturnValue(new Promise(() => {}));
    render(<Insight />);
    expect(screen.getAllByText("Calculating spending summary…").length).toBeGreaterThan(0);
  });

  it("Tests that the empty state shows when nothing was sent", async () => {
    install({}, {}, {});
    render(<Insight />, { contextOverrides: { info } });
    expect(await screen.findByText("No spending data yet")).toBeInTheDocument();
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
  });

  it("Tests that the sent tab lists recipients by amount with the network fees last", async () => {
    installData();
    render(<Insight />, { contextOverrides: { info } });
    const rows = await screen.findAllByRole("listitem");
    expect(rows).toHaveLength(3);
    expect(rows[0]).toHaveTextContent("1.5 ZEC");
    expect(rows[1]).toHaveTextContent("0.5 ZEC");
    expect(rows[2]).toHaveTextContent("Network fees");
    expect(rows[2]).toHaveTextContent("0.0002 ZEC");
    expect(screen.getByText("2 recipients + fees")).toBeInTheDocument();
  });

  it("Tests that the count tab leaves the fees out", async () => {
    installData();
    render(<Insight />, { contextOverrides: { info } });
    fireEvent.click(await screen.findByRole("button", { name: "Number of sends" }));
    const rows = screen.getAllByRole("listitem");
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent("3 sends");
    expect(rows[1]).toHaveTextContent("1 send");
    expect(screen.queryByText("Network fees")).not.toBeInTheDocument();
    expect(screen.getByText("2 recipients")).toBeInTheDocument();
  });

  it("Tests that the memo tab drops recipients without memo bytes", async () => {
    installData();
    render(<Insight />, { contextOverrides: { info } });
    fireEvent.click(await screen.findByRole("button", { name: "Memo bytes" }));
    const rows = screen.getAllByRole("listitem");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toHaveTextContent("120 B");
    expect(rows[0]).toHaveTextContent("100.0%");
  });

  it("Tests that the memo tab says so when no send carried a memo", async () => {
    install({ [ALICE]: 100_000_000 }, { [ALICE]: 1 }, {});
    render(<Insight />, { contextOverrides: { info } });
    fireEvent.click(await screen.findByRole("button", { name: "Memo bytes" }));
    expect(screen.getByText("No data for this metric.")).toBeInTheDocument();
  });

  it("Tests that a recipient in the address book shows by its contact name", async () => {
    const addressBook = [new AddressBookEntryClass("Alice", ALICE)];
    addressBook[0].chain = ServerChainNameEnum.mainChainName;
    installData();
    render(<Insight />, { contextOverrides: { info, addressBook } });
    const rows = await screen.findAllByRole("listitem");
    expect(rows[0]).toHaveTextContent("Alice");
    expect(rows[1]).toHaveTextContent("u1bobbbb…bbbbbbbb");
  });

  it("Tests that hovering a row shows its exact value and share", async () => {
    installData();
    render(<Insight />, { contextOverrides: { info } });
    const rows = await screen.findAllByRole("listitem");
    expect(screen.getByText(/Hover a slice/)).toBeInTheDocument();
    fireEvent.mouseEnter(rows[0]);
    expect(screen.queryByText(/Hover a slice/)).not.toBeInTheDocument();
    expect(screen.getByText("75.0%")).toBeInTheDocument();
    fireEvent.mouseLeave(rows[0]);
    expect(screen.getByText(/Hover a slice/)).toBeInTheDocument();
  });

  it("Tests that discreet mode masks the amounts", async () => {
    installData();
    render(<Insight />, { contextOverrides: { info, discreet: true } });
    const rows = await screen.findAllByRole("listitem");
    expect(rows[0]).not.toHaveTextContent("1.5");
    expect(rows[0]).toHaveTextContent("••••");
  });

  it("Tests that a native error is logged and ends in the empty state", async () => {
    (native.get_total_value_to_address as jest.Mock).mockRejectedValue(new Error("native crash"));
    (native.get_total_spends_to_address as jest.Mock).mockResolvedValue("not-json");
    (native.get_total_memobytes_to_address as jest.Mock).mockResolvedValue("{}");
    const spy = jest.spyOn(console, "error").mockImplementation(() => {});
    render(<Insight />, { contextOverrides: { info } });
    expect(await screen.findByText("No spending data yet")).toBeInTheDocument();
    expect(spy).toHaveBeenCalledTimes(2);
    spy.mockRestore();
  });

  it("Tests that Back to Settings opens the Tools tab", async () => {
    installData();
    render(<Insight />, { contextOverrides: { info } });
    fireEvent.click(await screen.findByRole("button", { name: /Back to Settings/ }));
    expect(mockNavigate).toHaveBeenCalledWith(routes.SETTINGS, { state: { tab: "tools" } });
  });
});
