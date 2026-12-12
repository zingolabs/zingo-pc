import { ValueTransferClass, ValueTransferKindEnum, ValueTransferStatusEnum } from "../appstate";
import { splitReplyTo, transferStateKey, transferTitleKey } from "./transferText";

const vt = (overrides: Partial<ValueTransferClass>): ValueTransferClass =>
  Object.assign(
    new ValueTransferClass(ValueTransferKindEnum.sent, 1, 0, ValueTransferStatusEnum.confirmed, "tx", 0, 1, "u1"),
    overrides,
  );

describe("transferTitleKey", () => {
  it.each([
    [{ type: ValueTransferKindEnum.sent, confirmations: 0 }, "history.kind-sending"],
    [{ type: ValueTransferKindEnum.sent, confirmations: 2 }, "history.kind-sent"],
    [{ type: ValueTransferKindEnum.sent, status: ValueTransferStatusEnum.failed }, "history.kind-send-failed"],
    [{ type: ValueTransferKindEnum.sent, amount: 0 }, "history.memo-sent"],
    [{ type: ValueTransferKindEnum.received, confirmations: 0 }, "history.kind-receiving"],
    [{ type: ValueTransferKindEnum.shield, confirmations: 4 }, "history.kind-shield"],
    [{ type: ValueTransferKindEnum.memoToSelf, confirmations: 0 }, "history.kind-self-sending"],
    [{ type: ValueTransferKindEnum.texDeshield, confirmations: 0 }, "history.kind-self-sending"],
    [{ type: ValueTransferKindEnum.texDeshield, confirmations: 1 }, "history.kind-tex-step"],
    [{ type: ValueTransferKindEnum.migration, confirmations: 1 }, "history.kind-migration"],
    [{ type: ValueTransferKindEnum.swap, swapStatus: "COMPLETED" }, "history.swap-done"],
    [
      { type: ValueTransferKindEnum.swap, swapStatus: "AWAITING_EXTERNAL_DEPOSIT", swapDepositSent: true },
      "history.swap-looking",
    ],
    [{ type: ValueTransferKindEnum.swap, swapStatus: "EXPIRED", swapRefunding: true }, "history.swap-refunding"],
    [{ type: ValueTransferKindEnum.swap, swapStatus: "SOMETHING_NEW" }, "history.kind-swap"],
  ])("reads %o as %s", (overrides, key) => {
    expect(transferTitleKey(vt(overrides as Partial<ValueTransferClass>))).toBe(key);
  });
});

describe("transferStateKey", () => {
  it("says where a Zcash transaction is, and only pending for a swap", () => {
    expect(transferStateKey(vt({ status: ValueTransferStatusEnum.mempool }))).toBe("history.in-mempool");
    expect(transferStateKey(vt({ status: ValueTransferStatusEnum.transmitted }))).toBe("history.transmitted");
    expect(transferStateKey(vt({ status: ValueTransferStatusEnum.mempool, type: ValueTransferKindEnum.swap }))).toBe(
      "dashboard.pending",
    );
  });
});

describe("splitReplyTo", () => {
  it("takes the reply-to address off the end of the memo", () => {
    expect(splitReplyTo(["hello\nReply to: \nu1me"])).toEqual({ memo: "hello", replyTo: "u1me" });
  });

  it("leaves a memo without one as it is", () => {
    expect(splitReplyTo(["a", "", "b"])).toEqual({ memo: "a\nb", replyTo: "" });
    expect(splitReplyTo(undefined)).toEqual({ memo: "", replyTo: "" });
  });
});
