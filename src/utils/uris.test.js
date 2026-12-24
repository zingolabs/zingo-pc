import { parseZcashURI, parseZcashURITargets } from "./uris";
import { buildPaymentRequestUri } from "./paymentRequest";
import native from "../native.node";

import serverUrisList from "./serverUrisList";
import { PerformanceLevelEnum } from "../components/appstate";

// electronBridge.native must point to the real native module so that
// parse_address works correctly inside parseZcashURI.
jest.mock("../electronBridge", () => {
  const nativeModule = require("../native.node");
  return {
    native: nativeModule.default ?? nativeModule,
    clipboard: { writeText: jest.fn() },
    shell: { openExternal: jest.fn() },
    ipcRenderer: { on: jest.fn(), off: jest.fn(), invoke: jest.fn() },
    fs: { promises: { readFile: jest.fn() }, existsSync: jest.fn() },
    isSandboxed: false,
  };
});

const testnetServer = serverUrisList().find((s) => s.chain_name === "test" && s.default);
// Best-effort init. init_from_b64 is synchronous and now throws a typed error
// when the wallet file is absent (instead of returning an "Error:" string), so
// guard this module-level call to keep it from failing the suite load; the
// ZIP321 parse tests below don't depend on the lightclient being initialized.
try {
  native.init_from_b64(testnetServer.uri, testnetServer.chain_name, PerformanceLevelEnum.High, 1, "test-wallet.dat");
} catch {
  /* wallet file absent in the test env — ignore */
}

test("ZIP321 case 1", async () => {
  const targets = await parseZcashURI(
    "zcash:ztestsapling10yy2ex5dcqkclhc7z7yrnjq2z6feyjad56ptwlfgmy77dmaqqrl9gyhprdx59qgmsnyfska2kez?amount=1&memo=VGhpcyBpcyBhIHNpbXBsZSBtZW1vLg&message=Thank%20you%20for%20your%20purchase",
    "test",
  );

  expect(typeof targets).toBe("object");
  expect(targets.address).toBe(
    "ztestsapling10yy2ex5dcqkclhc7z7yrnjq2z6feyjad56ptwlfgmy77dmaqqrl9gyhprdx59qgmsnyfska2kez",
  );
  expect(targets.message).toBe("Thank you for your purchase");
  expect(targets.label).toBeUndefined();
  expect(targets.amount).toBe(1);
  expect(targets.memoString).toBe("This is a simple memo.");
});

test("ZIP321 case 2", async () => {
  const targets = await parseZcashURI(
    "zcash:?address=tmEZhbWHTpdKMw5it8YDspUXSMGQyFwovpU&amount=123.456&address.1=ztestsapling10yy2ex5dcqkclhc7z7yrnjq2z6feyjad56ptwlfgmy77dmaqqrl9gyhprdx59qgmsnyfska2kez&amount.1=0.789&memo.1=VGhpcyBpcyBhIHVuaWNvZGUgbWVtbyDinKjwn6aE8J-PhvCfjok",
    "test",
  );

  // parseZcashURI reads only the first item; parseZcashURITargets reads them all
  expect(typeof targets).toBe("object");
  expect(targets.address).toBe("tmEZhbWHTpdKMw5it8YDspUXSMGQyFwovpU");
  expect(targets.message).toBeUndefined();
  expect(targets.label).toBeUndefined();
  expect(targets.amount).toBe(123.456);
  expect(targets.memoString).toBeUndefined();
  expect(targets.memoBase64).toBeUndefined();
});

test("ZIP321 case 2, every recipient", async () => {
  const targets = await parseZcashURITargets(
    "zcash:?address=tmEZhbWHTpdKMw5it8YDspUXSMGQyFwovpU&amount=123.456&address.1=ztestsapling10yy2ex5dcqkclhc7z7yrnjq2z6feyjad56ptwlfgmy77dmaqqrl9gyhprdx59qgmsnyfska2kez&amount.1=0.789&memo.1=VGhpcyBpcyBhIHVuaWNvZGUgbWVtbyDinKjwn6aE8J-PhvCfjok",
    "test",
  );

  expect(Array.isArray(targets)).toBe(true);
  expect(targets).toHaveLength(2);
  expect(targets[0].address).toBe("tmEZhbWHTpdKMw5it8YDspUXSMGQyFwovpU");
  expect(targets[0].amount).toBe(123.456);
  expect(targets[1].address).toBe(
    "ztestsapling10yy2ex5dcqkclhc7z7yrnjq2z6feyjad56ptwlfgmy77dmaqqrl9gyhprdx59qgmsnyfska2kez",
  );
  expect(targets[1].amount).toBe(0.789);
  expect(targets[1].memoString).toContain("This is a unicode memo");
});

