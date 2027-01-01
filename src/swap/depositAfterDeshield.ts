import { BroadcastStatusEnum } from "./enums/BroadcastStatusEnum";
import type { SwapRecordType } from "./types/SwapRecordType";
import { toFfiError } from "../rpc/ffi";

/**
 * A swap deposit that involves a deshield already sent: the first
 * transaction, the deshield to the wallet's own transparent address, went out
 * and the second, the OP_RETURN payment to the vault, did not.
 *
 * `failed` is the deposit just sent, and resuming finishes it from the second
 * step; sending it again would deshield a second time for the same swap.
 * `pending` is a refusal: an earlier deposit waits to resume, and
 * `deshieldTxId` is that one's, which may belong to another swap.
 */
export class DepositAfterDeshieldError extends Error {
  readonly kind: "failed" | "pending";
  readonly deshieldTxId: string;
  /** The OP_RETURN transaction, when it was built but not transmitted. */
  readonly opReturnTxId?: string;

  constructor(message: string, kind: "failed" | "pending", deshieldTxId: string, opReturnTxId?: string) {
    super(message);
    this.name = "DepositAfterDeshieldError";
    this.kind = kind;
    this.deshieldTxId = deshieldTxId;
    this.opReturnTxId = opReturnTxId;
  }
}

/**
 * The txids `send_swap_deposit` or `resume_swap_deposit` answers. A
 * rejection that involves a deshield already sent is rethrown as
 * `DepositAfterDeshieldError`; any other passes as it came.
 */
export async function depositTxIds(deposit: Promise<string>): Promise<string[]> {
  let answer: string;
  try {
    answer = await deposit;
  } catch (rejection) {
    const failure = toFfiError(rejection);
    if (failure.afterDeshield) {
      throw new DepositAfterDeshieldError(
        failure.message,
        failure.afterDeshield.kind,
        failure.afterDeshield.deshieldTxid,
        failure.afterDeshield.opReturnTxid,
      );
    }
    throw rejection;
  }
  const parsed: { txids?: string[] } = JSON.parse(answer);
  return parsed.txids ?? [];
}

/** The deshield txid in the answer of `pending_swap_deposit`, if one waits. */
export function pendingDeshieldTxId(answer: string): string | undefined {
  const parsed: { deshield_txid?: string | null } = JSON.parse(answer);
  return parsed.deshield_txid ?? undefined;
}

/** The deshield of a sale whose deposit stopped after it, if this one did. */
export function recordDeshieldTxId(record: SwapRecordType): string | undefined {
  const broadcast = record.broadcast;
  if (broadcast?.status !== BroadcastStatusEnum.PendingBroadcast || broadcast.txId) return undefined;
  return broadcast.allTxIds?.[0];
}
