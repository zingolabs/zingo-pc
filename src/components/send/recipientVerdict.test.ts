import { recipientVerdict } from "./recipientVerdict";
import { ServerChainNameEnum } from "../appstate";

jest.mock("../../electronBridge");
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { native } = require("../../electronBridge");

const parsesAs = (address_kind: string, receivers_available?: string[]) =>
  (native.parse_address as jest.Mock).mockResolvedValue(
    JSON.stringify({ status: "success", address_kind, chain_name: "main", receivers_available }),
  );

const check = () =>
  recipientVerdict({ to: "u1abc", amount: 1, memo: "", fromAmount: 10, chain: ServerChainNameEnum.mainChainName });

describe("recipientVerdict", () => {
  it("Tests that the address is refused as Sapling when it is a Sapling address.", async () => {
    parsesAs("sapling");
    expect(await check()).toMatchObject({ addressIsValid: -1, addressError: "send.to-sapling", valid: false });
  });

  it("Tests that the address is refused as Sapling when a unified address has only a Sapling receiver.", async () => {
    parsesAs("unified", ["sapling"]);
    expect(await check()).toMatchObject({ addressIsValid: -1, addressError: "send.to-sapling", valid: false });
  });

  it("Tests that the address is refused as unsupported when a unified address has no known receiver.", async () => {
    parsesAs("unified", []);
    expect(await check()).toMatchObject({ addressIsValid: -1, addressError: "send.to-unsupported", valid: false });
  });

  it("Tests that the transparent receiver is paid without a memo when a unified address has no Orchard receiver.", async () => {
    parsesAs("unified", ["sapling", "transparent"]);
    expect(await check()).toMatchObject({ addressIsValid: 1, publicReceiver: true, memoAllowed: false, valid: true });
  });

  it("Tests that the Orchard receiver is paid with a memo when a unified address has one.", async () => {
    parsesAs("unified", ["sapling", "transparent", "orchard"]);
    expect(await check()).toMatchObject({ addressIsValid: 1, publicReceiver: false, memoAllowed: true, valid: true });
  });

  it("Tests that the Sapling receiver is marked as passed over when a unified address has Orchard and Sapling.", async () => {
    parsesAs("unified", ["sapling", "orchard"]);
    expect(await check()).toMatchObject({ addressIsValid: 1, legacyReceiver: true, valid: true });
  });

  it("Tests that no receiver is marked as passed over when a unified address has Orchard alone.", async () => {
    parsesAs("unified", ["orchard"]);
    expect(await check()).toMatchObject({ addressIsValid: 1, legacyReceiver: false, valid: true });
  });
});
