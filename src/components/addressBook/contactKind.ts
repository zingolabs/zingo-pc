import type { AvatarTone } from "../ui/Avatar";

export type ZcashAddressType = "unified" | "sapling" | "transparent" | "tex";

/**
 * A saved Zcash address's kind, read from its prefix: a list of contacts is
 * drawn too often to ask the native parser about each row, and a saved address
 * has already been through it.
 */
export function zcashAddressType(address: string): ZcashAddressType | undefined {
  const lower = address.toLowerCase();
  if (/^[tz]?u(test|regtest)?1/.test(lower)) return "unified";
  if (/^zs1|^ztestsapling1|^zregtestsapling1/.test(lower)) return "sapling";
  if (/^tex1|^textest1|^texregtest1/.test(lower)) return "tex";
  if (/^t[123m]/.test(lower)) return "transparent";
  return undefined;
}

/** A contact's avatar colour, the same every time for the same name. */
export function contactTone(label: string): AvatarTone {
  let hash = 0;
  for (const char of label) hash = (hash * 31 + char.charCodeAt(0)) | 0;
  return ((Math.abs(hash) % 5) + 1) as AvatarTone;
}
