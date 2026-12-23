import { parseZcashURITargets, ZcashURITarget } from "./uris";
import { ServerChainNameEnum } from "../components/appstate";

jest.mock("../electronBridge");

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { native } = require("../electronBridge");

// Only the app may say which ZNS name a payment follows: a payment request
// someone else wrote must never be able to choose it.
describe("parseZcashURITargets and ZNS names", () => {
  beforeEach(() => {
    (native.parse_address as jest.Mock).mockImplementation(async (addr: string) =>
      addr.startsWith("u1")
        ? JSON.stringify({
            status: "success",
            address_kind: "unified",
            chain_name: "main",
            receivers_available: ["orchard"],
          })
        : JSON.stringify({ status: "Invalid address" }),
    );
  });

  it("gives no target a ZNS name", async () => {
    const targets = await parseZcashURITargets("zcash:u1ana?amount=1", ServerChainNameEnum.mainChainName);
    expect(Array.isArray(targets)).toBe(true);
    (targets as ZcashURITarget[]).forEach((target) => expect(target.znsAlias).toBeUndefined());
  });

  it("ignores a request that tries to name one", async () => {
    const targets = await parseZcashURITargets(
      "zcash:u1ana?amount=1&znsAlias=pepe.zec",
      ServerChainNameEnum.mainChainName,
    );
    expect(Array.isArray(targets)).toBe(true);
    (targets as ZcashURITarget[]).forEach((target) => expect(target.znsAlias).toBeUndefined());
  });
});
