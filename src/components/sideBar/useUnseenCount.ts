import { useEffect, useMemo, useState } from "react";
import { ValueTransferKindEnum, type ValueTransferClass } from "../appstate";
import { markFresh } from "./freshRows";

const storageKey = (walletId: number, screen: string) => `zingo.seen.${walletId}.${screen}`;

const readSeen = (key: string): Set<string> | undefined => {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? new Set<string>(JSON.parse(raw)) : undefined;
  } catch {
    return undefined;
  }
};

/**
 * The received transfers that arrived since the user was last on a screen.
 * Being on it marks everything as seen. A wallet with nothing stored yet takes
 * its first non-empty list as seen, so an update does not flag the whole past.
 * An empty list is a wallet still loading or being left (a switch empties the
 * lists while the screen is still open): it is never stored over the record.
 * What the screen clears is lit there for a moment (`markFresh`).
 */
export function useUnseenCount(
  screen: string,
  walletId: number | undefined,
  transfers: ValueTransferClass[],
  onScreen: boolean,
): number {
  const keys = useMemo(
    () => [
      ...new Set(
        transfers.filter((vt) => vt.type === ValueTransferKindEnum.received && !!vt.txid).map((vt) => vt.txid),
      ),
    ],
    [transfers],
  );
  const key = walletId === undefined ? undefined : storageKey(walletId, screen);
  const [held, setHeld] = useState<{ key?: string; seen?: Set<string> }>({});
  const known = held.key === key ? held.seen : key ? readSeen(key) : undefined;

  useEffect(() => {
    if (!key) return;
    if (keys.length === 0 || (!onScreen && known)) {
      if (held.key !== key) setHeld({ key, seen: known });
      return;
    }
    // Only the transfers still listed are kept, so the store never outgrows the wallet.
    const next = new Set(keys);
    if (known && known.size === next.size && keys.every((k) => known.has(k))) {
      if (held.key !== key) setHeld({ key, seen: known });
      return;
    }
    if (onScreen && known)
      markFresh(
        screen,
        keys.filter((k) => !known.has(k)),
      );
    window.localStorage.setItem(key, JSON.stringify(keys));
    setHeld({ key, seen: next });
  }, [key, keys, onScreen, known, held.key, screen]);

  return known ? keys.filter((k) => !known.has(k)).length : 0;
}
