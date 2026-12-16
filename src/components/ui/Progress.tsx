import React from "react";
import { CheckIcon, TriangleAlertIcon, XIcon } from "lucide-react";
import Icon from "./Icon";
import styles from "./Overlay.module.css";

const clamp = (n: number) => Math.min(1, Math.max(0, n));

const fillTone = {
  accent: styles.fillAccent,
  syncing: styles.fillSyncing,
  warning: styles.fillWarning,
  danger: styles.fillDanger,
} as const;

type ProgressBarProps = {
  /** From 0 to 1. */
  value: number;
  label: string;
  /** syncing while it scans, accent when it is done or for a share of a total. */
  tone?: keyof typeof fillTone;
};

export const ProgressBar = ({ value, label, tone = "accent" }: ProgressBarProps) => {
  const pct = Math.round(clamp(value) * 100);
  return (
    <div
      className={styles.track}
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={pct}
    >
      <div className={`${styles.fill} ${fillTone[tone]}`} style={{ width: `${pct}%` }} />
    </div>
  );
};

type ProgressRingProps = {
  label: string;
  /** From 0 to 1; without it the ring spins. */
  value?: number;
  /** In px: 16, 20, 24 or 32. */
  size?: 16 | 20 | 24 | 32;
  /** The fill: accent when done or steady, syncing while the work runs. */
  tone?: "accent" | "syncing";
};

export const ProgressRing = ({ label, value, size = 20, tone = "accent" }: ProgressRingProps) => {
  const stroke = 2;
  const r = (size - stroke) / 2;
  const length = 2 * Math.PI * r;
  const shown = value === undefined ? 0.25 : clamp(value);
  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${size} ${size}`}
      role="progressbar"
      aria-label={label}
      aria-valuemin={value === undefined ? undefined : 0}
      aria-valuemax={value === undefined ? undefined : 100}
      aria-valuenow={value === undefined ? undefined : Math.round(shown * 100)}
      className={`${styles.ring} ${value === undefined ? styles.ringSpin : ""}`}
    >
      <circle className={styles.ringTrack} cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={stroke} />
      <circle
        className={`${styles.ringFill} ${tone === "syncing" ? styles.ringSyncing : ""}`}
        cx={size / 2}
        cy={size / 2}
        r={r}
        fill="none"
        strokeWidth={stroke}
        strokeLinecap="round"
        strokeDasharray={length}
        strokeDashoffset={length * (1 - shown)}
        transform={`rotate(-90 ${size / 2} ${size / 2})`}
      />
    </svg>
  );
};

/** stalled: the step in progress has taken too long, nothing has failed. */
export type StepState = "done" | "now" | "stalled" | "todo" | "error";

type StepIndicatorProps = {
  steps: readonly { label: React.ReactNode; state: StepState }[];
};

const stepClass: Record<StepState, string> = {
  done: styles.done,
  now: styles.now,
  stalled: styles.stalled,
  todo: "",
  error: styles.error,
};

/** The steps of a running action, as the send progress: done, now, to do, or failed. */
export const StepIndicator = ({ steps }: StepIndicatorProps) => (
  <ol className={styles.steps}>
    {steps.map((s, i) => (
      <li
        key={i}
        className={`${styles.step} ${stepClass[s.state]}`}
        aria-current={s.state === "now" || s.state === "stalled" ? "step" : undefined}
      >
        <span className={styles.stepDot} aria-hidden="true">
          {s.state === "done" ? (
            <Icon icon={CheckIcon} size="sm" />
          ) : s.state === "error" ? (
            <Icon icon={XIcon} size="sm" />
          ) : s.state === "stalled" ? (
            <Icon icon={TriangleAlertIcon} size="sm" />
          ) : (
            i + 1
          )}
        </span>
        {s.label}
      </li>
    ))}
  </ol>
);
