import { ipcRenderer } from "../electronBridge";
import { extractZnsName } from "./zns";

export type ZcashMeProfile = {
  username: string;
  displayName: string | null;
  address: string;
  addressVerified: boolean;
  links: { label: string; url: string }[];
};

export type ZcashMeResult =
  | { ok: true; profile: ZcashMeProfile }
  | { ok: false; reason: "not-found" | "network" | "invalid-name" };

export type ProfileTrust = "verified" | "unverified" | "mismatch";

/**
 * Whether a profile vouches for the address being paid. ZNS and Zcash.me are
 * separate registries, so a mismatch is not proof of fraud: it only means the
 * profile says nothing about this address.
 */
export function profileTrust(profile: ZcashMeProfile, payingTo: string): ProfileTrust {
  if (profile.address !== payingTo) return "mismatch";
  return profile.addressVerified ? "verified" : "unverified";
}

/** Looks up the Zcash.me profile for a name or a ZNS alias such as "maria.zec". */
export async function resolveZcashMeProfile(nameOrAlias: string): Promise<ZcashMeResult> {
  const name = extractZnsName(nameOrAlias) ?? nameOrAlias.trim().toLowerCase();
  return ipcRenderer.invoke("zcashme:lookup", name);
}
