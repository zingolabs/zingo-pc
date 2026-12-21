import React from "react";
import { fireEvent, screen } from "@testing-library/react";
import { render } from "../../../test-utils";
import TransferRow, { type TransferItem } from "./TransferRow";
import { ValueTransferClass, ValueTransferKindEnum, ValueTransferStatusEnum } from "../../appstate";

jest.mock("../../../electronBridge");

const makeVt = (overrides: Partial<ValueTransferClass> = {}): ValueTransferClass =>
  Object.assign(
    new ValueTransferClass(
      ValueTransferKindEnum.sent,
      10,
      0,
      ValueTransferStatusEnum.confirmed,
      "abcdef1234567890abcdef1234567890",
      1_700_000_000,
      1.25,
      "u1somerecipient000000000000000000",
    ),
    overrides,
  );

const renderRow = (
  vt: ValueTransferClass,
  props: Partial<React.ComponentProps<typeof TransferRow>> = {},
  opts?: Parameters<typeof render>[1],
) => {
  const item: TransferItem = { key: "k", vt };
  return render(
    <table>
      <tbody>
        <TransferRow item={item} {...props} />
      </tbody>
    </table>,
    opts,
  );
};

const zecInfo = { currencyName: "ZEC" } as any;
const usd = { currency: "USD", price: 30 } as any;

describe("TransferRow", () => {
  it("shows the shortened address, or the contact's name", () => {
    const { unmount } = renderRow(makeVt());
    expect(screen.getByText("u1somere…00000000")).toBeInTheDocument();
    unmount();
    renderRow(makeVt(), { contact: "Alice" });
    expect(screen.getByText("Alice")).toBeInTheDocument();
  });

  it("falls back to the shortened txid without an address", () => {
    renderRow(makeVt({ address: undefined }));
    expect(screen.getByText("abcdef12…34567890")).toBeInTheDocument();
  });

  it("opens the detail from anywhere on the row, and from its title", () => {
    const onOpen = jest.fn();
    renderRow(makeVt(), { onOpen });
    fireEvent.click(screen.getByText("u1somere…00000000"));
    fireEvent.click(screen.getByRole("button", { name: "Sent" }));
    expect(onOpen).toHaveBeenCalledTimes(2);
  });

  it.each([
    [ValueTransferStatusEnum.failed, "● Failed"],
    [ValueTransferStatusEnum.mempool, "● In mempool"],
    [ValueTransferStatusEnum.calculated, "● Calculated"],
    [ValueTransferStatusEnum.transmitted, "● Transmitted"],
    [ValueTransferStatusEnum.confirmed, "● Confirmed"],
  ])("says the status %s", (status, text) => {
    renderRow(makeVt({ status }));
    expect(screen.getByText(text)).toBeInTheDocument();
  });

  it("marks a transfer carrying a memo", () => {
    renderRow(makeVt({ memos: ["hi"] }));
    expect(screen.getByRole("img", { name: "Memo" })).toBeInTheDocument();
    expect(screen.queryByText(/· Memo/)).not.toBeInTheDocument();
  });

  it("shows the USD value at the time of the transfer, and nothing where no price was kept", () => {
    const { unmount } = renderRow(makeVt({ zec_price: 40 }), {}, { contextOverrides: { info: zecInfo, fiat: usd } });
    expect(screen.getByText("USD 50.00")).toBeInTheDocument();
    unmount();
    renderRow(makeVt({ zec_price: 0 }), {}, { contextOverrides: { info: zecInfo, fiat: usd } });
    expect(screen.queryByText(/USD/)).not.toBeInTheDocument();
  });

  it("Tests that a sent row with 0 ZEC reads Memo sent with its amount, unsigned", () => {
    renderRow(makeVt({ amount: 0, memos: ["=:ETH.ETH:0xabc"] }), {}, { contextOverrides: { info: zecInfo } });
    expect(screen.getByText("Memo sent")).toBeInTheDocument();
    expect(screen.getByText("0 ZEC")).toBeInTheDocument();
  });
});

describe("TransferRow — a swap", () => {
  const swapVt = (provider?: string) =>
    makeVt({
      type: ValueTransferKindEnum.swap,
      swapProvider: provider,
      swapStatus: "COMPLETED",
      swapAssetTicker: "BTC",
      address: "bc1qdest",
    });

  it("shows the logo and the name of the provider that ran it", () => {
    renderRow(swapVt("NEAR"));
    expect(screen.getByTestId("provider-icon")).toBeInTheDocument();
    expect(screen.getByText("NEAR")).toBeInTheDocument();
    expect(screen.getByText("Swapped")).toBeInTheDocument();
  });

  it("shows no logo for a provider without one", () => {
    renderRow(swapVt(undefined));
    expect(screen.queryByTestId("provider-icon")).not.toBeInTheDocument();
  });

  it("shows no logo on a row that is not a swap", () => {
    renderRow(makeVt());
    expect(screen.queryByTestId("provider-icon")).not.toBeInTheDocument();
  });

  it("counts in the asset it traded", () => {
    renderRow(swapVt("NEAR"));
    expect(screen.getByText("1.25 BTC")).toBeInTheDocument();
  });
});
