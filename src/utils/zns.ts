// Zcash Names Service (ZNS) — renderer-side client.
//
// The actual network call is made by the main process via the "zns:resolve"
// IPC handler (which uses the `zcashname-sdk` package). The renderer cannot
// do it directly because:
//   - the production CSP forbids `connect-src` to external hosts
//   - cross-origin fetch from `file://` is blocked by CORS
//   - MAS / Flatpak sandboxes grant network at the app level (main process)
//
// This module keeps the public API stable (callers don't know about IPC) and
// adds an in-memory cache so a debounced UI doesn't hammer the indexer.

import { ServerChainNameEnum } from "../components/appstate";
import { ipcRenderer } from "../electronBridge";

// Names must be [a-z0-9]{1,62} per the ZNS protocol.
const ZNS_NAME_RE = /^[a-z0-9]{1,62}$/;

// The suffix is ours, not the protocol's: a registration is the bare name
// and the rules forbid a dot inside it, so the registry never sees
// ".zcash" or ".zec" and cannot tell them apart. What the suffix decides
// here is whether the user means a name at all, rather than a mistyped
// address.
//
// Which is why this list stays closed. Accepting any suffix would turn a
// fumbled address, a domain or half an email into a silent lookup of
// whoever owns its first label, and hand back a real address to send to.
// These two earn their place by being in circulation — .zcash from
// zcashnames itself, .zec from Edge, which hands out names in that form —
// so someone typing one is asking for a name. Nothing else is.
const ZNS_ALIAS_RE = /^([a-z0-9]{1,62})\.(?:zcash|zec)$/i;

const CACHE_TTL_MS = 5 * 60 * 1000;
type CacheEntry = { address: string | null; expiresAt: number };
const cache: Map<string, CacheEntry> = new Map();

/**
 * A registry action on a name. The new mint (whitepaper section 4) writes
 * claim, update, release, sale, list, auction and delist; the old indexer
 * wrote CLAIM, BUY, UPDATE, DELIST and RELEASE.
 */
export type ZnsAction = "CLAIM" | "BUY" | "SALE" | "UPDATE" | "LIST" | "AUCTION" | "DELIST" | "RELEASE";

const ZNS_ACTIONS: readonly string[] = ["CLAIM", "BUY", "SALE", "UPDATE", "LIST", "AUCTION", "DELIST", "RELEASE"];

/** The action the indexer reported, in whatever case it spells it, or undefined. */
export const toZnsAction = (raw: unknown): ZnsAction | undefined => {
  if (typeof raw !== "string") return undefined;
  const action = raw.toUpperCase();
  return ZNS_ACTIONS.includes(action) ? (action as ZnsAction) : undefined;
};

/** Whether `action` gave the name a new owner: a new claim, or a purchase. */
export const isNewOwnerAction = (action: ZnsAction | undefined): boolean =>
  action === "CLAIM" || action === "BUY" || action === "SALE";

export type ZnsResolveResult =
  | { ok: true; address: string; action?: ZnsAction }
  | { ok: false; reason: "not-found" | "network" | "unsupported-chain" | "invalid-name" };

/** One entry of a name's history, oldest first once sorted with `byChainOrder`. */
export type ZnsEvent = { action?: ZnsAction; address?: string; height: number; index: number };

const byChainOrder = (a: ZnsEvent, b: ZnsEvent): number => a.height - b.height || a.index - b.index;

/**
 * Whether the name changed hands since it last pointed at `previous`: an
 * entry after that one gave it a new owner or released it, or that entry
 * was itself a release. Undefined when the history never pointed at
 * `previous`, or there is none to read.
 */
export const changedHandsSince = (history: ZnsEvent[] | undefined, previous: string): boolean | undefined => {
  if (!history) return undefined;
  const events: ZnsEvent[] = [...history].sort(byChainOrder);
  const at: number = events.map((event: ZnsEvent) => event.address).lastIndexOf(previous);
  if (at < 0) return undefined;
  return events
    .slice(at)
    .some((event: ZnsEvent, i: number) => event.action === "RELEASE" || (i > 0 && isNewOwnerAction(event.action)));
};

/**
 * The history of `name` as the indexer gives it, or undefined when the
 * indexer did not give it. Asked only when a name moved.
 */
