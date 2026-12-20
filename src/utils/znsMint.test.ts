import { ValueTransferClass, ValueTransferKindEnum, ValueTransferStatusEnum } from "../components/appstate";
import { claimAmount, claimNameOf, claimsIn, isClaimName } from "./znsMint";

jest.mock("../electronBridge");

const transfer = (memo: string, time = 1, type = ValueTransferKindEnum.sent): ValueTransferClass => ({
  ...new ValueTransferClass(type, 1, 1, ValueTransferStatusEnum.confirmed, `tx${time}`, time, 0.1),
  memos: [memo],
});

describe("claimNameOf", () => {
  it.each([
    [" Alice.zcash ", "alice"],
    ["bob.ZEC", "bob"],
    ["carol", "carol"],
  ])("Tests that %j is the name %s", (typed, name) => expect(claimNameOf(typed)).toBe(name));

  it("Tests that what is not a name is told apart", () => {
    expect(isClaimName("zingodemo2026")).toBe(true);
    ["", "a-b", "a.b", "имя", "a".repeat(63)].forEach((name) => expect(isClaimName(name)).toBe(false));
  });
});

describe("claimAmount", () => {
  it("Tests that the margin is added and the amount never falls short", () => {
    expect(claimAmount(18, 100)).toBe("0.1890");
    expect(Number(claimAmount(18, 37)) * 37).toBeGreaterThanOrEqual(18 * 1.05 - 1e-6);
  });
});

describe("claimsIn", () => {
  it("Tests that the sent claims are found, the latest of each name first", () => {
    const claims = claimsIn([
      transfer("ZNS:claim:1y:alice:utest1old", 1),
      transfer("ZNS:claim:forever:alice:utest1new", 3),
      transfer("ZNS:claim:5y:bob:utest1bob", 2),
    ]);
    expect(claims.map(({ name, ua }) => [name, ua])).toEqual([
      ["alice", "utest1new"],
      ["bob", "utest1bob"],
    ]);
  });

  it("Tests that other memos and received transfers are no claims", () => {
    expect(
      claimsIn([
        transfer("hello"),
        transfer("ZNS:release:alice:utest1a"),
        transfer("ZNS:claim:1y:alice:utest1a", 1, ValueTransferKindEnum.received),
      ]),
    ).toEqual([]);
  });
});
