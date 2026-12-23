import { useContext, useMemo } from "react";
import { ContextApp } from "../../context/ContextAppState";

/** What an amount reads while discreet mode is on. */
export const MASK = "••••";

const NAME_DOTS = ".....";

/** A name's first letter followed by dots, which is all discreet mode leaves of a contact (as mobile). */
export const maskName = (name: string): string => `${Array.from(name)[0] ?? ""}${NAME_DOTS}`;

const ADDRESS_KEEP = 2;

/** An address's first characters, at least one hidden, followed by dots (as mobile's mask). */
export const maskAddress = (address: string): string => {
  const chars: string[] = Array.from(address);
  return `${chars.slice(0, Math.max(0, Math.min(ADDRESS_KEEP, chars.length - 1))).join("")}${NAME_DOTS}`;
};

/**
 * Discreet mode, and `hide`, which gives an amount's text back as written, or
 * the mask while the mode is on.
 */
export const useDiscreet = () => {
  const { discreet, setDiscreet } = useContext(ContextApp);
  const hide = (text: string): string => (discreet ? MASK : text);
  const hideName = (name: string): string => (discreet ? maskName(name) : name);
  /** An address as `shown` (usually shortened), or masked while the mode is on. */
  const hideAddress = (address: string, shown: string): string => (discreet ? maskAddress(address) : shown);
  return { discreet, setDiscreet, hide, hideName, hideAddress };
};

/** Contact names by address as they are shown: masked while discreet mode is on. */
export const useShownNames = (names: ReadonlyMap<string, string>): ReadonlyMap<string, string> => {
  const { discreet } = useContext(ContextApp);
  return useMemo(
    () => (discreet ? new Map(Array.from(names, ([address, name]) => [address, maskName(name)] as const)) : names),
    [discreet, names],
  );
};
