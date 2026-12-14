import React from "react";
import { fireEvent, screen } from "@testing-library/react";
import { render } from "../../../test-utils";
import PaymentRequestModal from "./PaymentRequestModal";

jest.mock("../../../electronBridge");

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { clipboard } = require("../../../electronBridge");

const UA = "u1requestaddress00000000000000000000";

const renderModal = (props: Partial<React.ComponentProps<typeof PaymentRequestModal>> = {}) =>
  render(
    <PaymentRequestModal
      address={UA}
      allowsMemo={true}
      currencyName="ZEC"
      modalIsOpen={true}
      closeModal={jest.fn()}
      {...props}
    />,
  );

const type = (name: RegExp, value: string) =>
  fireEvent.change(screen.getByRole("textbox", { name }), { target: { value } });

const copyLink = () => fireEvent.click(screen.getByRole("button", { name: "Copy link" }));

beforeEach(() => jest.clearAllMocks());

describe("PaymentRequestModal", () => {
  it("asks for a title, an amount and a memo", () => {
    renderModal();
    expect(screen.getByRole("dialog", { name: "Request payment" })).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Title (optional)" })).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Amount" })).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: /memo/i })).toBeInTheDocument();
  });

  // Close where every dialog keeps it, with the action beside it.
  it("puts Close and Copy link side by side at the bottom, Close first", () => {
    renderModal();
    const names = screen.getAllByRole("button").map((b) => b.textContent);
    expect(names.slice(-2)).toEqual(["Close", "Copy link"]);
  });

  // The request is built as the fields are typed: no Generate step.
  it("shows the QR and copies the whole request link as the fields are typed", () => {
    renderModal();
    type(/amount/i, "1.50");
    type(/memo/i, "Invoice 42");

    expect(screen.getByRole("button", { name: /download qr code/i })).toBeInTheDocument();
    copyLink();
    expect(clipboard.writeText).toHaveBeenCalledWith(`zcash:${UA}?amount=1.5&memo=SW52b2ljZSA0Mg`);
  });

  // The payer's wallet asks for what the request leaves out.
  it("makes a request without an amount", () => {
    renderModal();
    copyLink();
    expect(clipboard.writeText).toHaveBeenCalledWith(`zcash:${UA}`);
  });

  it("makes nothing of an amount it cannot use, and says why", () => {
    renderModal();
    type(/amount/i, "0");

    expect(screen.getByText("The amount must be above zero")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /download qr code/i })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Copy link" })).toBeDisabled();
  });

  // The code must never show a request the fields no longer say.
  it("follows the fields as they change", () => {
    renderModal();
    type(/amount/i, "1");
    type(/amount/i, "2");
    copyLink();
    expect(clipboard.writeText).toHaveBeenCalledWith(`zcash:${UA}?amount=2`);
  });

  it("puts the title in the link as the message", () => {
    renderModal();
    type(/title/i, "Invoice 34");
    type(/amount/i, "2");
    copyLink();
    expect(clipboard.writeText).toHaveBeenCalledWith(`zcash:${UA}?amount=2&message=Invoice%2034`);
  });

  // Short in the box, whole on a click, for a user who wants to check it.
  it("shows the link shortened, and whole on a click", () => {
    renderModal();
    type(/amount/i, "2");
    const box = screen.getByRole("button", { name: "Show the whole link" });
    expect(box).toHaveTextContent(`zcash:u1requestadd...000000000000?amount=2`);

    fireEvent.click(box);
    expect(box).toHaveTextContent(`zcash:${UA}?amount=2`);
    expect(box).toHaveAttribute("aria-expanded", "true");
  });

  it("counts the memo in bytes", () => {
    renderModal();
    type(/memo/i, "✨");
    expect(screen.getByText("3/512")).toBeInTheDocument();
  });

  // ZIP 321 forbids a memo on a transparent address.
  it("offers no memo for a transparent address", () => {
    renderModal({ address: "t1requestaddress", allowsMemo: false });
    const memo = screen.getByRole("textbox", { name: /memo/i });
    expect(memo).toBeDisabled();
    expect(memo).toHaveAttribute("placeholder", "Memos only for Unified or Sapling addresses");

    type(/amount/i, "3");
    copyLink();
    expect(clipboard.writeText).toHaveBeenCalledWith("zcash:t1requestaddress?amount=3");
  });
});
