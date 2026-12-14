import React from "react";
import styles from "./Field.module.css";

type ChoiceProps = Omit<React.InputHTMLAttributes<HTMLInputElement>, "type"> & {
  label: React.ReactNode;
};

/** A checkbox with its label; the whole line toggles it. */
export const Checkbox = ({ label, className, ...rest }: ChoiceProps) => (
  <label className={[styles.choice, className ?? ""].filter(Boolean).join(" ")}>
    <input {...rest} type="checkbox" className={styles.checkbox} />
    {label}
  </label>
);

/** One option of a radio group; give every option of the group the same `name`. */
export const Radio = ({ label, className, ...rest }: ChoiceProps) => (
  <label className={[styles.choice, className ?? ""].filter(Boolean).join(" ")}>
    <input {...rest} type="radio" className={styles.radio} />
    {label}
  </label>
);

export type SwitchProps = Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "type" | "onChange" | "role"> & {
  checked: boolean;
  onChange: (checked: boolean) => void;
  /** Names the switch for screen readers when no visible label sits beside it. */
  label: string;
  /** nym: the session's Nym switch; accent: every other on/off setting. */
  tone?: "accent" | "nym";
};

export const Switch = ({ checked, onChange, label, tone = "accent", className, ...rest }: SwitchProps) => (
  <button
    {...rest}
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={label}
    onClick={() => onChange(!checked)}
    className={[styles.switch, tone === "nym" ? styles.switchNym : styles.switchAccent, className ?? ""]
      .filter(Boolean)
      .join(" ")}
  />
);
