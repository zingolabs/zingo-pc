/** One of the wallet's own addresses, as the contact picker offers it. */
export type MineEntry = {
  address: string;
  name: string;
  /** The newest unified address: the one Receive shows. */
  current: boolean;
  transparent: boolean;
};

/**
 * The wallet's own addresses, unified then external transparent, oldest
 * first as mobile lists them: each named by its kind, its number when there
 * are several, and the name the wallet gave it.
 */
export const mineEntries = (
  unified: string[],
  transparent: string[],
  nameOf: (address: string) => string,
  kinds: { unified: string; transparent: string },
  query: string,
): MineEntry[] => {
  const q = query.trim().toLowerCase();
  const named = (list: string[], kind: string, isTransparent: boolean): MineEntry[] =>
    list.map((address, i) => {
      const tag = nameOf(address);
      return {
        address,
        name: `${kind}${list.length > 1 ? ` ${i + 1}` : ""}${tag ? ` · ${tag}` : ""}`,
        current: !isTransparent && i === list.length - 1,
        transparent: isTransparent,
      };
    });
  return [...named(unified, kinds.unified, false), ...named(transparent, kinds.transparent, true)].filter(
    (m) => q.length === 0 || m.name.toLowerCase().includes(q) || m.address.toLowerCase().includes(q),
  );
};
