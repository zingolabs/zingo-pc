import { useEffect, useState } from "react";
import Utils, { type AddressDisplayKind } from "../../utils/utils";
import { ServerChainNameEnum } from "../appstate";

/** The kind a payment to `address` reaches on `chain`, undefined until zingolib parses it. */
export const useAddressKind = (address: string, chain: "" | ServerChainNameEnum): AddressDisplayKind | undefined => {
  const [kind, setKind] = useState<AddressDisplayKind>();
  useEffect(() => {
    setKind(undefined);
    if (!address) return;
    let live = true;
    Utils.getDisplayKind(address, chain).then((found) => live && setKind(found));
    return () => {
      live = false;
    };
  }, [address, chain]);
  return kind;
};
