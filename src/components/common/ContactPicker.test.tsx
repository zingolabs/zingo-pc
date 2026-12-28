import React from "react";
import { fireEvent, screen } from "@testing-library/react";
import { render } from "../../test-utils";
import ContactPicker from "./ContactPicker";
import { AddressBookEntryClass } from "../appstate";

jest.mock("../../electronBridge");

const contacts = [new AddressBookEntryClass("Alice", "u1alice000"), new AddressBookEntryClass("Bob", "u1bob000")];

const renderPicker = (onSelect = jest.fn()) =>
  render(
    <ContactPicker
      contacts={contacts}
      chainLabel="Zcash"
      modalIsOpen={true}
      closeModal={jest.fn()}
      onSelect={onSelect}
    />,
  );

describe("ContactPicker", () => {
  // With many contacts the list alone is impossible to use.
  it("narrows the contacts by any part of a name or an address", () => {
    renderPicker();
    fireEvent.change(screen.getByRole("searchbox", { name: "Search contacts" }), { target: { value: "u1bo" } });
    expect(screen.getByText("Bob")).toBeInTheDocument();
    expect(screen.queryByText("Alice")).not.toBeInTheDocument();
  });

  it("picks a contact found by searching", () => {
    const onSelect = jest.fn();
    renderPicker(onSelect);
    fireEvent.change(screen.getByRole("searchbox", { name: "Search contacts" }), { target: { value: "ali" } });
    fireEvent.click(screen.getByText("Alice"));
    expect(onSelect).toHaveBeenCalledWith("u1alice000", contacts[0]);
  });

  it("says so when nothing matches", () => {
    renderPicker();
    fireEvent.change(screen.getByRole("searchbox", { name: "Search contacts" }), { target: { value: "zzz" } });
    expect(screen.getByText("No contacts match that.")).toBeInTheDocument();
  });

  it("Tests that My wallet lists the wallet's own addresses, newest unified in use and transparent public, when opened for a Zcash send", () => {
    const onSelect = jest.fn();
    render(
      <ContactPicker
        contacts={contacts}
        chainLabel="Zcash"
        modalIsOpen={true}
        closeModal={jest.fn()}
        onSelect={onSelect}
        own={{
          unified: ["u1old000", "u1new000"],
          transparent: ["t1mine000"],
          nameOf: (a) => (a === "u1new000" ? "Payroll" : ""),
        }}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "My wallet" }));
    expect(screen.getByText("Unified 2 · Payroll")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Unified 2 · Payroll In use/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Transparent Public/ })).toBeInTheDocument();
    expect(screen.getByText(/only costs the network fee/)).toBeInTheDocument();
    fireEvent.click(screen.getByText("Unified 1"));
    expect(onSelect).toHaveBeenCalledWith("u1old000");
  });

  const own = { unified: ["u1mine000"], transparent: [], nameOf: () => "" };
  const otherWallets = [
    { id: 2, name: "Savings", address: "u1savings0000000000000000", viewOnly: false },
    { id: 3, name: "Watch", address: "u1watch00000000000000000", viewOnly: true },
  ];

  it("Tests that Other wallets lists the other wallets by their saved address, view-only ones labelled, when they have one", () => {
    const onSelect = jest.fn();
    render(
      <ContactPicker
        contacts={contacts}
        chainLabel="Zcash"
        modalIsOpen={true}
        closeModal={jest.fn()}
        onSelect={onSelect}
        own={own}
        otherWallets={otherWallets}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Other wallets" }));
    expect(screen.getByRole("button", { name: /^Watch View only/ })).toBeInTheDocument();
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "sav" } });
    expect(screen.queryByText("Watch")).not.toBeInTheDocument();
    // Moving funds between pools is what sending to the open wallet's own addresses is for, not to another wallet.
    expect(screen.queryByText(/between pools/)).not.toBeInTheDocument();
    expect(screen.getByText(/^Each wallet's newest unified address, saved the last time it was open\./)).toBeInTheDocument();
    fireEvent.click(screen.getByText("Savings"));
    expect(onSelect).toHaveBeenCalledWith("u1savings0000000000000000");
  });

  it("Tests that the other wallets hide their names and addresses when discreet mode is on", () => {
    render(
      <ContactPicker
        contacts={contacts}
        chainLabel="Zcash"
        modalIsOpen={true}
        closeModal={jest.fn()}
        onSelect={jest.fn()}
        own={own}
        otherWallets={otherWallets}
      />,
      { contextOverrides: { discreet: true } },
    );
    fireEvent.click(screen.getByRole("button", { name: "Other wallets" }));
    expect(screen.queryByText("Savings")).not.toBeInTheDocument();
    expect(screen.queryByText(/u1sav/)).not.toBeInTheDocument();
  });

  it("Tests that Other wallets says so when the network has no other wallet", () => {
    render(
      <ContactPicker
        contacts={contacts}
        chainLabel="Zcash"
        modalIsOpen={true}
        closeModal={jest.fn()}
        onSelect={jest.fn()}
        own={own}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Other wallets" }));
    expect(screen.getByText("No other wallets on this network yet.")).toBeInTheDocument();
    expect(screen.queryByText("Unified")).not.toBeInTheDocument();
  });

  it("Tests that a picker for another chain offers no My wallet tab", () => {
    renderPicker();
    expect(screen.queryByRole("button", { name: "My wallet" })).not.toBeInTheDocument();
  });
});
