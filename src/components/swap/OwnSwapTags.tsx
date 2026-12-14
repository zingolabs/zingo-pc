import { useContext, useEffect } from "react";
import { ContextApp } from "../../context/ContextAppState";
import type { AddressBookEntryClass } from "../appstate";
import { useSwapAddresses } from "./useSwapAddresses";

type OwnSwapTagsProps = {
  claim: (entries: AddressBookEntryClass[]) => void;
};

/** Hands over the shared book's entries of addresses the open wallet's swaps made, to become its tags. */
export default function OwnSwapTags({ claim }: OwnSwapTagsProps) {
  const { addressBook } = useContext(ContextApp);
  const swapAddresses = useSwapAddresses();

  useEffect(() => {
    const stray = addressBook.filter((entry) => !entry.own && swapAddresses.has(entry.address));
    if (stray.length > 0) claim(stray);
  }, [addressBook, swapAddresses, claim]);

  return null;
}
