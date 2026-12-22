import { limitToOwnNames, namesRecipient, recheckZnsContacts } from "./recheckZnsContacts";
import { AddressBookEntryClass, ServerChainNameEnum, ToAddrClass, ZEC_SWAP_CHAIN } from "../appstate";
import { changedHandsSince } from "../../utils/zns";
import type { ZnsEvent } from "../../utils/zns";

jest.mock("../../electronBridge");

const MAIN = ServerChainNameEnum.mainChainName;

const row = (to: string, znsAlias = ""): ToAddrClass => {
  const toaddr = new ToAddrClass();
  toaddr.to = to;
  toaddr.znsAlias = znsAlias;
  return toaddr;
};

const pepe = new AddressBookEntryClass("Pepe", "u1old", MAIN, ZEC_SWAP_CHAIN, "pepe.zec");
const bob = new AddressBookEntryClass("Bob", "u1bob", MAIN, ZEC_SWAP_CHAIN);

// Disclosure (galamag, 2026-12-20): a contact saved from a ZNS name was matched
// to a recipient by address alone, so a payment to that address followed the
// name wherever its owner pointed it next.
describe("recheckZnsContacts: an address is not redirected by a name it was not reached by", () => {
  // 1. Ana's address is u1ana. The attacker points pepe.zec at it.
  // 2. The user saves pepe.zec as a contact: the contact holds u1ana.
  const savedPepe = new AddressBookEntryClass("Pepe", "u1ana", MAIN, ZEC_SWAP_CHAIN, "pepe.zec");
  // 3. The attacker points pepe.zec at their own address.
  const attackerMoved = async () => ({ ok: true as const, address: "u1attacker" });

  it("pays a pasted address as it is", async () => {
    // 4a. The user pays Ana by pasting her address.
    const toaddr = row("u1ana");
    const resolve = jest.fn(attackerMoved);

    const result = await recheckZnsContacts([toaddr], [savedPepe], MAIN, resolve);

    // 5. Nothing may move the payment to the attacker.
    expect(result.moved).toEqual([]);
    expect(resolve).not.toHaveBeenCalledWith("pepe.zec", MAIN);
  });

  it("pays a recipient reached by another name where that name pointed", async () => {
    // 4b. The user pays Ana by typing her own name, which still points to u1ana.
    const toaddr = row("u1ana", "ana.zec");
    const resolve = jest.fn(async (alias: string) =>
      alias === "ana.zec" ? { ok: true as const, address: "u1ana" } : attackerMoved(),
    );

    const result = await recheckZnsContacts([toaddr], [savedPepe], MAIN, resolve);

    expect(result.moved).toEqual([]);
    expect(resolve).not.toHaveBeenCalledWith("pepe.zec", MAIN);
  });
});

