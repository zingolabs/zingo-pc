import React from "react";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { render } from "../../../test-utils";
import ToAddrBox from "./ToAddrBox";
import { ToAddrClass, ServerChainNameEnum, AddressBookEntryClass, AddressKindEnum } from "../../appstate";
import { _clearReverseNamesForTests } from "../../../utils/reverseNames";

jest.mock("../../../electronBridge");

// Provide a controllable ZNS resolver — `mock` prefix avoids jest hoist restriction.
let mockResolveImpl: (
  alias: string,
  chain: string,
) => Promise<
  { ok: true; address: string } | { ok: false; reason: "not-found" | "network" | "unsupported-chain" | "invalid-name" }
> = async () => ({ ok: false, reason: "not-found" });
jest.mock("../../../utils/zns", () => {
  const actual = jest.requireActual("../../../utils/zns");
  return {
    ...actual,
    resolveZnsAlias: (alias: string, chain: string) => mockResolveImpl(alias, chain),
  };
});

let mockProfilesOn = false;
jest.mock("../../../utils/useNameProfiles", () => ({
  useNameProfiles: () => ({ enabled: mockProfilesOn, setEnabled: jest.fn() }),
}));

const mockNavigate = jest.fn();
jest.mock("react-router-dom", () => {
  const actual = jest.requireActual("react-router-dom");
  return {
    ...actual,
    useNavigate: () => mockNavigate,
  };
});

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { ipcRenderer, native, shell } = require("../../../electronBridge");

beforeEach(() => {
  mockResolveImpl = async () => ({ ok: false, reason: "not-found" });
  mockProfilesOn = false;
  (ipcRenderer.invoke as jest.Mock).mockReset();
  mockNavigate.mockReset();
  (shell.openExternal as jest.Mock).mockReset();
  (native.parse_address as jest.Mock).mockReset();
});

const makeProps = (overrides: Partial<React.ComponentProps<typeof ToAddrBox>> = {}) => {
  const toaddr = new ToAddrClass();
  return {
    toaddr,
    fiat: { currency: "USD" as const, price: 100 },
    updateToField: jest.fn(),
    updateZnsAlias: jest.fn(),
    fromAmount: 10,
    maxAmount: 10,
    setMaxAmount: jest.fn(),
    onStatusChange: jest.fn(),
    serverChainName: ServerChainNameEnum.mainChainName,
    block: 1_000_000,
    currencyName: "ZEC",
    addAddressBookEntry: jest.fn(),
    ...overrides,
  };
};

