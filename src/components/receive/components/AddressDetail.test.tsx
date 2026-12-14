import React from "react";
import { fireEvent, screen } from "@testing-library/react";
import { render } from "../../../test-utils";
import AddressDetail from "./AddressDetail";
import { ServerChainNameEnum } from "../../appstate";

jest.mock("../../../electronBridge");

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { clipboard } = require("../../../electronBridge");

const UA = "u1shortaddr000000000000000abcdefghij";
const mainnetWallet = { id: 1, chain_name: ServerChainNameEnum.mainChainName } as any;
const testnetWallet = { id: 1, chain_name: ServerChainNameEnum.testChainName } as any;
const regtestWallet = { id: 1, chain_name: ServerChainNameEnum.regtestChainName } as any;

const baseProps: React.ComponentProps<typeof AddressDetail> = {
  address: UA,
  kind: "unified",
  name: "Unified Address #1",
  sub: "Unified address · 1 of 1",
  receivers: ["Ironwood", "Sapling"],
  currencyName: "ZEC",
};

const renderDetail = (
  props: Partial<React.ComponentProps<typeof AddressDetail>> = {},
  opts?: Parameters<typeof render>[1],
) => render(<AddressDetail {...baseProps} {...props} />, opts);

beforeEach(() => {
  (clipboard.writeText as jest.Mock).mockReset();
});

describe("AddressDetail — a unified address", () => {
  it("heads with its name, where it sits, and the pools it receives into", () => {
    renderDetail();
    expect(screen.getByText("Unified Address #1")).toBeInTheDocument();
    expect(screen.getByText("Unified address · 1 of 1")).toBeInTheDocument();
    expect(screen.getByText("Ironwood")).toBeInTheDocument();
    expect(screen.getByText("Sapling")).toBeInTheDocument();
    expect(screen.getByText("Shielded")).toBeInTheDocument();
  });

  it("copies the address from the button, and says so", () => {
    renderDetail();
    fireEvent.click(screen.getByRole("button", { name: "Copy address" }));
    expect(clipboard.writeText).toHaveBeenCalledWith(UA);
    expect(screen.getByRole("status")).toHaveTextContent("Address copied to Clipboard");
  });

  // The address itself copies too, its ends in bold to compare.
  it("copies the address from the box that shows it", () => {
    renderDetail();
    const box = screen.getByRole("button", { name: `Click to copy: ${UA}` });
    expect(box).toHaveTextContent(UA);
    fireEvent.click(box);
    expect(clipboard.writeText).toHaveBeenCalledWith(UA);
  });

  it("opens a payment request for the address", () => {
    renderDetail();
    fireEvent.click(screen.getByRole("button", { name: "Request payment" }));
    expect(screen.getByRole("dialog", { name: "Request payment" })).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: /memo/i })).toBeEnabled();
  });

  it("downloads the QR when it is clicked", () => {
    // jsdom's canvas doesn't support toDataURL — stub it.
    HTMLCanvasElement.prototype.toDataURL = jest.fn(() => "data:image/png;base64,abc");
    const clickSpy = jest.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    renderDetail();
    fireEvent.click(screen.getByRole("button", { name: /download qr code/i }));
    expect(clickSpy).toHaveBeenCalled();
    clickSpy.mockRestore();
  });

  it("hides 'View on explorer' on regtest", () => {
    renderDetail({}, { contextOverrides: { currentWallet: regtestWallet } });
    expect(screen.queryByRole("button", { name: /view on explorer/i })).not.toBeInTheDocument();
  });

  it.each([
    ["mainnet", mainnetWallet],
    ["testnet", testnetWallet],
  ])("shows 'View on explorer' on %s", (_, wallet) => {
    renderDetail({}, { contextOverrides: { currentWallet: wallet } });
    expect(screen.getByRole("button", { name: /view on explorer/i })).toBeInTheDocument();
  });
});

describe("AddressDetail — a transparent address", () => {
  const transparent = { address: "t1shortaddr", kind: "transparent" as const, receivers: ["Transparent"] };

  it("says it is public, and what that means", () => {
    renderDetail(transparent);
    expect(screen.getByText("Public")).toBeInTheDocument();
    expect(screen.getByText(/Transparent addresses are public/)).toBeInTheDocument();
  });

  // ZIP 321 forbids a memo on a transparent address.
  it("asks for payment without a memo", () => {
    renderDetail(transparent);
    fireEvent.click(screen.getByRole("button", { name: "Request payment" }));
    expect(screen.getByRole("textbox", { name: /memo/i })).toBeDisabled();
  });
});

describe("AddressDetail for an address a swap made", () => {
  it("Tests that it offers View swap and no payment request when opened", () => {
    const onViewSwap = jest.fn();
    renderDetail(
      { kind: "swaps", swap: { onView: onViewSwap } },
      { contextOverrides: { currentWallet: mainnetWallet } },
    );

    expect(screen.getByText(/made for a single swap/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Copy address" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Request payment" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "View swap" }));
    expect(onViewSwap).toHaveBeenCalledTimes(1);
  });

  it("Tests that a removed swap's address says so and offers no View swap", () => {
    renderDetail({ kind: "swaps", swap: { note: "This swap failed and was removed." } });

    expect(screen.getByText("This swap failed and was removed.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Copy address" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "View swap" })).not.toBeInTheDocument();
  });
});

describe("AddressDetail — the wallet's own tag", () => {
  it("offers no tag without a way to save one", () => {
    renderDetail();
    expect(screen.queryByRole("button", { name: "Add tag" })).not.toBeInTheDocument();
  });

  it("saves a tag typed in place, and says so", () => {
    const onSave = jest.fn();
    renderDetail({ tag: { label: "", onSave } });
    fireEvent.click(screen.getByRole("button", { name: "Add tag" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Add tag" }), { target: { value: "  Salary " } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(onSave).toHaveBeenCalledWith("Salary");
    expect(screen.getByRole("status")).toHaveTextContent('Tag "Salary" saved for this address');
    expect(screen.queryByRole("textbox", { name: "Add tag" })).not.toBeInTheDocument();
  });

  it("edits a tag it already has, and Cancel keeps it", () => {
    const onSave = jest.fn();
    renderDetail({ tag: { label: "Shop", onSave } });
    fireEvent.click(screen.getByRole("button", { name: "Edit tag" }));
    expect(screen.getByRole("textbox", { name: "Add tag" })).toHaveValue("Shop");
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onSave).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Edit tag" })).toBeInTheDocument();
  });
});
