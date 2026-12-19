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

  it("Tests that the post-quantum receiver is marked when a unified address pays a pq_p2sh transparent receiver.", async () => {
    (native.parse_address as jest.Mock).mockResolvedValue(
      JSON.stringify({
        status: "success",
        address_kind: "unified",
        chain_name: "main",
        receivers_available: ["transparent"],
        transparent_receiver: "pq_p2sh",
      }),
    );
    expect(await check()).toMatchObject({ publicReceiver: true, pqReceiver: true, valid: true });
  });

  it("Tests that the post-quantum receiver stays unmarked when the unified address also has Orchard.", async () => {
    (native.parse_address as jest.Mock).mockResolvedValue(
      JSON.stringify({
        status: "success",
        address_kind: "unified",
        chain_name: "main",
        receivers_available: ["transparent", "orchard"],
        transparent_receiver: "pq_p2sh",
      }),
    );
    expect(await check()).toMatchObject({ publicReceiver: false, pqReceiver: false, valid: true });
  });

  it("Tests that the address is refused as expired when the chain tip reaches its expiry height.", async () => {
    (native.parse_address as jest.Mock).mockResolvedValue(
      JSON.stringify({
        status: "success",
        address_kind: "unified",
        chain_name: "main",
        receivers_available: ["orchard"],
        expiry_height: 100,
      }),
    );
    const verdict = await recipientVerdict({
      to: "u1abc",
      amount: 1,
      memo: "",
      fromAmount: 10,
      chain: ServerChainNameEnum.mainChainName,
      tip: 100,
    });
    expect(verdict).toMatchObject({ addressError: "send.to-expired", valid: false });
  });

  it("Tests that the address is accepted when the chain tip is unknown and it has an expiry height.", async () => {
    (native.parse_address as jest.Mock).mockResolvedValue(
      JSON.stringify({
        status: "success",
        address_kind: "unified",
        chain_name: "main",
        receivers_available: ["orchard"],
        expiry_height: 100,
      }),
    );
    expect(await check()).toMatchObject({ addressIsValid: 1, valid: true });
  });

  it("Tests that the address is refused as expired when its expiry time has passed.", async () => {
    (native.parse_address as jest.Mock).mockResolvedValue(
      JSON.stringify({
        status: "success",
        address_kind: "unified",
        chain_name: "main",
        receivers_available: ["orchard"],
        expiry_time: 1,
      }),
    );
    expect(await check()).toMatchObject({ addressError: "send.to-expired", valid: false });
  });
});
