import { mineEntries } from "./mineEntries";

const kinds = { unified: "Unified", transparent: "Transparent" };

describe("mineEntries", () => {
  it("Tests that the addresses are named by kind, number and tag when there are several", () => {
    const tagged = (address: string) => (address === "u1b" ? "Payroll" : "");
    expect(mineEntries(["u1a", "u1b"], ["t1a"], tagged, kinds, "")).toEqual([
      { address: "u1a", name: "Unified 1", current: false, transparent: false },
      { address: "u1b", name: "Unified 2 · Payroll", current: true, transparent: false },
      { address: "t1a", name: "Transparent", current: false, transparent: true },
    ]);
  });

  it("Tests that a search keeps the addresses whose name or address matches", () => {
    expect(mineEntries(["u1a", "u1b"], ["t1zz"], () => "", kinds, "ZZ").map((m) => m.address)).toEqual(["t1zz"]);
  });
});
