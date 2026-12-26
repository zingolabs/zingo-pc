// The main-process half of the saved addresses, reached in public/ directly.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { swapAddressesOf, pickSavedAddress, createBackgroundSlot } = require("../../public/savedAddress");

const ua = (address_index, encoded_address, kinds = { has_orchard: true }) => ({
  account: 0,
  address_index,
  encoded_address,
  has_orchard: false,
  has_sapling: false,
  has_transparent: false,
  ...kinds,
});

describe("savedAddress", () => {
  it("Tests that the swap addresses are a purchase's unified destination and a sale's refund, removed swaps included", () => {
    const set = swapAddressesOf([
      { direction: "inbound", destinationAddress: "u1buy" },
      { direction: "inbound", destinationAddress: "t1kept" },
      { direction: "outbound", destinationAddress: "bc1x", refundAddress: "u1refund", removedAtMs: 1 },
    ]);
    expect([...set].sort()).toEqual(["u1buy", "u1refund"]);
  });

  it("Tests that the newest unified address no swap made is picked, never a transparent-only one", () => {
    const addresses = [
      ua(0, "u1first"),
      ua(1, "u1second", { has_sapling: true }),
      ua(2, "u1swap"),
      ua(3, "u1tonly", { has_transparent: true }),
    ];
    expect(pickSavedAddress(addresses, new Set(["u1swap"]))).toBe("u1second");
  });

  it("Tests that nothing is picked when every address is a swap's", () => {
    expect(pickSavedAddress([ua(0, "u1swap")], new Set(["u1swap"]))).toBeUndefined();
  });

  it("Tests that a read waits for a sync open to finish and is skipped while Sync all holds the slot", async () => {
    const slot = createBackgroundSlot();
    const order = [];
    let release;
    const gate = new Promise((resolve) => (release = resolve));
    const opened = slot.open(() => gate.then(() => order.push("open")));
    const read = slot.borrow(async () => order.push("read"));
    release();
    await opened;
    expect(await read).toBe(false);
    await slot.close(async () => order.push("close"));
    expect(await slot.borrow(async () => order.push("read"))).toBe(true);
    expect(order).toEqual(["open", "close", "read"]);
  });
});
