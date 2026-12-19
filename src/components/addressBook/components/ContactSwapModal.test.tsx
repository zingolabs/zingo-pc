import React from "react";
import { fireEvent, screen } from "@testing-library/react";
import { render } from "../../../test-utils";
import { AddressBookEntryClass, ServerChainNameEnum } from "../../appstate";
import { SwapDirectionEnum } from "../../../swap/enums/SwapDirectionEnum";
import ContactSwapModal from "./ContactSwapModal";

jest.mock("../../../electronBridge");

const bob = new AddressBookEntryClass("Bob", "bc1qbobbobbobbobbob", ServerChainNameEnum.mainChainName, "BTC");

describe("ContactSwapModal", () => {
  it("Tests that each way round is offered and the chosen one is passed on", () => {
    const onChoose = jest.fn();
    render(<ContactSwapModal item={bob} swapChain="BTC" onChoose={onChoose} onClose={jest.fn()} />);
    expect(screen.getByText("Swap with Bob")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /^Swap to Bob/ }));
    fireEvent.click(screen.getByRole("button", { name: /^Swap from Bob/ }));
    expect(onChoose.mock.calls).toEqual([[SwapDirectionEnum.Outbound], [SwapDirectionEnum.Inbound]]);
  });

  it("Tests that Cancel closes it without choosing", () => {
    const onChoose = jest.fn();
    const onClose = jest.fn();
    render(<ContactSwapModal item={bob} swapChain="BTC" onChoose={onChoose} onClose={onClose} />);
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onClose).toHaveBeenCalled();
    expect(onChoose).not.toHaveBeenCalled();
  });
});
