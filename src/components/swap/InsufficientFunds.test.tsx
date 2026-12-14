import React from "react";
import { fireEvent, render, screen } from "../../test-utils";
import InsufficientFunds from "./InsufficientFunds";

jest.mock("../../electronBridge");

describe("InsufficientFunds", () => {
  it("Tests that it offers the largest amount that can be swapped, truncated to the zatoshi", () => {
    const onReduce = jest.fn();
    const closeModal = jest.fn();
    render(
      <InsufficientFunds
        spendable={1}
        maxSpendableForSwap={0.123456789}
        modalIsOpen
        closeModal={closeModal}
        onReduce={onReduce}
      />,
    );

    expect(screen.getByText(/less this route's fees/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Reduce to 0.12345678 ZEC" }));
    expect(onReduce).toHaveBeenCalledWith("0.12345678");
    expect(closeModal).toHaveBeenCalled();
  });

  it("Tests that with nothing left to swap it offers no amount", () => {
    render(
      <InsufficientFunds
        spendable={0}
        maxSpendableForSwap={0}
        modalIsOpen
        closeModal={jest.fn()}
        onReduce={jest.fn()}
      />,
    );

    expect(screen.queryByRole("button", { name: /Reduce to/ })).not.toBeInTheDocument();
  });
});
