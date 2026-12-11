import { ChainNameEnum } from "./enums/ChainNameEnum";
import { SWAP_ADDRESS_CHAINS, nearAccountNeedsConfirm } from "./addressValidators";
import { validateAddressForChain } from "./validateAddressForChain";
import { isZnsAlias } from "../utils/zns";

/**
 * The chains an address could plausibly belong to, for the address-book / swap
 * "chain" selector.
 *
 * - Empty address → every validatable chain (nothing to narrow by yet).
 * - Non-empty → only the chains whose validator accepts it (an EVM `0x…`
 *   address matches the whole EVM family; a BTC/SOL/ZEC address matches one).
 *
 * ZEC is checked by zingolib (against the given Zcash network); the rest by the
 * format-only regex validators — same dispatch as `validateAddressForChain`.
 * Order follows `SWAP_ADDRESS_CHAINS` (ZEC/BTC/ETH first).
 */
export async function possibleChainsForAddress(address: string, zcashChain: ChainNameEnum): Promise<string[]> {
  const addr = address.trim();
  if (!addr) {
    return [...SWAP_ADDRESS_CHAINS];
  }
  // A ZNS name (`alice.zcash`) is a Zcash contact, resolved later; it is not
  // a Zcash address, and it is a valid NEAR account name.
  if (isZnsAlias(addr)) {
    return ["ZEC"];
  }
  const checks = await Promise.all(
    SWAP_ADDRESS_CHAINS.map(async (chain) => ({
      chain,
      ok: await validateAddressForChain(chain, addr, zcashChain),
    })),
  );
  const chains = checks.filter((c) => c.ok).map((c) => c.chain);
  // An ambiguous NEAR name is offered only when no other chain takes the
  // address: a lowercase `bc1q…` or `thor1…` is a valid NEAR name too, and
  // NEAR beside it would hide what the address really is.
  return nearAccountNeedsConfirm(addr) && chains.length > 1 ? chains.filter((c) => c !== "NEAR") : chains;
}
