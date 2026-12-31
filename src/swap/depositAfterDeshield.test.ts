import {
  DepositAfterDeshieldError,
  depositTxIds,
  pendingDeshieldTxId,
  recordDeshieldTxId,
} from "./depositAfterDeshield";
import { BroadcastStatusEnum } from "./enums/BroadcastStatusEnum";
import type { SwapRecordType } from "./types/SwapRecordType";
import { FfiFailure, type FfiError } from "../rpc/ffi";

const DESHIELD = "d".repeat(64);
const OP_RETURN = "e".repeat(64);

const refusal = (failure: FfiError) => Promise.reject(new FfiFailure(failure));

// The native deposit resolves its txids and rejects with a typed failure. One
// after the deshield went out names it, and the swap screen resumes it.
describe("depositTxIds", () => {
  it("answers the txids in order", async () => {
    await expect(depositTxIds(Promise.resolve(JSON.stringify({ txids: [DESHIELD, OP_RETURN] })))).resolves.toEqual([
      DESHIELD,
      OP_RETURN,
    ]);
  });

  it("passes on a failure before anything went out as it came", async () => {
    const failure = new FfiFailure({ code: "Send", message: "insufficient funds" });
    await expect(depositTxIds(Promise.reject(failure))).rejects.toBe(failure);
  });

  it("throws DepositAfterDeshieldError with both txids when the deshield went out", async () => {
    const thrown = await depositTxIds(
      refusal({
        code: "SendAfterDeshield",
        message: "OP_RETURN send failed after the deshield",
        afterDeshield: { kind: "failed", deshieldTxid: DESHIELD, opReturnTxid: OP_RETURN },
      }),
    ).catch((e) => e);
    expect(thrown).toBeInstanceOf(DepositAfterDeshieldError);
    expect(thrown).toMatchObject({
      message: "OP_RETURN send failed after the deshield",
      kind: "failed",
      deshieldTxId: DESHIELD,
      opReturnTxId: OP_RETURN,
    });
  });

  it("leaves the OP_RETURN txid out when that step was never built", async () => {
    await expect(
      depositTxIds(
        refusal({ code: "SendAfterDeshield", message: "x", afterDeshield: { kind: "failed", deshieldTxid: DESHIELD } }),
      ),
    ).rejects.toMatchObject({ deshieldTxId: DESHIELD, opReturnTxId: undefined });
  });

  it("reads `pending` when another deposit waits to resume", async () => {
    await expect(
      depositTxIds(
        refusal({
          code: "SendAfterDeshield",
          message: "x",
          afterDeshield: { kind: "pending", deshieldTxid: DESHIELD },
        }),
      ),
    ).rejects.toMatchObject({ kind: "pending", deshieldTxId: DESHIELD });
  });
});

describe("pendingDeshieldTxId", () => {
  it("answers the deshield that waits, or nothing", () => {
    expect(pendingDeshieldTxId(JSON.stringify({ deshield_txid: DESHIELD }))).toBe(DESHIELD);
    expect(pendingDeshieldTxId(JSON.stringify({ deshield_txid: null }))).toBeUndefined();
  });
});

describe("recordDeshieldTxId", () => {
  const sale = (broadcast: SwapRecordType["broadcast"]) => ({ broadcast }) as SwapRecordType;

  it("names the deshield of a sale stopped after it", () => {
    expect(recordDeshieldTxId(sale({ status: BroadcastStatusEnum.PendingBroadcast, allTxIds: [DESHIELD] }))).toBe(
      DESHIELD,
    );
  });

  it("names nothing once the deposit went out, or before anything did", () => {
    expect(
      recordDeshieldTxId(
        sale({ status: BroadcastStatusEnum.Broadcasted, txId: OP_RETURN, allTxIds: [DESHIELD, OP_RETURN] }),
      ),
    ).toBeUndefined();
    expect(recordDeshieldTxId(sale({ status: BroadcastStatusEnum.PendingBroadcast }))).toBeUndefined();
  });
});
