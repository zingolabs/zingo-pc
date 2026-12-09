import React from "react";
import { render, screen, fireEvent, waitFor } from "../../../test-utils";
import PayURIModal from "./PayURIModal";

const baseProps = {
  isOpen: true,
  initialValue: "",
  onClose: jest.fn(),
  onSubmit: jest.fn(async () => ""),
};

beforeEach(() => jest.clearAllMocks());

describe("PayURIModal", () => {
  it("Tests that it says what to paste and where it goes", () => {
    render(<PayURIModal {...baseProps} />);
    expect(screen.getByRole("heading", { name: "Pay URI (ZIP-321)" })).toBeInTheDocument();
    expect(screen.getByText(/links open directly in Send/)).toBeInTheDocument();
    expect(screen.getByLabelText("Payment URI or address")).toBeInTheDocument();
  });

  it("Tests that the field starts with the value it was opened with", () => {
    render(<PayURIModal {...baseProps} initialValue="zcash:t1abc" />);
    expect(screen.getByLabelText("Payment URI or address")).toHaveValue("zcash:t1abc");
  });

  it("Tests that an empty field is refused in place", () => {
    render(<PayURIModal {...baseProps} />);
    fireEvent.click(screen.getByRole("button", { name: /Open in Send/ }));
    expect(screen.getByText("Paste a zcash: URI or Zcash address first.")).toBeInTheDocument();
    expect(baseProps.onSubmit).not.toHaveBeenCalled();
  });

  it("Tests that a request that loads closes the dialog", async () => {
    render(<PayURIModal {...baseProps} />);
    fireEvent.change(screen.getByLabelText("Payment URI or address"), { target: { value: " zcash:t1abc " } });
    fireEvent.click(screen.getByRole("button", { name: /Open in Send/ }));
    await waitFor(() => expect(baseProps.onClose).toHaveBeenCalledTimes(1));
    expect(baseProps.onSubmit).toHaveBeenCalledWith("zcash:t1abc");
  });

  it("Tests that a bad request stays open and says why", async () => {
    const onSubmit = jest.fn(async () => "Error: wrong network");
    render(<PayURIModal {...baseProps} onSubmit={onSubmit} />);
    fireEvent.change(screen.getByLabelText("Payment URI or address"), { target: { value: "zcash:utest1x" } });
    fireEvent.click(screen.getByRole("button", { name: /Open in Send/ }));
    expect(await screen.findByText("Error: wrong network")).toBeInTheDocument();
    expect(baseProps.onClose).not.toHaveBeenCalled();
  });

  it("Tests that Cancel closes it", () => {
    render(<PayURIModal {...baseProps} />);
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(baseProps.onClose).toHaveBeenCalledTimes(1);
  });

  it("Tests that a view-only wallet is told it cannot pay, with no field", () => {
    render(<PayURIModal {...baseProps} />, {
      contextOverrides: { readOnly: true, currentWallet: { alias: "Watcher" } as never },
    });
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    expect(screen.getByText(/Watcher is a view-only wallet/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Got it" }));
    expect(baseProps.onClose).toHaveBeenCalledTimes(1);
  });
});
