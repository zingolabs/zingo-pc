// Live lightwalletd registry, published by the community server monitor
// (zec.rocks "hosh"). It backs the `auto` and `list` server modes; the static
// serverUrisList in the renderer is the fallback.
//
// It travels only over Nym, so it cannot be fetched before a wallet opens: a
// launch then falls back to the cache (a list fetched earlier over Nym) or to
// the static list, and never waits on this.
//
// It lives in the main process for the same three reasons as the ZNS resolver:
// the renderer's CSP forbids `connect-src` to external hosts, CORS blocks a
// file:// origin, and sandboxed builds grant network at the app level.
//
// Everything it touches arrives by injection so the whole thing can be driven
// from a test without Electron.

const HOSH_URL = "https://hosh.zec.rocks/api/v0/zec.json";
const SERVER_LIST_TTL_MS = 6 * 60 * 60 * 1000;
const SERVER_LIST_CHAINS = new Set(["main", "test"]);

// Kept outside the `all` namespace so it never rides along in loadSettings.
const cacheKey = (chain) => `serverlist.${chain}`;

/**
 * @param store  persistence, `{ get(key), set(key, value) }` — electron-settings in the app
 * @param fetchImpl  the transport (Nym in the app); there is no clearnet default
 * @param now  defaults to Date.now
 */
function createServerRegistry({ store, fetchImpl, now = Date.now }) {
  // One in-flight request per chain, so the startup warm-up and the renderer's
  // ask share a single round-trip instead of racing each other.
  const inFlight = new Map();

  const readCache = (chain) => {
    const entry = store.get(cacheKey(chain));
    if (!entry || typeof entry.at !== "number" || !Array.isArray(entry.servers)) return null;
    return entry;
  };

  const request = async (chain) => {
    const resp = await fetchImpl(`${HOSH_URL}?chain=${chain}`);
    if (!resp.ok) throw new Error(`hosh responded ${resp.status}`);
    const json = await resp.json();
    if (!Array.isArray(json?.servers)) throw new Error("hosh payload has no servers array");
    store.set(cacheKey(chain), { at: now(), servers: json.servers });
    return json.servers;
  };

  // Resolves to the raw server array, or null when there is nothing to serve.
  // Never rejects: a launch must not hang or die on this. A failed request
  // falls back to a stale cache, which still beats the static list.
  const load = (chain) => {
    if (!SERVER_LIST_CHAINS.has(chain)) return Promise.resolve(null);

    const cached = readCache(chain);
    if (cached && now() - cached.at < SERVER_LIST_TTL_MS) {
      return Promise.resolve(cached.servers);
    }
    const pending = inFlight.get(chain);
    if (pending) return pending;

    const started = request(chain)
      .catch(() => (cached ? cached.servers : null))
      .finally(() => inFlight.delete(chain));
    inFlight.set(chain, started);
    return started;
  };

  // The list kept from an earlier fetch, whatever its age, or null. No request:
  // the launch reads this, and over Nym a fetch could hold it for 45 s.
  const cached = (chain) => {
    if (!SERVER_LIST_CHAINS.has(chain)) return null;
    return readCache(chain)?.servers ?? null;
  };

  return { load, cached };
}

module.exports = {
  createServerRegistry,
  HOSH_URL,
  SERVER_LIST_TTL_MS,
};
