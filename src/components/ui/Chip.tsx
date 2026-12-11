import React from "react";
import styles from "./Button.module.css";

type ChipProps = {
  selected: boolean;
  onClick: () => void;
  children: React.ReactNode;
};

/** A pill that picks one of a few presets, each on its own: a chart's range. */
const Chip = ({ selected, onClick, children }: ChipProps) => (
  <button
    type="button"
    className={[styles.chip, selected ? styles.chipOn : ""].filter(Boolean).join(" ")}
    aria-pressed={selected}
    onClick={onClick}
  >
    {children}
  </button>
);

export default Chip;