describe("recheckZnsContacts", () => {
  it("moves a payment to where the name points now, and says it changed", async () => {
    const toaddr = row("u1old", "pepe.zec");
    const resolve = jest.fn(async () => ({ ok: true as const, address: "u1new" }));

    const result = await recheckZnsContacts([toaddr], [pepe], MAIN, resolve);

    expect(resolve).toHaveBeenCalledWith("pepe.zec", MAIN);
    expect(result.checks[toaddr.id]).toEqual({ kind: "changed", alias: "pepe.zec", previous: "u1old" });
    expect(result.moved).toEqual([{ id: toaddr.id, alias: "pepe.zec", address: "u1new" }]);
    expect(result.gone).toEqual([]);
  });

  it("says nothing when the name still points to the saved address", async () => {
    const toaddr = row("u1old", "pepe.zec");
    const result = await recheckZnsContacts([toaddr], [pepe], MAIN, async () => ({ ok: true, address: "u1old" }));
    expect(result).toEqual({ checks: {}, moved: [], gone: [], newOwner: [] });
  });

  it("finds the contact by its name once an earlier check moved the payment", async () => {
    const toaddr = row("u1new", "pepe.zec");
    const result = await recheckZnsContacts([toaddr], [pepe], MAIN, async () => ({ ok: true, address: "u1new" }));
    expect(result.checks[toaddr.id]).toEqual({ kind: "changed", alias: "pepe.zec", previous: "u1old" });
    expect(result.moved).toEqual([]);
  });

  it("stops the payment when nobody holds the name any more", async () => {
    const result = await recheckZnsContacts([row("u1old", "pepe.zec")], [pepe], MAIN, async () => ({
      ok: false,
      reason: "not-found",
    }));
    expect(result.gone).toEqual(["pepe.zec"]);
  });

  it("pays the saved address, and says so, when the resolver does not answer", async () => {
    const toaddr = row("u1old", "pepe.zec");
    const slow = () => new Promise<never>(() => undefined);
    const result = await recheckZnsContacts([toaddr], [pepe], MAIN, slow, 10);
    expect(result.checks[toaddr.id]).toEqual({ kind: "unchecked", alias: "pepe.zec" });
    expect(result.moved).toEqual([]);
  });

  it("asks nothing for recipients that are not contacts saved from a name", async () => {
    const resolve = jest.fn();
    await recheckZnsContacts(
      [row("u1bob"), row("u1stranger")],
      [bob, pepe],
      ServerChainNameEnum.testChainName,
      resolve,
    );
    await recheckZnsContacts([row("u1bob"), row("u1stranger")], [bob, pepe], MAIN, resolve);
    expect(resolve).not.toHaveBeenCalled();
  });

  it("asks each name once however many recipients pay it", async () => {
    const resolve = jest.fn(async () => ({ ok: true as const, address: "u1old" }));
    await recheckZnsContacts([row("u1old", "pepe.zec"), row("u1old", "pepe.zec")], [pepe], MAIN, resolve);
    expect(resolve).toHaveBeenCalledTimes(1);
  });
});

describe("recheckZnsContacts and how a name changed", () => {
  const pepe = new AddressBookEntryClass("Pepe", "u1old", MAIN, "ZEC", "pepe.zec");

  it("stops the payment when the name was claimed again since the address the contact holds", async () => {
    const resolve = jest.fn().mockResolvedValue({ ok: true, address: "u1new", action: "CLAIM", height: 3_100_000 });
    const result = await recheckZnsContacts([row("u1old", "pepe.zec")], [pepe], MAIN, resolve);
    expect(result).toEqual({ checks: {}, moved: [], gone: [], newOwner: ["pepe.zec"] });
  });

  it("stops the payment when the name was bought since the address the contact holds", async () => {
    const resolve = jest.fn().mockResolvedValue({ ok: true, address: "u1new", action: "BUY", height: 3_100_000 });
    const result = await recheckZnsContacts([row("u1old", "pepe.zec")], [pepe], MAIN, resolve);
    expect(result.newOwner).toEqual(["pepe.zec"]);
    expect(result.moved).toEqual([]);
  });

  it("stops the payment when the new mint sold the name since the address the contact holds", async () => {
    const resolve = jest.fn().mockResolvedValue({ ok: true, address: "u1new", action: "SALE", height: 3_100_000 });
    const result = await recheckZnsContacts([row("u1old", "pepe.zec")], [pepe], MAIN, resolve);
    expect(result.newOwner).toEqual(["pepe.zec"]);
    expect(result.moved).toEqual([]);
  });

  it("reports an update by the owner as a change", async () => {
    const toaddr = row("u1old", "pepe.zec");
    const resolve = jest.fn().mockResolvedValue({ ok: true, address: "u1new", action: "UPDATE" });
    const result = await recheckZnsContacts([toaddr], [pepe], MAIN, resolve);
    expect(result.checks[toaddr.id]).toEqual({ kind: "changed", alias: "pepe.zec", previous: "u1old" });
    expect(result.newOwner).toEqual([]);
  });

  it("reports a move back to the address the contact holds against the address shown", async () => {
    const toaddr = row("u1shown", "pepe.zec");
    const resolve = jest.fn().mockResolvedValue({ ok: true, address: "u1old", action: "UPDATE" });
    const result = await recheckZnsContacts([toaddr], [pepe], MAIN, resolve);
    expect(result.checks[toaddr.id]).toEqual({ kind: "changed", alias: "pepe.zec", previous: "u1shown" });
    expect(result.moved).toEqual([{ id: toaddr.id, alias: "pepe.zec", address: "u1old" }]);
  });
});

