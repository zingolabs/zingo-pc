import { SwapStatusEnum, providerShortLabel } from "../../swap";
import type { SwapRecordType } from "../../swap";
import { ValueTransferKindEnum } from "../appstate";
import type ValueTransferClass from "../appstate/classes/ValueTransferClass";

type Translate = (key: string) => string;

/** The 0 ZEC note that carries a shielded deposit's memo, sent beside the payment. */
export const isMemoLeg = (leg: ValueTransferClass): boolean =>
  leg.type !== ValueTransferKindEnum.received && leg.amount === 0;

/** The deshield to the wallet's own transparent address before a memo deposit. */
export const isHop = (leg: ValueTransferClass, record: SwapRecordType): boolean => {
  const hops = record.broadcast?.allTxIds;
  return (
    leg.type === ValueTransferKindEnum.sendToSelf ||
    leg.type === ValueTransferKindEnum.texDeshield ||
    (!!hops && hops.length > 1 && hops[0] === leg.txid)
  );
};

/** What a leg was, in plain words: mobile's swapLegs.legName. */
export const legName = (leg: ValueTransferClass, record: SwapRecordType, t: Translate): string => {
  if (isHop(leg, record)) return t("swap.leg-to-self");
  if (leg.type !== ValueTransferKindEnum.received) {
    return `${t(isMemoLeg(leg) ? "swap.leg-memo-to" : "swap.leg-payment-to")} ${providerShortLabel(record.provider)}`;
  }
  return t(record.status === SwapStatusEnum.Completed ? "swap.leg-zec-received" : "swap.leg-refund");
};
