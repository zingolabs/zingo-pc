import { useContext, useEffect } from "react";
import { ContextApp } from "../../context/ContextAppState";
import { ipcRenderer } from "../../electronBridge";
import { useSwapAddresses } from "./useSwapAddresses";

type SavedAddressProps = {
  /** The wallet is open and past the loading screen. */
  enabled: boolean;
  /** A wallet's saved address changed: the wallet list is stale. */
  onSaved: () => void;
};

/**
 * Keeps each wallet's saved address, the one the recipient picker offers while
 * another wallet is open. Main picks it (public/savedAddress.js): the open
 * wallet's when its addresses or swaps change, and once per launch those of the
 * wallets not opened since this existed.
 */
export default function SavedAddress({ enabled, onSaved }: SavedAddressProps) {
  const { currentWallet, addressesUnified } = useContext(ContextApp);
  const swapAddresses = useSwapAddresses();
  const id = currentWallet?.id;

  useEffect(() => {
    if (!enabled || id === undefined || addressesUnified.length === 0) return;
    ipcRenderer
      .invoke("wallets:refreshSavedAddress", id)
      .then((changed: boolean) => changed && onSaved())
      .catch((err: unknown) => console.log("saved address refresh failed", err));
  }, [enabled, id, addressesUnified, swapAddresses, onSaved]);

  useEffect(() => {
    if (!enabled || id === undefined) return;
    ipcRenderer
      .invoke("wallets:backfillSavedAddresses", id)
      .then(() => onSaved())
      .catch((err: unknown) => console.log("saved address backfill failed", err));
  }, [enabled, id, onSaved]);

  return null;
}
