import { ValueTransferClass, ValueTransferKindEnum, ValueTransferStatusEnum } from "../appstate";
import { expiredInPool, failedSince, followTxids, sendStage } from "./sendProgress";

const vt = (
  txid: string,
  status: ValueTransferStatusEnum,
  confirmations: number = 0,
  extra: Partial<ValueTransferClass> = {},
): ValueTransferClass =>
  ({ txid, status, confirmations, type: ValueTransferKindEnum.sent, time: 100, ...extra }) as ValueTransferClass;

describe("sendStage", () => {
  it("Tests that a send is read as failed while creating when the error says nothing of transmission", () => {
    expect(sendStage("Insufficient funds")).toBe("create");
  });

  it("Tests that a send is read as failed on its way when transmission failed with no node code", () => {
    expect(sendStage("Transmission error. connection reset")).toBe("send");
  });

  it("Tests that a send is read as rejected when the node gave a reject code", () => {
    expect(sendStage("Transmission error. 18: bad-txns-inputs-spent")).toBe("rejected");
  });

  it("Tests that a send is read as rejected when the indexer refused it in its reply", () => {
    expect(
      sendStage(
        "Transmission error. Transmission failed. indexer rejected the transaction: code -25: Failed to validate",
      ),
    ).toBe("rejected");
  });
});

describe("followTxids", () => {
  it("Tests that a send is on its way while a txid is not listed yet", () => {
    expect(followTxids(["a"], [])).toMatchObject({ kind: "progress", step: "nym" });
  });

  it("Tests that a send is on its way while a row is still transmitted", () => {
    expect(followTxids(["a"], [vt("a", ValueTransferStatusEnum.transmitted)])).toMatchObject({ step: "nym" });
  });

  it("Tests that a send is in the mempool while a row has no confirmation", () => {
    expect(followTxids(["a"], [vt("a", ValueTransferStatusEnum.mempool)])).toMatchObject({ step: "pool" });
  });

  it("Tests that a send confirms by its least confirmed transaction", () => {
    const rows = [vt("a", ValueTransferStatusEnum.confirmed, 2), vt("b", ValueTransferStatusEnum.confirmed, 1)];
    expect(followTxids(["a", "b"], rows)).toMatchObject({ step: "conf", confirmations: 1 });
  });

  it("Tests that a send is sent at three confirmations", () => {
    expect(followTxids(["a"], [vt("a", ValueTransferStatusEnum.confirmed, 3)])).toMatchObject({ step: "done" });
  });

  it("Tests that a send that went out and then failed is expired, partial when another went on", () => {
    const rows = [vt("a", ValueTransferStatusEnum.confirmed, 1), vt("b", ValueTransferStatusEnum.failed)];
    expect(followTxids(["a", "b"], rows)).toMatchObject({ kind: "failed", stage: "expired", partial: true });
  });
});

describe("failedSince", () => {
  it("Tests that a send failed while creating has no transactions", () => {
    expect(failedSince("create", 100, [vt("a", ValueTransferStatusEnum.failed)])).toMatchObject({
      kind: "failed",
      stage: "create",
      rows: [],
    });
  });

  it("Tests that a send failed on its way lists this wallet's failed rows since it started, once each", () => {
    const rows = [
      vt("old", ValueTransferStatusEnum.failed, 0, { time: 50 }),
      vt("a", ValueTransferStatusEnum.failed),
      vt("a", ValueTransferStatusEnum.failed),
      vt("in", ValueTransferStatusEnum.failed, 0, { type: ValueTransferKindEnum.received }),
    ];
    const view = failedSince("send", 100, rows);
    expect(view.kind).toBe("failed");
    expect(view.rows.map((r) => r.txid)).toEqual(["a"]);
  });

  it("Tests that a send that failed to send goes on once its transactions turn up in the mempool", () => {
    expect(failedSince("send", 100, [vt("a", ValueTransferStatusEnum.mempool)])).toMatchObject({
      kind: "progress",
      step: "pool",
    });
  });
});

describe("expiredInPool", () => {
  it("Tests that an expiry is told as in the mempool only once the send had reached it", () => {
    expect(expiredInPool("nym")).toBe(false);
    expect(expiredInPool("conf")).toBe(true);
  });
});
