import { native } from "../electronBridge";
import RPC from "./rpc";
import { FfiFailure } from "./ffi";

// Hoisted above the imports by the transform, so the bridge is the mock.
jest.mock("../electronBridge");

const makeRpc = () => {
  const setters = Array.from({ length: 12 }, () => jest.fn());
  const rpc = new (RPC as unknown as new (...args: unknown[]) => RPC)(...setters, null);
  const setFetchError = jest.fn();
  rpc.fnSetFetchError = setFetchError;
  return { rpc, setFetchError };
};

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(console, "error").mockImplementation(() => {});
});

describe("a wallet opened while its server did not answer", () => {
  it("says the wallet waits for the server when a sync launch finds none", async () => {
    (native.run_sync as jest.Mock).mockRejectedValue(new FfiFailure({ code: "Offline", message: "Offline" }));
    const { rpc, setFetchError } = makeRpc();

    await rpc.refreshSync();

    expect(setFetchError).toHaveBeenCalledWith(
      "Sync",
      "The server is not answering. The wallet is open and will sync once it does.",
    );
  });

  it("keeps the wallet's own words for any other failure", async () => {
    (native.run_sync as jest.Mock).mockRejectedValue(new FfiFailure({ code: "Sync", message: "sync: no tip" }));
    const { rpc, setFetchError } = makeRpc();

    await rpc.refreshSync();

    expect(setFetchError).toHaveBeenCalledWith("Sync", "sync: no tip");
  });
});