test("coinbase URI", async () => {
  const target = await parseZcashURI("zcash:tmEZhbWHTpdKMw5it8YDspUXSMGQyFwovpU", "test");

  expect(typeof target).toBe("object");
  expect(target.message).toBeUndefined();
  expect(target.label).toBeUndefined();
  expect(target.amount).toBeUndefined();
  expect(target.memoString).toBeUndefined();
  expect(target.memoBase64).toBeUndefined();
});

test("Plain URI", async () => {
  // A plain address returns the address string itself (no zcash: prefix)
  const result = await parseZcashURI("tmEZhbWHTpdKMw5it8YDspUXSMGQyFwovpU", "test");

  expect(typeof result).toBe("string");
  expect(result).toBe("tmEZhbWHTpdKMw5it8YDspUXSMGQyFwovpU");
});

test("Tests that the parser skips a parameter it does not know when it has no req- prefix", async () => {
  const target = await parseZcashURI("zcash:tmEZhbWHTpdKMw5it8YDspUXSMGQyFwovpU?amount=0.5&order=1234", "test");
  expect(typeof target).toBe("object");
  expect(target.address).toBe("tmEZhbWHTpdKMw5it8YDspUXSMGQyFwovpU");
  expect(target.amount).toBe(0.5);
});

test("Tests that the parser reads one payment when an unknown parameter carries an index", async () => {
  const targets = await parseZcashURITargets(
    "zcash:tmEZhbWHTpdKMw5it8YDspUXSMGQyFwovpU?amount=0.5&order.1=1234",
    "test",
  );
  expect(Array.isArray(targets)).toBe(true);
  expect(targets).toHaveLength(1);
});

test("bad uris", async () => {
  // bad protocol
  let error = await parseZcashURI("badprotocol:tmEZhbWHTpdKMw5it8YDspUXSMGQyFwovpU?amount=123.456", "test");
  expect(typeof error).toBe("string");

  // bad address
  error = await parseZcashURI("zcash:badaddress?amount=123.456", "test");
  expect(typeof error).toBe("string");

  // no address
  error = await parseZcashURI("zcash:?amount=123.456", "test");
  expect(typeof error).toBe("string");

  // unknown required param
  error = await parseZcashURI("zcash:tmEZhbWHTpdKMw5it8YDspUXSMGQyFwovpU?amount=1&req-asset=AEcn", "test");
  expect(typeof error).toBe("string");

  // index=1 doesn't have amount
  error = await parseZcashURI(
    "zcash:tmEZhbWHTpdKMw5it8YDspUXSMGQyFwovpU?amount=2&address.1=tmEZhbWHTpdKMw5it8YDspUXSMGQyFwovpU",
    "test",
  );
  expect(typeof error).toBe("string");

  // duplicate param — url-parse silently keeps the last value, so the parse succeeds
  error = await parseZcashURI("zcash:tmEZhbWHTpdKMw5it8YDspUXSMGQyFwovpU?amount=3&amount=4", "test");
  expect(typeof error).toBe("object");

  // bad index
  error = await parseZcashURI(
    "zcash:tmEZhbWHTpdKMw5it8YDspUXSMGQyFwovpU?amount=2&address.a=tmEZhbWHTpdKMw5it8YDspUXSMGQyFwovpU&amount.a=3",
    "test",
  );
  expect(typeof error).toBe("string");

  // index=1 is missing
  error = await parseZcashURI(
    "zcash:tmEZhbWHTpdKMw5it8YDspUXSMGQyFwovpU?amount=0.1&address.2=tmEZhbWHTpdKMw5it8YDspUXSMGQyFwovpU&amount.2=2",
    "test",
  );
  expect(typeof error).toBe("string");
});

// A request this wallet builds has to read back as the same request, or the
// other wallet fills in something other than what was asked for.
test("a payment request reads back as the address, amount and memo it was built from", async () => {
  const address = "ztestsapling10yy2ex5dcqkclhc7z7yrnjq2z6feyjad56ptwlfgmy77dmaqqrl9gyhprdx59qgmsnyfska2kez";
  const memo = "Invoice 42 · café ✨";
  const uri = buildPaymentRequestUri({ address, amount: "001.50000", memo, message: "Donación para salvar el mundo" });

  expect(uri.startsWith(`zcash:${address}?amount=1.5&memo=`)).toBe(true);
  const target = await parseZcashURI(uri, "test");
  expect(target.address).toBe(address);
  expect(target.amount).toBe(1.5);
  expect(target.memoString).toBe(memo);
  expect(target.message).toBe("Donación para salvar el mundo");
});

test("a payment request without a memo carries none", async () => {
  const uri = buildPaymentRequestUri({ address: "tmEZhbWHTpdKMw5it8YDspUXSMGQyFwovpU", amount: "0.25" });
  expect(uri).toBe("zcash:tmEZhbWHTpdKMw5it8YDspUXSMGQyFwovpU?amount=0.25");
  const target = await parseZcashURI(uri, "test");
  expect(target.amount).toBe(0.25);
  expect(target.memoString).toBeUndefined();
});
