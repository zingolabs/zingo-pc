import React from "react";
import { fireEvent, screen } from "@testing-library/react";
import { render } from "../../../test-utils";
import VerifyAddressModal from "./VerifyAddressModal";

jest.mock("../../../electronBridge");

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { native } = require("../../../electronBridge");

const typeAndVerify = (value: string) => {
  fireEvent.change(screen.getByRole("textbox", { name: "Address" }), { target: { value } });
  fireEvent.click(screen.getByRole("button", { name: "Verify" }));
};

beforeEach(() => {
  (native.check_my_address as jest.Mock).mockReset();
});

describe("VerifyAddressModal", () => {
  it("Tests that Verify waits for an address when the field is empty", () => {
    render(<VerifyAddressModal onClose={jest.fn()} />);
    expect(screen.getByRole("button", { name: "Verify" })).toBeDisabled();
  });

  it("Tests that it says the address is this wallet's when zingolib derived it", async () => {
    native.check_my_address.mockResolvedValue(JSON.stringify({ is_wallet_address: true }));
    render(<VerifyAddressModal onClose={jest.fn()} />);
    typeAndVerify(" u1mine ");
    expect(await screen.findByText(/belongs to this wallet/)).toBeInTheDocument();
    expect(native.check_my_address).toHaveBeenCalledWith("u1mine");
  });

  it("Tests that it warns when the address is not this wallet's", async () => {
    native.check_my_address.mockResolvedValue(JSON.stringify({ is_wallet_address: false }));
    render(<VerifyAddressModal onClose={jest.fn()} />);
    typeAndVerify("zcash:u1other?amount=1");
    expect(await screen.findByText(/isn’t from this wallet/)).toBeInTheDocument();
    expect(native.check_my_address).toHaveBeenCalledWith("u1other");
  });

  it("Tests that a check zingolib refuses shows its error when the address does not decode", async () => {
    native.check_my_address.mockRejectedValue(new Error("Error: read: not a Zcash address"));
    render(<VerifyAddressModal onClose={jest.fn()} />);
    typeAndVerify("nonsense");
    expect(await screen.findByText("Error: read: not a Zcash address")).toBeInTheDocument();
  });
});
