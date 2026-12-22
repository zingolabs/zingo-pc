import { ValueTransferClass, ValueTransferKindEnum, ValueTransferStatusEnum } from "../appstate";
import { SwapStatusEnum } from "../../swap/enums/SwapStatusEnum";

/**
 * The words a transfer is listed under, as i18n keys: the same reading as
 * `Utils.VTTypeWithConfirmations`.
 */

/**
 * A swap's state, read from its record's own status: the transfer status
 * cannot tell a deposit still awaited from one the provider is processing.
 * `refunding` is a purchase paid after it expired, on its way back whatever
 * the status says; `depositSent`, one the user said they paid.
 */
export function swapStatusKey(status: string | undefined, refunding: boolean, depositSent: boolean): string {
  if (refunding) return "history.swap-refunding";
  switch (status) {
    case SwapStatusEnum.AwaitingExternalDeposit:
      return depositSent ? "history.swap-looking" : "history.swap-awaiting";
    case SwapStatusEnum.PendingDeposit:
      return "history.swap-depositing";
    case SwapStatusEnum.IncompleteDeposit:
      return "history.swap-incomplete";
    case SwapStatusEnum.Pending:
      return "history.swap-swapping";
    case SwapStatusEnum.Processing:
      return "history.swap-processing";
    case SwapStatusEnum.Completed:
      return "history.swap-done";
    case SwapStatusEnum.Failed:
      return "history.swap-failed";
    case SwapStatusEnum.Refunded:
      return "history.swap-refunded";
    case SwapStatusEnum.Expired:
      return "history.swap-expired";
    default:
      return "history.kind-swap";
  }
}

const swapTitleKey = (vt: ValueTransferClass): string =>
  swapStatusKey(vt.swapStatus, !!vt.swapRefunding, !!vt.swapDepositSent);

/** A Maya deposit's memo goes out as a 0 ZEC note: a send with nothing in it. */
export const isMemoOnly = (vt: ValueTransferClass): boolean =>
  vt.type === ValueTransferKindEnum.sent && vt.amount === 0;

/** What the transfer is, and how far along: "Sent", "Receiving…", "Swapped". */
export function transferTitleKey(vt: ValueTransferClass): string {
  if (vt.type === ValueTransferKindEnum.swap) return swapTitleKey(vt);
  const failed = vt.status === ValueTransferStatusEnum.failed;
  const settled = vt.confirmations > 0;
  switch (vt.type) {
    case ValueTransferKindEnum.sent:
      if (failed) return "history.kind-send-failed";
      if (isMemoOnly(vt) && settled) return "history.memo-sent";
      return settled ? "history.kind-sent" : "history.kind-sending";
    case ValueTransferKindEnum.received:
      if (failed) return "history.kind-receive-failed";
      return settled ? "history.kind-received" : "history.kind-receiving";
    case ValueTransferKindEnum.shield:
      if (failed) return "history.kind-shield-failed";
      return settled ? "history.kind-shield" : "history.kind-shielding";
    case ValueTransferKindEnum.memoToSelf:
      return settled ? "history.kind-memo-self" : "history.kind-self-sending";
    case ValueTransferKindEnum.sendToSelf:
      return settled ? "history.kind-send-self" : "history.kind-self-sending";
    case ValueTransferKindEnum.texDeshield:
      return settled ? "history.kind-tex-step" : "history.kind-self-sending";
    case ValueTransferKindEnum.rejection:
      return settled ? "history.kind-rejection" : "history.kind-sending";
    case ValueTransferKindEnum.migration:
      return settled ? "history.kind-migration" : "history.kind-migrating";
    default:
      return "history.kind-sent";
  }
}

export type TransferState = "failed" | "confirmed" | "pending";

export const transferState = (vt: ValueTransferClass): TransferState =>
  vt.status === ValueTransferStatusEnum.failed
    ? "failed"
    : vt.status === ValueTransferStatusEnum.confirmed
      ? "confirmed"
      : "pending";

/**
 * The status pill's words. A Zcash transaction on its way says where it is;
 * a swap row is not on its way into a block, so it is only pending.
 */
export function transferStateKey(vt: ValueTransferClass): string {
  switch (vt.status) {
    case ValueTransferStatusEnum.failed:
      return "history.state-failed";
    case ValueTransferStatusEnum.confirmed:
      return "history.confirmed";
    default:
      if (vt.type === ValueTransferKindEnum.swap) return "dashboard.pending";
      return vt.status === ValueTransferStatusEnum.calculated
        ? "history.calculated"
        : vt.status === ValueTransferStatusEnum.transmitted
          ? "history.transmitted"
          : vt.status === ValueTransferStatusEnum.mempool
            ? "history.in-mempool"
            : "dashboard.pending";
  }
}

/** The memo with its reply-to address taken off the end, as Send writes it. */
export function splitReplyTo(memos: string[] | undefined): { memo: string; replyTo: string } {
  const all: string = (memos ?? []).join("");
  const marker = "\nReply to: \n";
  const at = all.lastIndexOf(marker);
  if (at < 0) return { memo: (memos ?? []).filter((m) => !!m).join("\n"), replyTo: "" };
  return { memo: all.slice(0, at), replyTo: all.slice(at + marker.length) };
}
