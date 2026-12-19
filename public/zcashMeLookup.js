// Zcash.me profile lookup. Lives in the main process for the same reasons as
// the ZNS resolver: the renderer's CSP, CORS and sandboxed builds.
//
// The request tells zcash.me which name is about to be paid, so the renderer
// only asks when the user has turned profiles on.

const LOOKUP_URL = "https://zcash.me/api/lookup/";
const LOOKUP_TIMEOUT_MS = 5000;
const NAME_RE = /^[a-z0-9_-]{1,62}$/i;

const text = (value) => (typeof value === "string" ? value : null);

const toProfile = (json) => ({
  username: json.username,
  displayName: text(json.display_name),
  address: json.address,
  addressVerified: json.address_verified === true,
  // The API returns only links whose ownership was verified.
  links: (Array.isArray(json.links) ? json.links : [])
    .filter((link) => typeof link?.url === "string" && link.url.startsWith("https://"))
    .map((link) => ({ label: text(link.label) ?? link.url, url: link.url })),
});

function createZcashMeLookup({ fetchImpl = fetch } = {}) {
  return async (name) => {
    if (typeof name !== "string" || !NAME_RE.test(name)) return { ok: false, reason: "invalid-name" };
    try {
      const resp = await fetchImpl(`${LOOKUP_URL}${name}`, { signal: AbortSignal.timeout(LOOKUP_TIMEOUT_MS) });
      if (resp.status === 404) return { ok: false, reason: "not-found" };
      if (!resp.ok) return { ok: false, reason: "network" };
      const json = await resp.json();
      if (typeof json?.address !== "string" || typeof json?.username !== "string") {
        return { ok: false, reason: "network" };
      }
      return { ok: true, profile: toProfile(json) };
    } catch {
      return { ok: false, reason: "network" };
    }
  };
}

module.exports = { createZcashMeLookup };