export async function znsHistory(name: string, chain: ServerChainNameEnum | ""): Promise<ZnsEvent[] | undefined> {
  const bare = name.includes(".") ? extractZnsName(name) : name.trim().toLowerCase();
  if (!bare || !ZNS_NAME_RE.test(bare)) return undefined;
  const raw: { ok: boolean; events?: { action?: unknown; address?: unknown; height?: unknown; index?: unknown }[] } =
    await ipcRenderer.invoke("zns:events", bare, chain);
  if (!raw?.ok || !Array.isArray(raw.events)) return undefined;
  return raw.events.flatMap((event) =>
    Number.isSafeInteger(event.height)
      ? [
          {
            action: toZnsAction(event.action),
            address: typeof event.address === "string" ? event.address : undefined,
            height: event.height as number,
            index: Number.isSafeInteger(event.index) ? (event.index as number) : 0,
          },
        ]
      : [],
  );
}

/** True if `s` looks like a ZNS alias (e.g. "alice.zcash" or "alice.zec"). */
export function isZnsAlias(s: string): boolean {
  return ZNS_ALIAS_RE.test(s.trim());
}

/** Strips the suffix; returns null if `s` is not a valid alias. */
export function extractZnsName(s: string): string | null {
  const m = s.trim().toLowerCase().match(ZNS_ALIAS_RE);
  return m ? m[1] : null;
}

/**
 * True when two strings name the same ZNS registration.
 *
 * The registry stores a bare label, so "pepe.zcash" and "pepe.zec" are one
 * name written two ways — and so are "Pepe.zcash" and "pepe.zcash". Comparing
 * the text as typed would file them as separate contacts that resolve to the
 * same address.
 */
export function isSameZnsAlias(a: string, b: string): boolean {
  const name = extractZnsName(a);
  return name !== null && name === extractZnsName(b);
}

/**
 * The label of a contact saved from a ZNS alias: the name the user gave it,
 * then the alias in parentheses, as in "Pepe (pepe.zec)".
 *
 * Written by the startup migration of contacts that stored the alias itself.
 * Contacts saved before `znsAlias` existed carry the name only here, and
 * `znsAliasInLabel` reads it back. Adding one that is already there changes
 * nothing.
 */
export function labelWithZnsAlias(label: string, alias: string): string {
  const trimmed = label.trim();
  const suffix = ` (${alias.trim().toLowerCase()})`;
  return trimmed.toLowerCase().endsWith(suffix.toLowerCase()) ? trimmed : `${trimmed}${suffix}`;
}

/**
 * The alias at the end of a label `labelWithZnsAlias` wrote, when the label
 * holds exactly one: "Pepe (pepe.zec)" gives "pepe.zec".
 */
export function znsAliasInLabel(label: string): string | null {
  const found = [...label.matchAll(/\(([a-z0-9]{1,62}\.(?:zcash|zec))\)/gi)];
  if (found.length !== 1 || !label.trim().endsWith(found[0][0])) return null;
  return found[0][1].toLowerCase();
}

/**
 * Resolve a name (or a full alias like "alice.zcash") to a UA via the
 * main-process IPC. `fresh` skips the cache: the lookup right before a payment
 * must see a change made a minute ago.
 */
export async function resolveZnsAlias(
  aliasOrName: string,
  chain: ServerChainNameEnum | "",
  { fresh = false }: { fresh?: boolean } = {},
): Promise<ZnsResolveResult> {
  const bare = aliasOrName.includes(".") ? extractZnsName(aliasOrName) : aliasOrName.trim().toLowerCase();
  if (!bare || !ZNS_NAME_RE.test(bare)) return { ok: false, reason: "invalid-name" };

  const cacheKey = `${chain}:${bare}`;
  const cached = cache.get(cacheKey);
  if (!fresh && cached && cached.expiresAt > Date.now()) {
    return cached.address ? { ok: true, address: cached.address } : { ok: false, reason: "not-found" };
  }

  const raw: ZnsResolveResult = await ipcRenderer.invoke("zns:resolve", bare, chain);
  const result: ZnsResolveResult = raw?.ok ? { ...raw, action: toZnsAction(raw.action) } : raw;

  // Cache successful resolutions and not-found (negative caching), but NOT
  // network / unsupported-chain errors — those should retry next call.
  if (result?.ok) {
    cache.set(cacheKey, { address: result.address, expiresAt: Date.now() + CACHE_TTL_MS });
  } else if (result?.reason === "not-found") {
    cache.set(cacheKey, { address: null, expiresAt: Date.now() + CACHE_TTL_MS });
  }

  return result;
}

/** Test-only: drop all cached entries. */
export function _clearZnsCacheForTests(): void {
  cache.clear();
}
