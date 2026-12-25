import { WalletType } from "../components/appstate";

/** Up or down one place among the wallets of the same network. */
export type WalletMove = "up" | "down";

/**
 * Orders wallets as the user placed them, then by id. A wallet never moved
 * (no `order`) follows the moved ones, oldest first.
 */
export const compareWalletOrder = (a: WalletType, b: WalletType): number => {
  const placed = (w: WalletType): boolean => typeof w.order === "number";
  if (placed(a) !== placed(b)) return placed(a) ? -1 : 1;
  if (placed(a) && placed(b) && a.order !== b.order) return (a.order as number) - (b.order as number);
  return a.id - b.id;
};

/** The ids of the wallet's network in their new order, or null when it cannot move that way. */
export const reorderedIds = (wallets: readonly WalletType[], id: number, move: WalletMove): number[] | null => {
  const wallet = wallets.find((w) => w.id === id);
  if (!wallet) return null;
  const ids = wallets
    .filter((w) => w.chain_name === wallet.chain_name)
    .sort(compareWalletOrder)
    .map((w) => w.id);
  const from = ids.indexOf(id);
  const to = move === "up" ? from - 1 : from + 1;
  if (to < 0 || to >= ids.length) return null;
  [ids[from], ids[to]] = [ids[to], ids[from]];
  return ids;
};
