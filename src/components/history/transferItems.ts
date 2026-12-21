import { ValueTransferClass, ValueTransferKindEnum } from "../appstate";
import type { TransferItem } from "./components/TransferRow";

/**
 * One item per line. zingolib reports a send to several recipients as one
 * transfer per recipient of the same transaction; they read as one send, with
 * its recipients in the detail. Keyed by what a line is, not where it sits, so
 * an arriving transfer does not remount every row below it.
 */
export function toItems(vts: ValueTransferClass[]): TransferItem[] {
  const items: TransferItem[] = [];
  const sendOf = new Map<string, TransferItem>();
  const seen = new Map<string, number>();
  for (const vt of vts) {
    if (vt.type === ValueTransferKindEnum.sent && vt.txid) {
      const send = sendOf.get(vt.txid);
      if (send) {
        send.recipients = [...(send.recipients ?? [send.vt]), vt];
        continue;
      }
    }
    const base = `${vt.type}-${vt.txid}-${vt.address ?? ""}-${vt.swapRecordId ?? ""}`;
    const repeat = seen.get(base) ?? 0;
    seen.set(base, repeat + 1);
    const item: TransferItem = { key: repeat === 0 ? base : `${base}-${repeat}`, vt };
    if (vt.type === ValueTransferKindEnum.sent && vt.txid) sendOf.set(vt.txid, item);
    items.push(item);
  }
  return items;
}
