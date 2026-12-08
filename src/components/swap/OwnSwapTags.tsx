import { useContext, useEffect } from "react";
import { ContextApp } from "../../context/ContextAppState";
import { useSwapAddresses } from "./useSwapAddresses";

type OwnSwapTagsProps = {
  markOwn: (addresses: ReadonlySet<string>) => void;
};

/** Marks as own the book entries of the addresses the open wallet's swaps made, for every wallet that shares the book. */
export default function OwnSwapTags({ markOwn }: OwnSwapTagsProps) {
  const { addressBook } = useContext(ContextApp);
  const swapAddresses = useSwapAddresses();

  useEffect(() => {
    if (addressBook.some((entry) => !entry.own && swapAddresses.has(entry.address))) {
      markOwn(new Set(swapAddresses.keys()));
    }
  }, [addressBook, swapAddresses, markOwn]);

  return null;
}
