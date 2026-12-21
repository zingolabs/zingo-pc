import React from "react";
import styles from "./Surface.module.css";

export type SegmentedOption<T extends string> = { value: T; label: React.ReactNode };

type SegmentedProps<T extends string> = {
  /** Names the group for assistive tech. */
  label: string;
  options: readonly SegmentedOption<T>[];
  value: T;
  onChange: (value: T) => void;
  /** Spread over the row, each option an equal share: tabs over a list. */
  fill?: boolean;
  /** Smaller, for a card's head that also holds its title. */
  compact?: boolean;
};

/** A row of pill filters in one capsule; exactly one is on. */
export const Segmented = <T extends string>({
  label,
  options,
  value,
  onChange,
  fill = false,
  compact = false,
}: SegmentedProps<T>) => (
  <div
    className={[styles.segmented, fill ? styles.segmentedFill : "", compact ? styles.segmentedCompact : ""]
      .filter(Boolean)
      .join(" ")}
    role="group"
    aria-label={label}
  >
    {options.map((o) => (
      <button
        key={o.value}
        type="button"
        className={`${styles.segment} ${o.value === value ? styles.segmentOn : ""}`}
        aria-pressed={o.value === value}
        onClick={() => onChange(o.value)}
      >
        {o.label}
      </button>
    ))}
  </div>
);

export default Segmented;
