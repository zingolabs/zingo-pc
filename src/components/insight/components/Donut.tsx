import React from "react";
import styles from "../Insight.module.css";

const SIZE = 240;
const C = SIZE / 2;
const R = 84;
const SW = 26;
const POP = 8;
/** The smallest share that has room for its percentage inside the arc. */
const LABEL_SHARE = 0.08;

export type Slice = { key: string; value: number; color: string; label: string };

type Arc = Slice & { a0: number; a1: number; share: number };

const arcs = (slices: Slice[]): Arc[] => {
  const total = slices.reduce((s, x) => s + x.value, 0);
  let at = -Math.PI / 2;
  return slices.map((s) => {
    const a0 = at;
    at += (s.value / total) * Math.PI * 2;
    return { ...s, a0, a1: at, share: s.value / total };
  });
};

const point = (angle: number): string => `${C + Math.cos(angle) * R} ${C + Math.sin(angle) * R}`;

/** A percentage for a share: whole above 1%, one decimal below. */
export const percent = (share: number): string => {
  const pct = share * 100;
  return `${pct < 1 ? pct.toFixed(1) : Math.round(pct)}%`;
};

type DonutProps = {
  slices: Slice[];
  selected: string | null;
  onSelect: (key: string) => void;
  /** The total, or the selected slice's value, and two lines under it. */
  value: string;
  unit: string;
  line1: string;
  line2: string;
  line2Color?: string;
  label: string;
};

/** Where the sends went: a ring of separated, rounded arcs with the total, or the selected one, in the middle. */
const Donut = ({ slices, selected, onSelect, value, unit, line1, line2, line2Color, label }: DonutProps) => {
  const all = arcs(slices);
  // The round caps reach past an arc's ends: trim each end by a cap and a gap.
  const cap = (SW / 2 + 3) / R;
  return (
    <svg
      width={SIZE}
      height={SIZE}
      viewBox={`0 0 ${SIZE} ${SIZE}`}
      role="img"
      aria-label={label}
      className={styles.donut}
    >
      <circle cx={C} cy={C} r={R} fill="none" strokeWidth={SW} className={styles.ring} />
      {all.map((a) => {
        const mid = (a.a0 + a.a1) / 2;
        const on = selected === a.key;
        const s0 = a.a0 + cap;
        const s1 = a.a1 - cap;
        return (
          <g
            key={a.key}
            data-testid={`insight-arc-${a.key}`}
            className={`${styles.arc} ${selected && !on ? styles.arcDimmed : ""}`}
            style={on ? { transform: `translate(${Math.cos(mid) * POP}px, ${Math.sin(mid) * POP}px)` } : undefined}
            onClick={() => onSelect(a.key)}
          >
            <title>{`${a.label} · ${percent(a.share)}`}</title>
            {all.length === 1 ? (
              <circle cx={C} cy={C} r={R} fill="none" stroke={a.color} strokeWidth={SW} />
            ) : s1 <= s0 ? (
              <circle cx={C + Math.cos(mid) * R} cy={C + Math.sin(mid) * R} r={SW / 2} fill={a.color} />
            ) : (
              <path
                d={`M${point(s0)}A${R} ${R} 0 ${s1 - s0 > Math.PI ? 1 : 0} 1 ${point(s1)}`}
                fill="none"
                stroke={a.color}
                strokeWidth={SW}
                strokeLinecap="round"
              />
            )}
            {a.share >= LABEL_SHARE && (
              <text
                x={C + Math.cos(mid) * R}
                y={C + Math.sin(mid) * R + 4}
                textAnchor="middle"
                className={styles.arcLabel}
              >
                {percent(a.share)}
              </text>
            )}
          </g>
        );
      })}
      <text x={C} y={C - 6} textAnchor="middle" className={value.length > 9 ? styles.centerLong : styles.center}>
        {value}
        {unit && <tspan className={styles.centerUnit}>{` ${unit}`}</tspan>}
      </text>
      <text x={C} y={C + 14} textAnchor="middle" className={styles.centerLine1}>
        {line1}
      </text>
      <text
        x={C}
        y={C + 31}
        textAnchor="middle"
        className={styles.centerLine2}
        style={line2Color ? { fill: line2Color } : undefined}
      >
        {line2}
      </text>
    </svg>
  );
};

export default Donut;
