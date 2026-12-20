// Buying a Zcash Name from the wallet: what it costs, the payment that asks
// the mint for it, and the claims the wallet has already sent.

import { ServerChainNameEnum, ValueTransferClass, ValueTransferKindEnum } from "../components/appstate";
import { ipcRenderer } from "../electronBridge";

export type ZnsTerm = { years: number } | "forever";

export type ZnsAvailability =
  | { ok: true; available: boolean; annualUsd: number; foreverUsd: number }
  | { ok: false; reason: "network" | "unsupported-chain" | "invalid-name" };

export type ZnsClaimUri =
  | { ok: true; uri: string }
  | { ok: false; reason: "network" | "unsupported-chain" | "invalid-name" | "taken" | "invalid-claim" };

/**
 * Added to the price. The mint converts USD at the highest rate of its latest
 * checks, and returns a payment that falls short, less a fee.
 */
export const PRICE_MARGIN = 0.05;

/** The bare name in what was typed: "Alice.zcash" is "alice". */
export const claimNameOf = (typed: string): string =>
  typed
    .trim()
    .toLowerCase()
    .replace(/\.(?:zcash|zec)$/, "");

export const isClaimName = (name: string): boolean => /^[a-z0-9]{1,62}$/.test(name);

/** Whether `name` is free, and its price. The name never leaves the device. */
export const checkZnsAvailability = (name: string, chain: ServerChainNameEnum | ""): Promise<ZnsAvailability> =>
  ipcRenderer.invoke("zns:availability", name, chain);

/** The claim as a zcash: URI: the mint's treasury, the amount and the memo. */
export const buildZnsClaimUri = (
  claim: { name: string; ua: string; term: ZnsTerm; amount: string },
  chain: ServerChainNameEnum | "",
): Promise<ZnsClaimUri> => ipcRenderer.invoke("zns:claimUri", claim, chain);

/**
 * The ZEC to send for a USD price, margin included, rounded up to four places.
 * What is taken off before rounding is only the noise of binary fractions.
 */
export const claimAmount = (usd: number, usdPerZec: number): string =>
  (Math.ceil(((usd * (1 + PRICE_MARGIN)) / usdPerZec) * 1e4 - 1e-6) / 1e4).toFixed(4);

export type ZnsClaim = { name: string; ua: string; transfer: ValueTransferClass };

const CLAIM_MEMO_RE = /^ZNS:claim:(?:\d{1,2}y|forever):([a-z0-9]{1,63}):(u[a-z0-9]+)$/;

/**
 * The claims this wallet sent, the latest for each name, read from the memos in
 * its history: nothing else has to be kept for them to survive a restart.
 */
export const claimsIn = (transfers: ValueTransferClass[]): ZnsClaim[] => {
  const claims = new Map<string, ZnsClaim>();
  for (const transfer of transfers) {
    if (transfer.type !== ValueTransferKindEnum.sent) continue;
    const match = (transfer.memos ?? []).join("").match(CLAIM_MEMO_RE);
    if (!match) continue;
    const [, name, ua] = match;
    const known = claims.get(name);
    if (!known || known.transfer.time < transfer.time) claims.set(name, { name, ua, transfer });
  }
  return [...claims.values()].sort((a, b) => b.transfer.time - a.transfer.time);
};