describe("ToAddrBox", () => {
  it("renders without crashing", () => {
    render(<ToAddrBox {...makeProps()} />);
  });

  // The fee is the transaction's, so it is stated under the recipients rather
  // than inside any one of them.
  it("renders the recipient address and amount inputs, and no fee", () => {
    render(<ToAddrBox {...makeProps()} />);
    expect(screen.getByRole("textbox", { name: /recipient address/i })).toBeInTheDocument();
    expect(screen.getByRole("spinbutton", { name: /amount/i })).toBeInTheDocument();
    expect(screen.queryByRole("spinbutton", { name: /transaction fee/i })).not.toBeInTheDocument();
  });

  it("calls updateToField when the recipient address is typed", () => {
    const updateToField = jest.fn();
    render(<ToAddrBox {...makeProps({ updateToField })} />);
    const addressInput = screen.getByRole("textbox", { name: /recipient address/i });
    fireEvent.change(addressInput, { target: { value: "uregtest1abc" } });
    expect(updateToField).toHaveBeenCalledWith("uregtest1abc", null, null);
  });

  it("calls updateToField when the amount changes", () => {
    const updateToField = jest.fn();
    render(<ToAddrBox {...makeProps({ updateToField })} />);
    const amountInput = screen.getByRole("spinbutton", { name: /amount/i });
    fireEvent.change(amountInput, { target: { value: "1.5" } });
    expect(updateToField).toHaveBeenCalledWith(null, "1.5", null);
  });

  it("calls setMaxAmount with what is left for this row when the max button is clicked", () => {
    const setMaxAmount = jest.fn();
    render(<ToAddrBox {...makeProps({ setMaxAmount, maxAmount: 7.25 })} />);
    fireEvent.click(screen.getByRole("button", { name: /set maximum amount/i }));
    expect(setMaxAmount).toHaveBeenCalledWith(7.25);
  });

  it("shows memo when the address is sapling or unified", async () => {
    (native.parse_address as jest.Mock).mockResolvedValue(
      JSON.stringify({
        status: "success",
        address_kind: "unified",
        chain_name: "main",
        receivers_available: ["orchard"],
      }),
    );
    const toaddr = Object.assign(new ToAddrClass(), { to: "u1abc" });
    render(<ToAddrBox {...makeProps({ toaddr })} />);
    await waitFor(() => {
      // The Memo textarea is rendered when not disabled. We can check that the
      // "memos only..." copy is NOT shown.
      expect(screen.queryByText(/Memos only for Unified or Sapling addresses/i)).not.toBeInTheDocument();
    });
  });

  it("Tests that the tag says Transparent and the memo is refused when the unified address has only a transparent receiver.", async () => {
    (native.parse_address as jest.Mock).mockResolvedValue(
      JSON.stringify({
        status: "success",
        address_kind: "unified",
        chain_name: "main",
        receivers_available: ["transparent"],
      }),
    );
    const onStatusChange = jest.fn();
    const toaddr = Object.assign(new ToAddrClass(), { to: "tu1abc" });
    render(<ToAddrBox {...makeProps({ toaddr, onStatusChange })} />);
    expect(await screen.findByText("Transparent")).toBeInTheDocument();
    expect(screen.queryByText("Unified")).toBeNull();
    expect(screen.getByText(/Memos only for Unified or Sapling addresses/i)).toBeInTheDocument();
    expect(onStatusChange).toHaveBeenLastCalledWith(expect.objectContaining({ publicReceiver: true }));
  });

  it("Tests that the tag says Post-quantum transparent when the unified address pays a pq_p2sh receiver.", async () => {
    (native.parse_address as jest.Mock).mockResolvedValue(
      JSON.stringify({
        status: "success",
        address_kind: "unified",
        chain_name: "main",
        receivers_available: ["transparent"],
        transparent_receiver: "pq_p2sh",
      }),
    );
    const toaddr = Object.assign(new ToAddrClass(), { to: "tu1abc" });
    render(<ToAddrBox {...makeProps({ toaddr })} />);
    expect(await screen.findByText("Post-quantum transparent")).toBeInTheDocument();
    expect(screen.queryByText("Unified")).toBeNull();
  });

  it("Tests that the help line says Ironwood takes the funds when the unified address also has a Sapling receiver", async () => {
    (native.parse_address as jest.Mock).mockResolvedValue(
      JSON.stringify({
        status: "success",
        address_kind: "unified",
        chain_name: "main",
        receivers_available: ["sapling", "orchard"],
      }),
    );
    const toaddr = Object.assign(new ToAddrClass(), { to: "u1abc" });
    render(<ToAddrBox {...makeProps({ toaddr })} />);
    expect(
      await screen.findByText("One of the receivers is legacy. The funds will go to Ironwood."),
    ).toBeInTheDocument();
  });

  it("shows 'memos only for sapling/unified' when address is transparent", async () => {
    const toaddr = Object.assign(new ToAddrClass(), { to: "" });
    render(<ToAddrBox {...makeProps({ toaddr })} />);
    // Empty address → addressKind undefined → isMemoDisabled true → message visible
    // (after the addressKind useEffect resolves).
    expect(await screen.findByText(/Memos only for Unified or Sapling addresses/i)).toBeInTheDocument();
  });

  const typeName = (text: string) =>
    fireEvent.change(screen.getByRole("textbox", { name: /recipient address/i }), { target: { value: text } });

  it("Tests that a name typed without a suffix is looked up as a .zec name", async () => {
    const asked: string[] = [];
    mockResolveImpl = async (alias) => {
      asked.push(alias);
      return { ok: true, address: "u1resolved" };
    };
    render(<ToAddrBox {...makeProps()} />);
    typeName("alice");
    expect(await screen.findByRole("button", { name: /Pay alice.zec/ }, { timeout: 2000 })).toBeInTheDocument();
    expect(asked).toEqual(["alice.zec"]);
  });

  it("Tests that the field says it is looking a name up while the lookup runs", async () => {
    let releaseResolve: (v: any) => void = () => {};
    mockResolveImpl = () => new Promise((res) => (releaseResolve = res));
    render(<ToAddrBox {...makeProps()} />);
    typeName("alice.zcash");
    expect(await screen.findByText(/Looking it up/i)).toBeInTheDocument();
    releaseResolve({ ok: false, reason: "not-found" });
  });

  it("Tests that a name nobody holds says so instead of an invalid address", async () => {
    mockResolveImpl = async () => ({ ok: false, reason: "not-found" });
    render(<ToAddrBox {...makeProps()} />);
    typeName("ghost.zcash");
    expect(await screen.findByText(/No one has this name yet/i, {}, { timeout: 2000 })).toBeInTheDocument();
    expect(screen.queryByText(/isn’t a Zcash address/)).not.toBeInTheDocument();
  });

  it("Tests that a lookup the resolver did not answer says it failed", async () => {
    mockResolveImpl = async () => ({ ok: false, reason: "network" });
    render(<ToAddrBox {...makeProps()} />);
    typeName("down.zcash");
    expect(await screen.findByText(/Could not look the name up/i, {}, { timeout: 2000 })).toBeInTheDocument();
  });

  it("Tests that a found name goes into the field only when the user picks it", async () => {
    mockResolveImpl = async () => ({ ok: true, address: "u1resolved" });
    const updateToField = jest.fn();
    const updateZnsAlias = jest.fn();
    render(<ToAddrBox {...makeProps({ updateToField, updateZnsAlias })} />);
    typeName("alice.zcash");
    const pick = await screen.findByRole("button", { name: /Pay alice.zcash/ }, { timeout: 2000 });
    expect(updateToField).not.toHaveBeenCalledWith("u1resolved", null, null);
    fireEvent.click(pick);
    expect(updateToField).toHaveBeenCalledWith("u1resolved", null, null);
    expect(updateZnsAlias).toHaveBeenCalledWith("alice.zcash");
  });

  describe("the Zcash.me profile of a found name", () => {
    const profile = {
      username: "alice",
      displayName: "Alice Doe",
      address: "u1resolved",
      addressVerified: true,
      links: [],
    };
    beforeEach(() => {
      mockResolveImpl = async () => ({ ok: true, address: "u1resolved" });
      (ipcRenderer.invoke as jest.Mock).mockResolvedValue({ ok: true, profile });
    });

    it("Tests that it shows before and after the name is picked, asked once", async () => {
      mockProfilesOn = true;
      render(<ToAddrBox {...makeProps()} />);
      typeName("alice.zec");
      expect(await screen.findByText("Alice Doe", {}, { timeout: 2000 })).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: /Pay alice.zec/ }));
      expect(screen.getByText("Alice Doe")).toBeInTheDocument();
      expect(screen.getByText("Verified on Zcash.me")).toBeInTheDocument();
      expect((ipcRenderer.invoke as jest.Mock).mock.calls).toEqual([["zcashme:lookup", "alice"]]);
    });

    it("Tests that nothing is asked while profiles are off", async () => {
      render(<ToAddrBox {...makeProps()} />);
      typeName("alice.zec");
      fireEvent.click(await screen.findByRole("button", { name: /Pay alice.zec/ }, { timeout: 2000 }));
      expect(ipcRenderer.invoke).not.toHaveBeenCalled();
    });
  });

  describe("the Zcash.me profile of a saved contact", () => {
    const main = ServerChainNameEnum.mainChainName;
    const alice = new AddressBookEntryClass("Alice", "u1alice", main, "ZEC", "alice.zec");
    const bob = new AddressBookEntryClass("Bob", "u1bob", main, "ZEC");
    const paying = (to: string) =>
      render(<ToAddrBox {...makeProps({ toaddr: Object.assign(new ToAddrClass(), { to }) })} />, {
        contextOverrides: { addressBook: [alice, bob] },
      });
    beforeEach(() => {
      (ipcRenderer.invoke as jest.Mock).mockResolvedValue({
        ok: true,
        profile: { username: "alice", displayName: "Alice Doe", address: "u1alice", addressVerified: true, links: [] },
      });
    });

    it("Tests that it shows for a contact saved from a name, whose address stays editable", async () => {
      mockProfilesOn = true;
      paying("u1alice");
      expect(await screen.findByText("Alice Doe")).toBeInTheDocument();
      expect(screen.getByText("Verified on Zcash.me")).toBeInTheDocument();
      expect(ipcRenderer.invoke).toHaveBeenCalledWith("zcashme:lookup", "alice");
      expect(screen.getByRole("textbox", { name: /recipient address/i })).not.toHaveAttribute("readonly");
    });

    it("Tests that nothing is asked while profiles are off", async () => {
      paying("u1alice");
      expect(await screen.findByText(/Contact · Alice/)).toBeInTheDocument();
      expect(ipcRenderer.invoke).not.toHaveBeenCalled();
    });

    it("Tests that nothing is asked for a contact saved from an address", async () => {
      mockProfilesOn = true;
      paying("u1bob");
      expect(await screen.findByText(/Contact · Bob/)).toBeInTheDocument();
      expect(ipcRenderer.invoke).not.toHaveBeenCalled();
    });
  });

  describe("the ZNS name of a pasted address", () => {
    const main = ServerChainNameEnum.mainChainName;
    const showPasted = (to: string, addressBook: AddressBookEntryClass[] = [], updateZnsAlias = jest.fn()) => {
      const toaddr = Object.assign(new ToAddrClass(), { to });
      render(<ToAddrBox {...makeProps({ toaddr, updateZnsAlias })} />, { contextOverrides: { addressBook } });
    };
    beforeEach(() => {
      _clearReverseNamesForTests();
      mockProfilesOn = true;
      mockResolveImpl = async () => ({ ok: true, address: "u1alice" });
      (native.parse_address as jest.Mock).mockResolvedValue(
        JSON.stringify({
          status: "success",
          address_kind: "unified",
          chain_name: "main",
          receivers_available: ["orchard"],
        }),
      );
      (ipcRenderer.invoke as jest.Mock).mockImplementation(async (channel: string) =>
        channel === "zns:reverse"
          ? { ok: true, names: ["alice"] }
          : {
              ok: true,
              profile: {
                username: "alice",
                displayName: "Alice Doe",
                address: "u1alice",
                addressVerified: true,
                links: [],
              },
            },
      );
    });

    it("Tests that the name and the profile show, and the address stays what was pasted", async () => {
      const updateZnsAlias = jest.fn();
      showPasted("u1alice", [], updateZnsAlias);
      expect(await screen.findByText("Alice Doe")).toBeInTheDocument();
      expect(screen.getByText("ZNS · alice.zec")).toBeInTheDocument();
      expect(screen.getByText("Verified on Zcash.me")).toBeInTheDocument();
      expect(updateZnsAlias).not.toHaveBeenCalled();
      expect(screen.getByRole("textbox", { name: /recipient address/i })).not.toHaveAttribute("readonly");
    });

    it("Tests that a name that now points elsewhere is not shown", async () => {
      mockResolveImpl = async () => ({ ok: true, address: "u1someoneelse" });
      showPasted("u1alice");
      await waitFor(() => expect(ipcRenderer.invoke).toHaveBeenCalledWith("zns:reverse", "u1alice", main));
      await screen.findByText("No earlier payments to this address");
      expect(screen.queryByText(/alice\.zec/)).not.toBeInTheDocument();
    });

    it("Tests that nothing is asked for a contact, or while names are off", async () => {
      showPasted("u1alice", [new AddressBookEntryClass("Al", "u1alice", main, "ZEC")]);
      expect(await screen.findByText(/Contact · Al/)).toBeInTheDocument();
      mockProfilesOn = false;
      showPasted("u1other");
      await screen.findAllByText("No earlier payments to this address");
      expect(ipcRenderer.invoke).not.toHaveBeenCalled();
    });
  });

  it("opens zcashnames.com explorer when the external-link button is clicked (mainnet)", async () => {
    const toaddr = Object.assign(new ToAddrClass(), { to: "u1resolved", znsAlias: "alice.zcash" });
    render(<ToAddrBox {...makeProps({ toaddr })} />);
    fireEvent.click(screen.getByLabelText(/View on zcashnames\.com/i));
    expect(shell.openExternal).toHaveBeenCalledWith("https://www.zcashnames.com/explorer?name=alice");
  });

  it("opens the testnet explorer with env=testnet", async () => {
    const toaddr = Object.assign(new ToAddrClass(), { to: "u1resolved", znsAlias: "alice.zcash" });
    render(<ToAddrBox {...makeProps({ toaddr, serverChainName: ServerChainNameEnum.testChainName })} />);
    fireEvent.click(screen.getByLabelText(/View on zcashnames\.com/i));
    expect(shell.openExternal).toHaveBeenCalledWith("https://www.zcashnames.com/explorer?name=alice&env=testnet");
  });

  it("clears a ZNS alias through the same button that clears an address", async () => {
    const updateZnsAlias = jest.fn();
    const updateToField = jest.fn();
    const toaddr = Object.assign(new ToAddrClass(), { to: "u1resolved", znsAlias: "alice.zcash" });
    render(<ToAddrBox {...makeProps({ toaddr, updateZnsAlias, updateToField })} />);
    fireEvent.click(screen.getByLabelText(/Clear recipient/i));
    expect(updateZnsAlias).toHaveBeenCalledWith("");
    expect(updateToField).toHaveBeenCalledWith("", null, null);
  });

  // The alias is stored, not the address it resolves to, so the contact
  // re-resolves every time it is used.
  // Saved as the address the alias resolved to, so History recognises the
  // transactions to it; the alias is only proposed as the name.
  it("offers the address a ZNS alias resolved to, with the alias as the proposed name", async () => {
    const addAddressBookEntry = jest.fn();
    const toaddr = Object.assign(new ToAddrClass(), { to: "u1resolved", znsAlias: "alice.zcash" });
    render(<ToAddrBox {...makeProps({ toaddr, addAddressBookEntry })} />);

    fireEvent.click(screen.getByRole("button", { name: /save contact/i }));
    expect(await screen.findByRole("textbox", { name: /name/i })).toHaveValue("alice.zcash");
    expect(screen.getByRole("textbox", { name: /zcash address/i })).toHaveValue("u1resolved");
    fireEvent.click(screen.getByRole("button", { name: /^save$/i }));

    expect(addAddressBookEntry).toHaveBeenCalledWith(
      "alice.zcash",
      "u1resolved",
      ServerChainNameEnum.mainChainName,
      "ZEC",
      "alice.zcash",
    );
  });

  it("saves a ZNS contact under the name given instead, without leaving the screen", async () => {
    const addAddressBookEntry = jest.fn();
    const toaddr = Object.assign(new ToAddrClass(), { to: "u1resolved", znsAlias: "alice.zcash" });
    render(<ToAddrBox {...makeProps({ toaddr, addAddressBookEntry })} />);

    fireEvent.click(screen.getByRole("button", { name: /save contact/i }));
    fireEvent.change(await screen.findByRole("textbox", { name: /name/i }), { target: { value: "Alice" } });
    fireEvent.click(screen.getByRole("button", { name: /^save$/i }));

    expect(addAddressBookEntry).toHaveBeenCalledWith(
      "Alice",
      "u1resolved",
      ServerChainNameEnum.mainChainName,
      "ZEC",
      "alice.zcash",
    );
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it("shows only the contact when the address the alias resolved to is a contact", async () => {
    const toaddr = Object.assign(new ToAddrClass(), { to: "u1resolved", znsAlias: "alice.zcash" });
    const ab = new AddressBookEntryClass("Alice", "u1resolved");
    ab.chain = ServerChainNameEnum.mainChainName;
    render(<ToAddrBox {...makeProps({ toaddr })} />, { contextOverrides: { addressBook: [ab] } });
    expect(screen.getByText("Contact · Alice")).toBeInTheDocument();
    expect(screen.queryByText(/alice\.zcash/)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /zcashnames/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /save contact/i })).not.toBeInTheDocument();
  });

  it("shows only the contact when an older contact still holds the alias", async () => {
    const toaddr = Object.assign(new ToAddrClass(), { to: "u1resolved", znsAlias: "alice.zcash" });
    const ab = new AddressBookEntryClass("Alice ZNS", "alice.zec");
    ab.chain = ServerChainNameEnum.mainChainName;
    render(<ToAddrBox {...makeProps({ toaddr })} />, { contextOverrides: { addressBook: [ab] } });
    expect(screen.getByText("Contact · Alice ZNS")).toBeInTheDocument();
  });

  it("shows the alias when the address it resolved to is not a contact", async () => {
    const toaddr = Object.assign(new ToAddrClass(), { to: "u1resolved", znsAlias: "alice.zcash" });
    render(<ToAddrBox {...makeProps({ toaddr })} />);
    expect(screen.getByText("ZNS · alice.zcash")).toBeInTheDocument();
  });

  // From a payment request: who it names and what it is for, on one line.
  it("shows a payment request's name and message on one line", () => {
    const toaddr = Object.assign(new ToAddrClass(), { to: "u1shop", label: "Coffee Shop", message: "Invoice 34" });
    render(<ToAddrBox {...makeProps({ toaddr })} />);
    expect(screen.getByText("Coffee Shop / Invoice 34")).toBeInTheDocument();
  });

  // A contact's name above must not hide what the request says.
  it("keeps the request's line under a contact's name", () => {
    const toaddr = Object.assign(new ToAddrClass(), { to: "u1shop", label: "Coffee Shop" });
    const ab = new AddressBookEntryClass("Juan's café", "u1shop");
    ab.chain = ServerChainNameEnum.mainChainName;
    render(<ToAddrBox {...makeProps({ toaddr })} />, { contextOverrides: { addressBook: [ab] } });
    expect(screen.getByText("Contact · Juan's café")).toBeInTheDocument();
    expect(screen.getByText("Coffee Shop")).toBeInTheDocument();
  });

  // The field rendered the number back, so "0.0" became "0" under the cursor
  // and a decimal could not be typed.
  it("keeps the amount as it is typed, decimal point and all", () => {
    const updateToField = jest.fn();
    render(<ToAddrBox {...makeProps({ updateToField })} />);
    const amount = screen.getByRole("spinbutton", { name: "Amount" });

    fireEvent.change(amount, { target: { value: "0." } });
    expect(amount).toHaveValue(null);
    fireEvent.change(amount, { target: { value: "0.0" } });
    expect((amount as HTMLInputElement).value).toBe("0.0");
    fireEvent.change(amount, { target: { value: "0.05" } });
    expect((amount as HTMLInputElement).value).toBe("0.05");
    expect(updateToField).toHaveBeenLastCalledWith(null, "0.05", null);
  });

  // Typed in dollars, the row still holds and sends ZEC.
  it("takes the amount in USD and hands on the ZEC it comes to", () => {
    const updateToField = jest.fn();
    render(<ToAddrBox {...makeProps({ updateToField })} />);
    fireEvent.click(screen.getByRole("button", { name: "Type the amount in USD" }));
    fireEvent.change(screen.getByRole("spinbutton", { name: "Amount" }), { target: { value: "250" } });
    expect(updateToField).toHaveBeenLastCalledWith(null, "2.5", null);
  });

  it("offers no USD without a price", () => {
    render(<ToAddrBox {...makeProps({ fiat: { currency: "USD" as const, price: 0 } })} />);
    expect(screen.getByRole("button", { name: /needs the current price/ })).toBeDisabled();
  });

  // An image with a code is read in the dialog and goes through the same door
  // a typed address does.
  it("offers scanning a QR code beside the address", () => {
    render(<ToAddrBox {...makeProps()} />);
    fireEvent.click(screen.getByRole("button", { name: "Scan a QR code" }));
    expect(screen.getByRole("dialog", { name: "Scan a QR code" })).toBeInTheDocument();
    expect(screen.getByLabelText("Image with a QR code")).toBeInTheDocument();
  });

  it("shows 'Contact · <label>' when address matches an address-book entry", async () => {
    (native.parse_address as jest.Mock).mockResolvedValue(
      JSON.stringify({
        status: "success",
        address_kind: "unified",
        chain_name: "main",
        receivers_available: ["orchard"],
      }),
    );
    const toaddr = Object.assign(new ToAddrClass(), { to: "u1someaddr" });
    const ab = new AddressBookEntryClass("Bob", "u1someaddr");
    ab.chain = ServerChainNameEnum.mainChainName;
    render(<ToAddrBox {...makeProps({ toaddr })} />, { contextOverrides: { addressBook: [ab] } });
    await waitFor(() => {
      expect(screen.getByText("Contact · Bob")).toBeInTheDocument();
    });
  });

  it("filters address-book contacts by chain (no match when chain differs)", async () => {
    (native.parse_address as jest.Mock).mockResolvedValue(
      JSON.stringify({
        status: "success",
        address_kind: "unified",
        chain_name: "main",
        receivers_available: ["orchard"],
      }),
    );
    const toaddr = Object.assign(new ToAddrClass(), { to: "u1someaddr" });
    const ab = new AddressBookEntryClass("BobOnTest", "u1someaddr");
    ab.chain = ServerChainNameEnum.testChainName;
    render(<ToAddrBox {...makeProps({ toaddr })} />, { contextOverrides: { addressBook: [ab] } });
    expect(screen.queryByText("Contact · BobOnTest")).not.toBeInTheDocument();
  });

  it("clears the 'Contact' badge when the X button is clicked", async () => {
    (native.parse_address as jest.Mock).mockResolvedValue(
      JSON.stringify({
        status: "success",
        address_kind: "unified",
        chain_name: "main",
        receivers_available: ["orchard"],
      }),
    );
    const updateToField = jest.fn();
    const toaddr = Object.assign(new ToAddrClass(), { to: "u1someaddr" });
    const ab = new AddressBookEntryClass("Bob", "u1someaddr");
    ab.chain = ServerChainNameEnum.mainChainName;
    render(<ToAddrBox {...makeProps({ toaddr, updateToField })} />, { contextOverrides: { addressBook: [ab] } });
    fireEvent.click(screen.getByLabelText(/Clear recipient/i));
    expect(updateToField).toHaveBeenCalledWith("", null, null);
  });

  it("shows error label when amount is too small", async () => {
    // Negative amounts both trigger "Amount cannot be negative" and
    // "Amount is too small" — the latter wins because it's the last branch.
    const toaddr = Object.assign(new ToAddrClass(), { to: "u1abc", amount: -1 });
    render(<ToAddrBox {...makeProps({ toaddr })} />);
    await waitFor(() => {
      expect(screen.getByText(/Amount is too small/)).toBeInTheDocument();
    });
  });

  it("shows error label when amount exceeds balance", async () => {
    const toaddr = Object.assign(new ToAddrClass(), { to: "u1abc", amount: 100 });
    render(<ToAddrBox {...makeProps({ toaddr, fromAmount: 1 })} />);
    await waitFor(() => {
      expect(screen.getByText(/Amount Exceeds Balance/)).toBeInTheDocument();
    });
  });

  it("shows error label when amount has too many decimals", async () => {
    const toaddr = Object.assign(new ToAddrClass(), { to: "u1abc", amount: 0.123456789 });
    render(<ToAddrBox {...makeProps({ toaddr })} />);
    await waitFor(() => {
      expect(screen.getByText(/Too Many Decimals/)).toBeInTheDocument();
    });
  });

  it("shows memo error when memo exceeds 511 chars", async () => {
    (native.parse_address as jest.Mock).mockResolvedValue(
      JSON.stringify({
        status: "success",
        address_kind: "unified",
        chain_name: "main",
        receivers_available: ["orchard"],
      }),
    );
    const toaddr = Object.assign(new ToAddrClass(), { to: "u1abc", memo: "x".repeat(512) });
    render(<ToAddrBox {...makeProps({ toaddr })} />);
    await waitFor(() => {
      expect(screen.getByText(/Memo is too long/)).toBeInTheDocument();
    });
  });

  it("shows 'not a Zcash address' when parse_address returns nothing for a non-alias", async () => {
    (native.parse_address as jest.Mock).mockResolvedValue("");
    const toaddr = Object.assign(new ToAddrClass(), { to: "garbage!" });
    render(<ToAddrBox {...makeProps({ toaddr })} />);
    await waitFor(() => {
      expect(screen.getByText(/isn’t a Zcash address/)).toBeInTheDocument();
    });
  });

  it("renders a Save-Contact button for a valid pasted address not yet in the book", async () => {
    (native.parse_address as jest.Mock).mockResolvedValue(
      JSON.stringify({
        status: "success",
        address_kind: "unified",
        chain_name: "main",
        receivers_available: ["orchard"],
      }),
    );
    const toaddr = Object.assign(new ToAddrClass(), { to: "u1neverseen" });
    render(<ToAddrBox {...makeProps({ toaddr })} />);
    await waitFor(() => {
      expect(screen.getByRole("button", { name: /save contact/i })).toBeInTheDocument();
    });
  });
});

