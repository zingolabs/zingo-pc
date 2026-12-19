import React from "react";
import { screen } from "@testing-library/react";
import { render } from "../../../test-utils";
import RecipientCheck from "./RecipientCheck";
import {
  AddressBookEntryClass,
  AppState,
  ServerChainNameEnum,
  UnifiedAddressClass,
  ValueTransferClass,
  ValueTransferKindEnum,
  ValueTransferStatusEnum,
} from "../../appstate";

jest.mock("../../../electronBridge");

const main = ServerChainNameEnum.mainChainName;
const KNOWN = "u1abcdMIDDLEONEwxyz";
const FAKE = "u1abcdMIDDLETWOwxyz";
const paid = (address: string, time: number) =>
  new ValueTransferClass(
    ValueTransferKindEnum.sent,
    10,
    1,
    ValueTransferStatusEnum.confirmed,
    `tx${time}`,
    time,
    1,
    address,
  );
const check = (address: string, contextOverrides: Partial<AppState>) =>
  render(<RecipientCheck address={address} />, { contextOverrides });

describe("RecipientCheck", () => {
  it("Tests that an address never paid says so", () => {
    check(KNOWN, {});
    expect(screen.getByText("No earlier payments to this address")).toBeInTheDocument();
  });

  it("Tests that earlier payments are counted", () => {
    const time = new Date(2026, 11, 8, 12).getTime() / 1000;
    check(KNOWN, { valueTransfers: [paid(KNOWN, time), paid(KNOWN, time - 999_999)] });
    expect(screen.getByText(/Paid 2 times before, last Dec 8, 2026/)).toBeInTheDocument();
  });

  it("Tests that a lookalike of a contact is named, with the contact's whole address", () => {
    check(FAKE, { addressBook: [new AddressBookEntryClass("Aidar", KNOWN, main, "ZEC")] });
    expect(screen.getByText("Looks like Aidar, but this is a different address")).toBeInTheDocument();
    expect(screen.getByText(KNOWN)).toBeInTheDocument();
  });

  it("Tests that a lookalike of an address paid before is pointed out", () => {
    check(FAKE, { valueTransfers: [paid(KNOWN, 1000)] });
    expect(screen.getByText("Looks like an address you paid before, but this is a different one")).toBeInTheDocument();
  });

  it("Tests that a saved contact is not called a lookalike of another one", () => {
    check(FAKE, {
      addressBook: [
        new AddressBookEntryClass("Aidar", KNOWN, main, "ZEC"),
        new AddressBookEntryClass("Dana", FAKE, main, "ZEC"),
      ],
    });
    expect(screen.queryByText(/Looks like/)).not.toBeInTheDocument();
  });

  it("Tests that the wallet's own address says nothing", () => {
    const own = Object.assign(Object.create(UnifiedAddressClass.prototype), { encoded_address: KNOWN });
    check(KNOWN, { addressesUnified: [own] });
    expect(screen.queryByText(/payments|paid/i)).not.toBeInTheDocument();
  });
});
