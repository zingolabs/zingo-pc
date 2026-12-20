// The main-process half of buying a name, driven with the real SDK: it never
// runs in the renderer, so this reaches into public/ directly.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { buildClaimUri } = require("../../public/znsClaim");
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { ZNS, ZNS_NETWORKS, parseZip321Uri } = require("zcashname-sdk");

// Any unified address the SDK accepts will do; the treasury's is at hand.
const UA = ZNS_NETWORKS.testnet.treasuryAddress;
const claim = { name: "zingodemo2026", ua: UA, term: { years: 1 }, amount: "0.04500000" };

describe("buildClaimUri", () => {
  it("Tests that the payment goes to the treasury with the claim memo byte for byte", () => {
    const uri = parseZip321Uri(buildClaimUri("testnet", claim));
    expect(uri.address).toBe(ZNS_NETWORKS.testnet.treasuryAddress);
    expect(uri.amount).toBe("0.04500000");
    expect(uri.memoDecoded).toBe(`ZNS:claim:1y:zingodemo2026:${UA}`);
  });

  it("Tests that a forever claim says so in the memo", () => {
    const uri = parseZip321Uri(buildClaimUri("testnet", { ...claim, term: "forever" }));
    expect(uri.memoDecoded).toBe(`ZNS:claim:forever:zingodemo2026:${UA}`);
  });

  it.each([
    ["a name the registry does not take", { name: "Zingo-Demo" }],
    ["an address that is not unified", { ua: "tmBsTi2xWTjUdEXnuTceL7fecEQKeWaPDJd" }],
    ["no term", { term: { years: 0 } }],
    ["no amount", { amount: "" }],
    ["an amount of zero", { amount: "0" }],
  ])("Tests that it refuses %s", (_what, wrong) => {
    expect(() => buildClaimUri("testnet", { ...claim, ...wrong })).toThrow();
  });
});

describe("private lookups", () => {
  const realFetch = globalThis.fetch;
  afterEach(() => {
    globalThis.fetch = realFetch;
    jest.useRealTimers();
  });

  it("Tests that no request carries the name being looked up", async () => {
    jest.useFakeTimers();
    const bodies = [];
    const row = { name: "alice", address: UA, txid: "t", height: 1, last_action: "claim", expires_at: "1" };
    globalThis.fetch = async (_url, { body }) => {
      bodies.push(body);
      return { ok: true, json: async () => ({ result: [row] }) };
    };
    const client = new ZNS({ network: "testnet" });
    expect((await client.resolveName("alice")).address).toBe(UA);
    expect(await client.isAvailable("alice")).toBe(false);
    expect(await client.isAvailable("zingodemo2026")).toBe(true);
    expect(bodies).toHaveLength(1);
    expect(bodies.join("")).not.toMatch(/alice|zingodemo2026/);
  });
});
