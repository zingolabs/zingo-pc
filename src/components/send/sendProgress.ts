import { ValueTransferClass, ValueTransferKindEnum, ValueTransferStatusEnum } from "../appstate";
import { toFfiError } from "../../rpc/ffi";

/** The confirmations after which a send is told as sent. */
export const MIN_CONFIRMATIONS: number = 3;

/** The steps a send is told in: Creating, Through NYM or to the server, In the mempool, Confirming, Sent. */
export const STEPS = ["build", "nym", "pool", "conf", "done"] as const;
export type SendStep = (typeof STEPS)[number];

/** Where a send stopped: before its transactions existed, on its way to the network, or turned away by the node. */
export type SendStage = "create" | "send" | "rejected";

/** Where a send stopped; `expired` failed after it went out. */
export type FailStage = SendStage | "expired";

/**
 * What the progress shows: a step and the transactions it follows, or where
 * it failed, with the transactions that failed and whether some went on (a
 * TEX send whose payment failed after its hop went out).
 */
export type SendView =
  | { kind: "progress"; step: SendStep; confirmations: number; rows: ValueTransferClass[] }
  | { kind: "failed"; stage: FailStage; rows: ValueTransferClass[]; partial: boolean };

/**
 * A node's refusal the wallet could only pass on as text: a reject code
 * inside a gRPC status, as in "18: bad-txns-…", or "code -25: failed to
 * validate". A refusal the node answered in its reply arrives typed, as the
 * failure's `reject`.
 */
const NODE_REJECT: RegExp = /\bcode -?\d+: |\b\d{1,3}: [a-z][\w-]*/;

/**
 * Where a send stopped, read from what the wallet rejected with. A
 * `Transmission` failure means the transactions were created and did not go
 * out; any other stopped before that.
 */
export const sendStage = (rejection: unknown): SendStage => {
  const failure = toFfiError(rejection);
  if (failure.code !== "Transmission") return "create";
  return failure.reject || NODE_REJECT.test(failure.message) ? "rejected" : "send";
};

/** Now, in the seconds a value transfer's `time` counts in. */
export const nowSeconds = (): number => Math.floor(Date.now() / 1000);

/** The kinds a send of this wallet leaves in History. */
const OWN: readonly ValueTransferKindEnum[] = [
  ValueTransferKindEnum.sent,
  ValueTransferKindEnum.sendToSelf,
  ValueTransferKindEnum.memoToSelf,
  ValueTransferKindEnum.texDeshield,
  ValueTransferKindEnum.shield,
];

const isFailed = (vt: ValueTransferClass): boolean => vt.status === ValueTransferStatusEnum.failed;
/** In a TEX send the hop to oneself goes first, the payment last. */
const isPayment = (vt: ValueTransferClass): boolean => vt.type === ValueTransferKindEnum.sent;

/** One row per transaction: a send to several recipients lists one per output. */
const oneEach = (rows: ValueTransferClass[]): ValueTransferClass[] =>
  rows.filter((vt, i) => rows.findIndex((other) => other.txid === vt.txid) === i);

/**
 * A send that went out, followed by its txids: on its way until every one is
 * listed and past `transmitted`, in the mempool until all are mined, then
 * confirming by the least confirmed one. One that fails on the way says so.
 */
export function followTxids(txids: string[], valueTransfers: ValueTransferClass[]): SendView {
  const rows: ValueTransferClass[] = txids.flatMap((txid) => {
    const vt = valueTransfers.find((v) => v.txid === txid);
    return vt ? [vt] : [];
  });
  const lost: ValueTransferClass[] = rows.filter(isFailed);
  if (lost.length > 0) {
    return { kind: "failed", stage: "expired", rows, partial: lost.length < txids.length };
  }
  const progress = (step: SendStep, confirmations: number = 0): SendView => ({
    kind: "progress",
    step,
    confirmations,
    rows,
  });
  if (txids.length === 0) {
    return progress("done");
  }
  if (
    rows.length < txids.length ||
    rows.some(
      (vt) => vt.status === ValueTransferStatusEnum.calculated || vt.status === ValueTransferStatusEnum.transmitted,
    )
  ) {
    return progress("nym");
  }
  const least: number = Math.min(...rows.map((vt) => vt.confirmations));
  return least === 0 ? progress("pool") : least < MIN_CONFIRMATIONS ? progress("conf", least) : progress("done", least);
}

/**
 * A send that failed at `stage`: created and failed, its transactions are
 * this wallet's failed rows since its attempt began (a TEX hop that went out
 * stays among them, and makes it partial). Failed while creating, there are
 * none. Failing to send does not prove the network never got it: once all of
 * them turn up in the mempool or a block, the send goes on from there.
 */
export function failedSince(stage: SendStage, since: number, valueTransfers: ValueTransferClass[]): SendView {
  const rows: ValueTransferClass[] =
    stage === "create"
      ? []
      : oneEach(
          valueTransfers
            .filter((vt) => OWN.includes(vt.type) && vt.time >= since)
            .sort((a, b) => a.time - b.time || Number(isPayment(a)) - Number(isPayment(b))),
        );
  if (
    rows.length > 0 &&
    rows.every((vt) => vt.status === ValueTransferStatusEnum.mempool || vt.status === ValueTransferStatusEnum.confirmed)
  ) {
    return followTxids(
      rows.map((vt) => vt.txid),
      valueTransfers,
    );
  }
  const lost: ValueTransferClass[] = rows.filter(isFailed);
  return { kind: "failed", stage, rows, partial: lost.length > 0 && lost.length < rows.length };
}

/** Expired, whether it had reached the mempool: the words differ. */
export const expiredInPool = (reached: SendStep): boolean => STEPS.indexOf(reached) >= STEPS.indexOf("pool");
