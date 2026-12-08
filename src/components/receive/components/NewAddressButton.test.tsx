import React from "react";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { render } from "../../../test-utils";
import NewAddressButton from "./NewAddressButton";

jest.mock("../../../electronBridge");

// RPC.createNewAddress* calls native — mock the whole rpc module
jest.mock("../../../rpc/rpc", () => ({
  __esModule: true,
  default: {
    createNewAddressUnified: jest.fn(),
    createNewAddressTransparent: jest.fn(),
  },
}));

// eslint-disable-next-line @typescript-eslint/no-require-imports
const RPC = require("../../../rpc/rpc").default;

beforeEach(() => {
  RPC.createNewAddressUnified.mockReset().mockResolvedValue("u1newaddr");
  RPC.createNewAddressTransparent.mockReset().mockResolvedValue("t1newaddr");
});

describe("NewAddressButton", () => {
  // A unified address asks first which receivers it carries.
  it.each([
    ["Ironwood", "o"],
    ["Ironwood + Sapling", "oz"],
    ["Sapling", "z"],
  ])("creates a unified address with %s receivers", async (option, type) => {
    const onCreated = jest.fn();
    render(<NewAddressButton kind="unified" onCreated={onCreated} />);
    fireEvent.click(screen.getByRole("button", { name: "+ New address" }));
    fireEvent.click(screen.getByRole("menuitem", { name: option }));

    expect(RPC.createNewAddressUnified).toHaveBeenCalledWith(type);
    await waitFor(() => expect(onCreated).toHaveBeenCalled());
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
  });

  it("creates a transparent address at once", async () => {
    render(<NewAddressButton kind="transparent" onCreated={jest.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "+ New address" }));
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    expect(RPC.createNewAddressTransparent).toHaveBeenCalled();
    expect(await screen.findByRole("button", { name: "Creating…" })).toBeDisabled();
  });

  it("closes the menu on Escape", () => {
    render(<NewAddressButton kind="unified" onCreated={jest.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "+ New address" }));
    expect(screen.getByRole("menu", { name: "New address type" })).toBeInTheDocument();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
  });

  it("opens the error modal when RPC throws", async () => {
    RPC.createNewAddressUnified.mockRejectedValue(new Error("rate limit"));
    const openErrorModal = jest.fn();
    const onCreated = jest.fn();
    render(<NewAddressButton kind="unified" onCreated={onCreated} />, { contextOverrides: { openErrorModal } });
    fireEvent.click(screen.getByRole("button", { name: "+ New address" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Ironwood" }));
    await waitFor(() => expect(openErrorModal).toHaveBeenCalledWith("New address", "Error: rate limit"));
    expect(onCreated).not.toHaveBeenCalled();
  });
});
