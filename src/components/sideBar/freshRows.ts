import { useSyncExternalStore } from "react";

/** How long a row the user had not seen stays lit; its CSS fades it out by then. */
export const FRESH_MS = 5000;

const EMPTY: ReadonlySet<string> = new Set();
const fresh = new Map<string, ReadonlySet<string>>();
const listeners = new Set<() => void>();

const notify = () => listeners.forEach((listener) => listener());

const update = (screen: string, change: (ids: Set<string>) => void) => {
  const next = new Set(fresh.get(screen));
  change(next);
  fresh.set(screen, next);
  notify();
};

/**
 * Lights the transfers a screen's count was about to clear, for `FRESH_MS`.
 * The count lives in the sidebar, and the screen it counts for is a sibling.
 */
export function markFresh(screen: string, txids: string[]): void {
  if (txids.length === 0) return;
  update(screen, (ids) => txids.forEach((txid) => ids.add(txid)));
  window.setTimeout(() => update(screen, (ids) => txids.forEach((txid) => ids.delete(txid))), FRESH_MS);
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/** The txids lit on a screen right now. */
export function useFreshTxids(screen: string): ReadonlySet<string> {
  return useSyncExternalStore(subscribe, () => fresh.get(screen) ?? EMPTY);
}
