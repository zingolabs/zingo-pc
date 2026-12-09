import { useContext } from "react";
import { ContextApp } from "../../context/ContextAppState";

/** What an amount reads while discreet mode is on. */
export const MASK = "••••";

/**
 * Discreet mode, and `hide`, which gives an amount's text back as written, or
 * the mask while the mode is on.
 */
export const useDiscreet = () => {
  const { discreet, setDiscreet } = useContext(ContextApp);
  const hide = (text: string): string => (discreet ? MASK : text);
  return { discreet, setDiscreet, hide };
};
