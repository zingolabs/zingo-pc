// The main-process half of the Zcash.me lookup, driven with an injected fetch.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { createZcashMeLookup } = require("../../public/zcashMeLookup");

const body = {
  username: "maria",
  display_name: "Maria",
  address: "u1maria",
  address_verified: true,
  bio: "not used",
  links: [
    { platform: "X", label: "maria", url: "https://x.com/maria" },
    { platform: "Other", label: "bad", url: "javascript:alert(1)" },
  ],
};
const respond = (status, payload) =>
  jest.fn().mockResolvedValue({ ok: status === 200, status, json: async () => payload });

test("returns only the fields the wallet shows, with safe links", async () => {
  const fetchImpl = respond(200, body);
  expect(await createZcashMeLookup({ fetchImpl })("maria")).toEqual({
    ok: true,
    profile: {
      username: "maria",
      displayName: "Maria",
      address: "u1maria",
      addressVerified: true,
      links: [{ label: "maria", url: "https://x.com/maria" }],
    },
  });
  expect(fetchImpl.mock.calls[0][0]).toBe("https://zcash.me/api/lookup/maria");
});

test.each(["", "../admin", "a b", "a".repeat(63), null])("rejects %j without a request", async (name) => {
  const fetchImpl = respond(200, body);
  expect(await createZcashMeLookup({ fetchImpl })(name)).toEqual({ ok: false, reason: "invalid-name" });
  expect(fetchImpl).not.toHaveBeenCalled();
});

test("a 404 is not-found", async () => {
  const lookup = createZcashMeLookup({ fetchImpl: respond(404, { error: "not_found" }) });
  expect(await lookup("ghost")).toEqual({ ok: false, reason: "not-found" });
});

test.each([
  ["a server error", respond(503, {})],
  ["a payload without an address", respond(200, { username: "maria" })],
  ["a failed request", jest.fn().mockRejectedValue(new Error("offline"))],
])("%s is network", async (_label, fetchImpl) => {
  expect(await createZcashMeLookup({ fetchImpl })("maria")).toEqual({ ok: false, reason: "network" });
});
