import { useContext, useMemo } from "react";
import { ContextApp } from "../../context/ContextAppState";

/** What an amount reads while discreet mode is on. */
export const MASK = "••••";

const NAME_DOTS = ".....";

/** A name's first letter followed by dots, which is all discreet mode leaves of a contact (as mobile). */
export const maskName = (name: string): string => `${Array.from(name)[0] ?? ""}${NAME_DOTS}`;

/**
 * Discreet mode, and `hide`, which gives an amount's text back as written, or
 * the mask while the mode is on.
 */
export const useDiscreet = () => {
  const { discreet, setDiscreet } = useContext(ContextApp);
  const hide = (text: string): string => (discreet ? MASK : text);
  const hideName = (name: string): string => (discreet ? maskName(name) : name);
  return { discreet, setDiscreet, hide, hideName };
};

/** Contact names by address as they are shown: masked while discreet mode is on. */
export const useShownNames = (names: ReadonlyMap<string, string>): ReadonlyMap<string, string> => {
  const { discreet } = useContext(ContextApp);
  return useMemo(
    () => (discreet ? new Map(Array.from(names, ([address, name]) => [address, maskName(name)] as const)) : names),
    [discreet, names],
  );
};