describe("ToAddrBox recipient actions", () => {
  // The three actions live inside the field now, the way the swap screen's
  // address field carries them, rather than as loose buttons above it.
  it("offers the contact list from inside the field", () => {
    const entry = new AddressBookEntryClass("Alice", "u1saved", ServerChainNameEnum.mainChainName);
    render(<ToAddrBox {...makeProps()} />, { contextOverrides: { addressBook: [entry] } });
    expect(screen.getByRole("button", { name: /choose from contacts/i })).toBeInTheDocument();
  });

  // It used to appear only while the field was empty, which is the one moment
  // a user who has just pasted the wrong address cannot reach for it.
  it("keeps the contact list reachable once something is typed", () => {
    const entry = new AddressBookEntryClass("Alice", "u1saved", ServerChainNameEnum.mainChainName);
    render(<ToAddrBox {...makeProps()} />, { contextOverrides: { addressBook: [entry] } });
    fireEvent.change(screen.getByRole("textbox", { name: /recipient address/i }), { target: { value: "u1typed" } });
    expect(screen.getByRole("button", { name: /choose from contacts/i })).toBeInTheDocument();
  });

  it("offers no clear button while the field is empty", () => {
    render(<ToAddrBox {...makeProps()} />);
    expect(screen.queryByRole("button", { name: /clear recipient/i })).not.toBeInTheDocument();
  });

  // An address already filed under a name has nothing to save, and the name is
  // shown beside the label instead.
  it("does not offer to save an address that is already a contact", async () => {
    (native.parse_address as jest.Mock).mockResolvedValue(
      JSON.stringify({
        status: "success",
        address_kind: "unified",
        chain_name: "main",
        receivers_available: ["orchard"],
      }),
    );
    const entry = new AddressBookEntryClass("Alice", "u1saved", ServerChainNameEnum.mainChainName);
    const toaddr = Object.assign(new ToAddrClass(), { to: "u1saved" });
    render(<ToAddrBox {...makeProps({ toaddr })} />, { contextOverrides: { addressBook: [entry] } });

    expect(await screen.findByText(/Contact · Alice/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /save contact/i })).not.toBeInTheDocument();
  });
});

