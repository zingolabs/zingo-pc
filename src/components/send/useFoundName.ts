import { useContext, useMemo } from "react";
import { ServerChainNameEnum } from "../appstate";
import { ContextApp } from "../../context/ContextAppState";
import { useReverseNames } from "../../utils/reverseNames";

/** Whether an address is one of the open wallet's own. */
export function useIsOwnAddress(address: string): boolean {
  const { addressesUnified, addressesTransparent } = useContext(ContextApp);
  return useMemo(
    () => [...addressesUnified, ...addressesTransparent].some((a) => a.encoded_address === address),
    [addressesUnified, addressesTransparent, address],
  );
}

/**
 * The ZNS name of a pasted address, as "maria.zec", empty until there is one.
 * A contact or an own address is already known, so the indexer is not asked.
 */
export function useFoundName(address: string, chain: ServerChainNameEnum | ""): string {
  const { addressBook } = useContext(ContextApp);
  const own = useIsOwnAddress(address);
  const known = own || addressBook.some((entry) => entry.chain === chain && entry.address === address);
  const names = useReverseNames(address && !known ? [address] : [], chain || undefined);
  return names.get(address) ?? "";
}
