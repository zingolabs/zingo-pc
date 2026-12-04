import RPC from "./rpc";

jest.mock("../electronBridge");

const rpcAtTip = (): RPC => {
  const rpc = Object.create(RPC.prototype) as RPC;
  rpc.spendableAtTip = { kind: "none" };
  return rpc;
};

describe("spendable balance at the tip", () => {
  it("keeps the reading made at the tip while zingolib scans a newer block", () => {
    const rpc = rpcAtTip();
    expect(rpc.spendableShown(50_000_000, false)).toBe(50_000_000);
    expect(rpc.spendableShown(0, true)).toBe(50_000_000);
  });

  it("follows zingolib again once nothing is left to scan", () => {
    const rpc = rpcAtTip();
    rpc.spendableShown(50_000_000, false);
    expect(rpc.spendableShown(0, false)).toBe(0);
  });

  it("shows what zingolib reads while it scans before any reading at the tip", () => {
    const rpc = rpcAtTip();
    expect(rpc.spendableShown(30_000_000, true)).toBe(30_000_000);
  });
});

describe("spendable balance across wallets", () => {
  it("forgets the reading of the wallet left behind when another wallet opens", () => {
    const rpc = rpcAtTip();
    rpc.currentWallet = { id: 1 } as RPC["currentWallet"];
    rpc.spendableShown(50_000_000, false);
    rpc.setCurrentWallet({ id: 2 } as NonNullable<RPC["currentWallet"]>);
    expect(rpc.spendableShown(0, true)).toBe(0);
  });
});

describe("spendable balance during a first sync", () => {
  it("holds a balance read while blocks are left to scan through a later 0", () => {
    const rpc = rpcAtTip();
    expect(rpc.spendableShown(20_000_000, true)).toBe(20_000_000);
    expect(rpc.spendableShown(0, true)).toBe(20_000_000);
  });
});