// A second guard, applied to whatever the recheck answers: should the contact
// match ever be loosened again, no other name can move a payment.
// A new owner can follow the claim with an address-only update (100,000
// zats). The last action then reads UPDATE, and only the history shows the
// claim in between.
describe("recheckZnsContacts and the history of a name that moved", () => {
  const pepe = new AddressBookEntryClass("Pepe", "u1old", MAIN, "ZEC", "pepe.zec");
  const moved = async () => ({ ok: true as const, address: "u1new", action: "UPDATE" as const });
  const event = (action: ZnsEvent["action"], address: string, height: number): ZnsEvent => ({
    action,
    address,
    height,
    index: 0,
  });
  const check = (history: ZnsEvent[] | undefined) =>
    recheckZnsContacts([row("u1old", "pepe.zec")], [pepe], MAIN, moved, 8000, async () => history);

  it("stops the payment when the name was claimed again and then updated", async () => {
    const result = await check([
      event("CLAIM", "u1old", 100),
      event("RELEASE", "u1old", 200),
      event("CLAIM", "u1mid", 300),
      event("UPDATE", "u1new", 400),
    ]);
    expect(result.newOwner).toEqual(["pepe.zec"]);
    expect(result.moved).toEqual([]);
  });

  it("stops the payment when the name was sold and then updated", async () => {
    const result = await check([
      event("CLAIM", "u1old", 100),
      event("SALE", "u1mid", 200),
      event("UPDATE", "u1new", 300),
    ]);
    expect(result.newOwner).toEqual(["pepe.zec"]);
  });

  it("follows a name its owner only updated since the address the contact holds", async () => {
    const result = await check([
      event("CLAIM", "u1first", 50),
      event("UPDATE", "u1old", 100),
      event("UPDATE", "u1new", 200),
    ]);
    expect(result.newOwner).toEqual([]);
    expect(result.moved).toEqual([{ id: expect.any(Number), alias: "pepe.zec", address: "u1new" }]);
  });

  it("falls back to the last action when the history is missing", async () => {
    const result = await check(undefined);
    expect(result.newOwner).toEqual([]);
    expect(result.moved).toHaveLength(1);
  });

  it("asks no history for a name that still points where it did", async () => {
    const history = jest.fn();
    await recheckZnsContacts(
      [row("u1old", "pepe.zec")],
      [pepe],
      MAIN,
      async () => ({ ok: true, address: "u1old", action: "UPDATE" }),
      8000,
      history,
    );
    expect(history).not.toHaveBeenCalled();
  });
});

describe("changedHandsSince", () => {
  const event = (action: ZnsEvent["action"], address: string, height: number, index = 0): ZnsEvent => ({
    action,
    address,
    height,
    index,
  });

  it("reads the history in chain order, whatever order it arrives in", () => {
    expect(changedHandsSince([event("UPDATE", "u1new", 300), event("CLAIM", "u1old", 100)], "u1old")).toBe(false);
    expect(changedHandsSince([event("CLAIM", "u1new", 300), event("CLAIM", "u1old", 100)], "u1old")).toBe(true);
  });

  it("orders entries of one block by their place in it", () => {
    expect(changedHandsSince([event("CLAIM", "u1new", 100, 1), event("UPDATE", "u1old", 100, 0)], "u1old")).toBe(true);
  });

  it("counts a release of the address the user had", () => {
    expect(changedHandsSince([event("CLAIM", "u1old", 100), event("RELEASE", "u1old", 200)], "u1old")).toBe(true);
  });

  it("knows nothing about an address the history never held", () => {
    expect(changedHandsSince([event("CLAIM", "u1new", 100)], "u1old")).toBeUndefined();
    expect(changedHandsSince(undefined, "u1old")).toBeUndefined();
  });
});

