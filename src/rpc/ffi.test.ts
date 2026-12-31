import { callFfi, FfiFailure, toFfiError, typedNative } from "./ffi";

// What Electron hands the renderer when a native handler throws: the channel,
// then the failure the main process put in the message.
const overIpc = (failure: object) =>
  new Error(`Error invoking remote method 'native:confirm': Error: zingolib-failure:${JSON.stringify(failure)}`);

describe("toFfiError", () => {
  it("reads the code and the message the native layer rejected with", () => {
    expect(toFfiError(overIpc({ code: "Send", message: "insufficient funds" }))).toEqual({
      code: "Send",
      message: "insufficient funds",
    });
  });

  it("keeps a node's refusal of a transmission", () => {
    const reject = { code: 18, reason: "bad-txns-in-belowout" };
    expect(toFfiError(overIpc({ code: "Transmission", message: "refused", reject }))).toEqual({
      code: "Transmission",
      message: "refused",
      reject,
    });
  });

  it("keeps the deshield of a swap deposit", () => {
    const afterDeshield = { kind: "failed", deshieldTxid: "d".repeat(64) };
    expect(toFfiError(overIpc({ code: "SendAfterDeshield", message: "x", afterDeshield })).afterDeshield).toEqual(
      afterDeshield,
    );
  });

  it("reads a code it does not know as Unknown", () => {
    expect(toFfiError(overIpc({ code: "Brand new", message: "x" })).code).toBe("Unknown");
  });

  it("reads anything that is not a native failure as Unknown, with its message", () => {
    expect(toFfiError(new Error("native.send not available"))).toEqual({
      code: "Unknown",
      message: "native.send not available",
    });
    expect(toFfiError("plain text")).toEqual({ code: "Unknown", message: "plain text" });
  });
});

describe("typedNative", () => {
  it("resolves what the native method resolves", async () => {
    const native = typedNative({ get_balance: async () => "{}" });
    await expect(native.get_balance()).resolves.toBe("{}");
  });

  it("rethrows a rejection as an FfiFailure with the code and a clean message", async () => {
    const native = typedNative({
      confirm: async (): Promise<string> => {
        throw overIpc({ code: "Send", message: "insufficient funds" });
      },
    });
    const thrown = await native.confirm().catch((e) => e);
    expect(thrown).toBeInstanceOf(FfiFailure);
    expect(thrown.code).toBe("Send");
    expect(thrown.message).toBe("insufficient funds");
  });
});

describe("callFfi", () => {
  it("turns a rejection into a typed error", async () => {
    await expect(callFfi(Promise.reject(overIpc({ code: "Offline", message: "Offline" })))).resolves.toEqual({
      ok: false,
      error: { code: "Offline", message: "Offline" },
    });
    await expect(callFfi(Promise.resolve("ok"))).resolves.toEqual({ ok: true, value: "ok" });
  });
});
