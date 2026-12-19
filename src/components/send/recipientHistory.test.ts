import { ValueTransferClass, ValueTransferKindEnum, ValueTransferStatusEnum } from "../appstate";
import { lookalikeOf, paymentsTo } from "./recipientHistory";

const transfer = (
  address: string,
  time: number,
  { type = ValueTransferKindEnum.sent, status = ValueTransferStatusEnum.confirmed, txid = `tx${time}` } = {},
) => new ValueTransferClass(type, 10, 1, status, txid, time, 1, address);

describe("paymentsTo", () => {
  it("Tests that only payments sent to exactly this address count, with the latest time", () => {
    const transfers = [
      transfer("u1alice", 300),
      transfer("u1alice", 100),
      transfer("u1bob", 900),
      transfer("u1alice", 800, { type: ValueTransferKindEnum.received }),
    ];
    expect(paymentsTo("u1alice", transfers)).toEqual({ count: 2, last: 300 });
  });

  it("Tests that a failed payment does not count, and two outputs of one transaction count once", () => {
    const transfers = [
      transfer("u1alice", 900, { status: ValueTransferStatusEnum.failed }),
      transfer("u1alice", 100, { txid: "same" }),
      transfer("u1alice", 100, { txid: "same" }),
    ];
    expect(paymentsTo("u1alice", transfers)).toEqual({ count: 1, last: 100 });
    expect(paymentsTo("u1carol", transfers)).toEqual({ count: 0, last: 0 });
  });
});

describe("lookalikeOf", () => {
  const known = "u1abcdMIDDLEONEwxyz";

  it("Tests that an address with the same start and end but another middle is found", () => {
    expect(lookalikeOf("u1abcdMIDDLETWOwxyz", ["u1other000000000", known])).toBe(known);
  });

  it("Tests that the known address itself is not a lookalike", () => {
    expect(lookalikeOf(known, [known])).toBeUndefined();
  });

  it("Tests that a match at one side only is not a lookalike", () => {
    expect(lookalikeOf("u1abcdMIDDLETWOwxyq", [known])).toBeUndefined();
    expect(lookalikeOf("u1abceMIDDLETWOwxyz", [known])).toBeUndefined();
  });

  it("Tests that text too short to be an address matches nothing", () => {
    expect(lookalikeOf("u1abcd", ["u1abcdwxyz"])).toBeUndefined();
    expect(lookalikeOf("", [""])).toBeUndefined();
  });
});
