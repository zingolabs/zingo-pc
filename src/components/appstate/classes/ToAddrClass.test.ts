import ToAddrClass from "./ToAddrClass";
import { ZcashURITarget } from "../../../utils/uris";

jest.mock("../../../electronBridge");

describe("ToAddrClass.fromTarget", () => {
  it("fills a row from a payment target", () => {
    const target = new ZcashURITarget("u1ana", 0.5, "hi");
    target.label = "Ana";
    target.message = "lunch";
    const row = ToAddrClass.fromTarget(target);
    expect(row).toMatchObject({ to: "u1ana", amount: 0.5, memo: "hi", label: "Ana", message: "lunch", znsAlias: "" });
  });

  it("carries the ZNS name of a contact being paid, so the check before sending follows it", () => {
    const target = new ZcashURITarget("u1old");
    target.znsAlias = "pepe.zec";
    expect(ToAddrClass.fromTarget(target)).toMatchObject({ to: "u1old", znsAlias: "pepe.zec" });
  });
});