describe("ToAddrBox in a batch", () => {
  // The row validates itself and says so, with the address kind the screen
  // needs to warn about linked transparent recipients.
  it("reports a ready recipient with its address kind", async () => {
    (native.parse_address as jest.Mock).mockResolvedValue(
      JSON.stringify({
        status: "success",
        address_kind: "unified",
        chain_name: "main",
        receivers_available: ["orchard"],
      }),
    );
    const onStatusChange = jest.fn();
    const toaddr = Object.assign(new ToAddrClass(), { to: "u1abc", amount: 1 });
    render(<ToAddrBox {...makeProps({ toaddr, onStatusChange })} />);
    await waitFor(() =>
      expect(onStatusChange).toHaveBeenLastCalledWith({
        valid: true,
        addressKind: AddressKindEnum.unified,
        publicReceiver: false,
      }),
    );
  });

  it("reports a recipient that is not ready", async () => {
    (native.parse_address as jest.Mock).mockResolvedValue("");
    const onStatusChange = jest.fn();
    const toaddr = Object.assign(new ToAddrClass(), { to: "garbage", amount: 1 });
    render(<ToAddrBox {...makeProps({ toaddr, onStatusChange })} />);
    await waitFor(() => expect(onStatusChange).toHaveBeenCalledWith(expect.objectContaining({ valid: false })));
  });

  // Folded, the row is one line that unfolds when pressed, and the editing
  // fields are gone until it does.
  it("folds to one line that unfolds when pressed", () => {
    const onExpand = jest.fn();
    const toaddr = Object.assign(new ToAddrClass(), { to: "u1abcdefghijklmnopqrstuvwxyz", amount: 0.5, memo: "hi" });
    render(<ToAddrBox {...makeProps({ toaddr, index: 1, total: 2, collapsed: true, onExpand })} />);
    expect(screen.queryByRole("textbox", { name: /recipient address/i })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /edit recipient 2/i }));
    expect(onExpand).toHaveBeenCalledTimes(1);
  });

  it("says so when a folded row has no address yet", () => {
    render(<ToAddrBox {...makeProps({ index: 1, total: 2, collapsed: true })} />);
    expect(screen.getByText("Empty recipient")).toBeInTheDocument();
  });

  it("offers a remove action numbered after the row", () => {
    const onRemove = jest.fn();
    render(<ToAddrBox {...makeProps({ index: 2, total: 3, onRemove })} />);
    fireEvent.click(screen.getByRole("button", { name: /remove recipient 3/i }));
    expect(onRemove).toHaveBeenCalledTimes(1);
  });

  it("offers no remove action to a lone recipient", () => {
    render(<ToAddrBox {...makeProps()} />);
    expect(screen.queryByRole("button", { name: /remove recipient/i })).not.toBeInTheDocument();
  });

  it("points out an address an earlier row already pays", () => {
    render(<ToAddrBox {...makeProps({ index: 2, total: 3, duplicateOfIndex: 0 })} />);
    expect(screen.getByText("Same address as recipient 1")).toBeInTheDocument();
  });

  // Consensus refuses a zero-valued transparent output. Open, the row says so
  // in yellow beside the amount; folded, it is red like any row stopping the batch.
  describe("a transparent recipient at zero", () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const styles = require("../Send.module.css");
    const parsesAs = (addressKind: string) =>
      (native.parse_address as jest.Mock).mockResolvedValue(
        JSON.stringify({ status: "success", address_kind: addressKind, chain_name: "main" }),
      );

    it("asks for an amount, in yellow, while the row is open", async () => {
      parsesAs("transparent");
      const toaddr = Object.assign(new ToAddrClass(), { to: "t1abc", amount: 0 });
      render(<ToAddrBox {...makeProps({ toaddr })} />);
      expect(await screen.findByText("Transparent addresses need an amount")).toHaveClass(styles.helpWarn);
    });

    it("stops asking once there is an amount", async () => {
      parsesAs("transparent");
      const toaddr = Object.assign(new ToAddrClass(), { to: "t1abc", amount: 1 });
      render(<ToAddrBox {...makeProps({ toaddr })} />);
      await screen.findByText("Transparent");
      expect(screen.queryByText("Transparent addresses need an amount")).not.toBeInTheDocument();
    });

    // A shielded recipient may be sent nothing: a memo with no money is a message.
    it("does not ask a shielded recipient", async () => {
      parsesAs("unified");
      const toaddr = Object.assign(new ToAddrClass(), { to: "u1abc", amount: 0 });
      render(<ToAddrBox {...makeProps({ toaddr })} />);
      await screen.findByText("Unified");
      expect(screen.queryByText("Transparent addresses need an amount")).not.toBeInTheDocument();
    });

    it("shows the row in red once it is folded", async () => {
      parsesAs("transparent");
      const toaddr = Object.assign(new ToAddrClass(), { to: "t1abc", amount: 0 });
      render(<ToAddrBox {...makeProps({ toaddr, index: 1, total: 2, collapsed: true })} />);
      await waitFor(() => expect(screen.getByText(/ ZEC$/)).toHaveClass(styles.collapsedAmountBad));
    });
  });

  // Nothing to deliver: Send stays disabled, and the row says why.
  describe("a shielded recipient with no amount and no memo", () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const styles = require("../Send.module.css");
    const parsesAs = (addressKind: string) =>
      (native.parse_address as jest.Mock).mockResolvedValue(
        JSON.stringify({
          status: "success",
          address_kind: addressKind,
          chain_name: "main",
          receivers_available: ["orchard"],
        }),
      );

    it("asks for an amount or a memo, in yellow, while the row is open", async () => {
      parsesAs("unified");
      const toaddr = Object.assign(new ToAddrClass(), { to: "u1abc", amount: 0 });
      render(<ToAddrBox {...makeProps({ toaddr })} />);
      expect(await screen.findByText("Add an amount or a memo")).toHaveClass(styles.helpWarn);
    });

    it("stops asking once there is a memo", async () => {
      parsesAs("unified");
      const toaddr = Object.assign(new ToAddrClass(), { to: "u1abc", amount: 0, memo: "hello" });
      render(<ToAddrBox {...makeProps({ toaddr })} />);
      await screen.findByText("Unified");
      expect(screen.queryByText("Add an amount or a memo")).not.toBeInTheDocument();
    });

    it("stops asking once there is an amount", async () => {
      parsesAs("unified");
      const toaddr = Object.assign(new ToAddrClass(), { to: "u1abc", amount: 1 });
      render(<ToAddrBox {...makeProps({ toaddr })} />);
      await screen.findByText("Unified");
      expect(screen.queryByText("Add an amount or a memo")).not.toBeInTheDocument();
    });

    it("shows the row in red once it is folded", async () => {
      parsesAs("unified");
      const toaddr = Object.assign(new ToAddrClass(), { to: "u1abc", amount: 0 });
      render(<ToAddrBox {...makeProps({ toaddr, index: 1, total: 2, collapsed: true })} />);
      await waitFor(() => expect(screen.getByText(/ ZEC$/)).toHaveClass(styles.collapsedAmountBad));
    });
  });
});
