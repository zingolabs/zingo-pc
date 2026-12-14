import { AddressBookEntryClass, ValueTransferClass, ValueTransferKindEnum, ValueTransferStatusEnum } from "../appstate";
import { contactTone } from "../addressBook/contactKind";
import { buildInsight, feeTotal, groupTotal, niceTop, weekEnd, weekStart } from "./insightModel";

jest.mock("../../electronBridge");

const NOW = new Date(2026, 9, 14, 12);
const DAY = 24 * 60 * 60;
const nowSec = NOW.getTime() / 1000;

const sent = (address: string, amount: number, daysAgo: number, txid = `${address}-${daysAgo}`, memo = "", fee = 0) =>
  ({
    txid,
    type: ValueTransferKindEnum.sent,
    confirmations: 10,
    blockheight: 1,
    time: nowSec - daysAgo * DAY,
    address,
    amount,
    fee,
    memos: memo ? [memo] : undefined,
    status: ValueTransferStatusEnum.confirmed,
  }) as ValueTransferClass;

describe("buildInsight", () => {
  it("Tests that the five largest recipients keep their own group and the rest join Others when more than five were paid", () => {
    const transfers = ["a", "b", "c", "d", "e", "f", "g"].map((a, i) => sent(`u1${a}`, 10 - i, 1));
    const insight = buildInsight(transfers, [], NOW);
    expect(insight.groups).toHaveLength(6);
    expect(insight.groups[0]).toMatchObject({ kind: "recipient", address: "u1a" });
    expect(insight.groups[5]).toEqual({ kind: "others", count: 2, tone: "neutral" });
    expect(groupTotal(insight, 5, 0, insight.weeks - 1).amount).toBe(9);
  });

  it("Tests that a contact keeps its name and colour when the book holds its address", () => {
    const insight = buildInsight([sent("u1ana", 1, 1)], [new AddressBookEntryClass("Ana", "u1ana")], NOW);
    expect(insight.groups[0]).toMatchObject({ name: "Ana", contact: true, tone: contactTone("Ana") });
  });

  it("Tests that an own wallet tag joins the contact's name when the address has both", () => {
    const tag = Object.assign(new AddressBookEntryClass("Savings", "u1ana"), { own: true });
    const insight = buildInsight([sent("u1ana", 1, 1)], [tag, new AddressBookEntryClass("Ana", "u1ana")], NOW);
    expect(insight.groups[0]).toMatchObject({ name: "Savings / Ana", contact: true, tone: contactTone("Ana") });
  });

  it("Tests that unsaved recipients take the categories no contact in the top uses when contacts are mixed in", () => {
    const anaTone = contactTone("Ana");
    const insight = buildInsight(
      [sent("u1ana", 5, 1), sent("u1x", 4, 1), sent("u1y", 3, 1)],
      [new AddressBookEntryClass("Ana", "u1ana")],
      NOW,
    );
    const tones = insight.groups.map((g) => g.tone);
    expect(tones[0]).toBe(anaTone);
    expect(tones.slice(1)).not.toContain(anaTone);
    expect(new Set(tones).size).toBe(3);
  });

  it("Tests that sends land in their week and receipts and failures stay out when the history mixes them", () => {
    const received = Object.assign(sent("u1x", 5, 1), { type: ValueTransferKindEnum.received });
    const failed = Object.assign(sent("u1x", 7, 1, "bad"), { status: ValueTransferStatusEnum.failed });
    const insight = buildInsight([sent("u1x", 1, 1, "t1", "hi"), sent("u1x", 2, 20), received, failed], [], NOW);
    const last = insight.weeks - 1;
    expect(insight.weeks).toBe(4);
    expect(insight.cells[0][last]).toEqual({ amount: 1, sends: 1, bytes: 2 });
    expect(insight.cells[0][last - 2].amount).toBe(2);
  });

  it("Tests that memo bytes count UTF-8 bytes when the memo is not ASCII", () => {
    const insight = buildInsight([sent("u1x", 1, 1, "t1", "ñ€")], [], NOW);
    expect(insight.cells[0][insight.weeks - 1].bytes).toBe(5);
  });

  it("Tests that one transaction counts as one send per recipient when it has several outputs to that recipient", () => {
    const insight = buildInsight([sent("u1x", 1, 1, "same"), sent("u1x", 1, 1, "same")], [], NOW);
    expect(insight.cells[0][insight.weeks - 1].sends).toBe(1);
  });

  it("Tests that a transaction's fee counts once when it paid several recipients", () => {
    const insight = buildInsight(
      [sent("u1x", 1, 1, "tx", "", 0.0001), sent("u1y", 1, 1, "tx", "", 0.0001), sent("u1y", 1, 10, "tx2", "", 0.0002)],
      [],
      NOW,
    );
    const all = feeTotal(insight, 0, insight.weeks - 1);
    expect(all.amount).toBeCloseTo(0.0003);
    expect(all.txs).toBe(2);
    expect(feeTotal(insight, insight.weeks - 1, insight.weeks - 1)).toEqual({ amount: 0.0001, txs: 1 });
  });

  it("Tests that a week runs from its first day to its last when labelled", () => {
    const insight = buildInsight([], [], NOW);
    const last = insight.weeks - 1;
    expect(weekEnd(insight, last).getDate()).toBe(14);
    expect(weekStart(insight, last).getDate()).toBe(8);
  });
});

describe("niceTop", () => {
  it("Tests that the axis top rounds up to 1, 2, 2.5 or 5 times a power of ten when the metric is the amount", () => {
    expect(niceTop(1.7, "amount")).toBe(2);
    expect(niceTop(2.2, "amount")).toBe(2.5);
    expect(niceTop(3, "sends")).toBe(4);
  });
});
