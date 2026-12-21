import { ValueTransferClass, ValueTransferKindEnum, ValueTransferStatusEnum } from "../appstate";
import { SwapStatusEnum } from "../../swap";
import type { SwapRecordType } from "../../swap";
import { legName } from "./swapLegs";

jest.mock("../../electronBridge");

const t = (key: string): string => key;
const leg = (type: ValueTransferKindEnum, amount: number, txid: string) =>
  new ValueTransferClass(type, 1, 1, ValueTransferStatusEnum.confirmed, txid, 1, amount, "t1x");
const record = (status: SwapStatusEnum, allTxIds?: string[]) =>
  ({
    provider: "MAYACHAIN",
    status,
    broadcast: allTxIds ? { txId: allTxIds[allTxIds.length - 1], allTxIds } : undefined,
  }) as unknown as SwapRecordType;

describe("legName", () => {
  it("Tests that a deposit is named after the provider, and its 0 ZEC note as the memo", () => {
    const r = record(SwapStatusEnum.Completed);
    expect(legName(leg(ValueTransferKindEnum.sent, 1, "a"), r, t)).toMatch(/^swap\.leg-payment-to /);
    expect(legName(leg(ValueTransferKindEnum.sent, 0, "a"), r, t)).toMatch(/^swap\.leg-memo-to /);
  });

  it("Tests that the first of several broadcasts is the hop to the wallet itself", () => {
    expect(legName(leg(ValueTransferKindEnum.sent, 1, "a"), record(SwapStatusEnum.Completed, ["a", "b"]), t)).toBe(
      "swap.leg-to-self",
    );
  });

  it("Tests that ZEC coming in is the payout when completed and a refund otherwise", () => {
    expect(legName(leg(ValueTransferKindEnum.received, 1, "c"), record(SwapStatusEnum.Completed), t)).toBe(
      "swap.leg-zec-received",
    );
    expect(legName(leg(ValueTransferKindEnum.received, 1, "c"), record(SwapStatusEnum.Refunded), t)).toBe(
      "swap.leg-refund",
    );
  });
});