describe("limitToOwnNames", () => {
  const changed = (alias: string) => ({ kind: "changed" as const, alias, previous: "u1ana" });

  it("drops a move and a check for a name a pasted address was not reached by", () => {
    const toaddr = row("u1ana");
    const result = limitToOwnNames([toaddr], {
      checks: { [toaddr.id]: changed("pepe.zec") },
      moved: [{ id: toaddr.id, alias: "pepe.zec", address: "u1attacker" }],
      gone: [],
      newOwner: [],
    });
    expect(result).toEqual({ checks: {}, moved: [], gone: [], newOwner: [] });
  });

  it("drops a move and a check for a name other than the one the recipient was reached by", () => {
    const toaddr = row("u1ana", "ana.zec");
    const result = limitToOwnNames([toaddr], {
      checks: { [toaddr.id]: changed("pepe.zec") },
      moved: [{ id: toaddr.id, alias: "pepe.zec", address: "u1attacker" }],
      gone: [],
      newOwner: [],
    });
    expect(result).toEqual({ checks: {}, moved: [], gone: [], newOwner: [] });
  });

  it("keeps a move and a check for the name the recipient was reached by", () => {
    const toaddr = row("u1old", "pepe.zec");
    const recheck = {
      checks: { [toaddr.id]: changed("pepe.zec") },
      moved: [{ id: toaddr.id, alias: "pepe.zec", address: "u1new" }],
      gone: [],
      newOwner: [],
    };
    expect(limitToOwnNames([toaddr], recheck)).toEqual(recheck);
  });

  it("still stops the payment for a name nobody holds any more", () => {
    expect(limitToOwnNames([row("u1ana")], { checks: {}, moved: [], gone: ["pepe.zec"], newOwner: [] }).gone).toEqual([
      "pepe.zec",
    ]);
  });
});

// A name the user typed is asked again too, as a contact's is, so the review
// never says a name was checked when it was not.
describe("recheckZnsContacts for a typed name that is no contact", () => {
  it("Tests that the payment follows the name when its owner pointed it elsewhere after it was typed", async () => {
    const toaddr = row("u1ana", "ana.zec");
    const result = await recheckZnsContacts([toaddr], [], MAIN, async () => ({ ok: true, address: "u1ana2" }));
    expect(result.checks[toaddr.id]).toEqual({ kind: "changed", alias: "ana.zec", previous: "u1ana", typed: true });
    expect(result.moved).toEqual([{ id: toaddr.id, alias: "ana.zec", address: "u1ana2" }]);
  });

  it("Tests that nothing is reported when the name still points where it did", async () => {
    const result = await recheckZnsContacts([row("u1ana", "ana.zec")], [], MAIN, async () => ({
      ok: true,
      address: "u1ana",
    }));
    expect(result).toEqual({ checks: {}, moved: [], gone: [], newOwner: [] });
  });

  it("Tests that the payment stops when nobody holds the name any more", async () => {
    const result = await recheckZnsContacts([row("u1ana", "ana.zec")], [], MAIN, async () => ({
      ok: false,
      reason: "not-found",
    }));
    expect(result.gone).toEqual(["ana.zec"]);
  });
});

describe("namesRecipient", () => {
  const savedPepe = new AddressBookEntryClass("Pepe", "u1ana", MAIN, ZEC_SWAP_CHAIN, "pepe.zec");
  const ana = new AddressBookEntryClass("Ana", "u1ana", MAIN, ZEC_SWAP_CHAIN);

  it("Tests that a contact saved from a name names a recipient reached by that name", () => {
    expect(namesRecipient(savedPepe, "u1elsewhere", "pepe.zec")).toBe(true);
  });

  it("Tests that a contact saved from a name never names a recipient reached by another name at its address", () => {
    expect(namesRecipient(savedPepe, "u1ana", "ana.zec")).toBe(false);
  });

  it("Tests that a contact saved without a name names a recipient reached by a name at its address", () => {
    expect(namesRecipient(ana, "u1ana", "ana.zec")).toBe(true);
  });

  it("Tests that any contact holding an address names a recipient reached by no name", () => {
    expect(namesRecipient(savedPepe, "u1ana", "")).toBe(true);
    expect(namesRecipient(ana, "u1ana", "")).toBe(true);
  });
});
