import React, { useId, useLayoutEffect, useRef, useState } from "react";
import styles from "./Field.module.css";

/** How the field reads its content: blue at rest and in focus, green when valid, red when not. */
export type FieldTone = "neutral" | "valid" | "invalid" | "warning";

type FieldFrameProps = {
  id: string;
  label?: React.ReactNode;
  /** Beside the label, on its right: a link or a count. */
  labelAside?: React.ReactNode;
  help?: React.ReactNode;
  tone: FieldTone;
  children: React.ReactNode;
};

const helpTone: Record<FieldTone, string> = {
  neutral: "",
  valid: styles.helpValid,
  invalid: styles.helpInvalid,
  warning: styles.helpWarning,
};

/** The label, control and help line every field shares. */
export const FieldFrame = ({ id, label, labelAside, help, tone, children }: FieldFrameProps) => (
  <div className={styles.field}>
    {(label || labelAside) && (
      <div className={styles.label}>
        {label && <label htmlFor={id}>{label}</label>}
        {labelAside}
      </div>
    )}
    {children}
    {help && (
      <div id={`${id}-help`} className={[styles.help, helpTone[tone]].filter(Boolean).join(" ")}>
        {help}
      </div>
    )}
  </div>
);

export const inputClasses = (tone: FieldTone, extra: (string | false | undefined)[] = []): string =>
  [styles.input, tone === "valid" && styles.valid, tone === "invalid" && styles.invalid, ...extra]
    .filter(Boolean)
    .join(" ");

type CommonProps = {
  label?: React.ReactNode;
  labelAside?: React.ReactNode;
  help?: React.ReactNode;
  tone?: FieldTone;
  /** Addresses, keys and ids. */
  mono?: boolean;
};

export type TextFieldProps = CommonProps &
  React.InputHTMLAttributes<HTMLInputElement> & {
    /** Icon buttons inside the field, on its right: paste, scan, contacts. */
    trailing?: React.ReactNode;
  };

const TextField = ({
  label,
  labelAside,
  help,
  tone = "neutral",
  mono,
  trailing,
  id,
  className,
  ...rest
}: TextFieldProps) => {
  const ownId = useId();
  const fieldId = id ?? ownId;
  // The text stops where the trailing content starts, however much of it there is.
  const trailingRef = useRef<HTMLDivElement>(null);
  const [trailingWidth, setTrailingWidth] = useState<number>(0);
  const hasTrailing: boolean = !!trailing;
  useLayoutEffect(() => {
    const el = trailingRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => setTrailingWidth(el.offsetWidth));
    observer.observe(el);
    return () => observer.disconnect();
  }, [hasTrailing]);
  return (
    <FieldFrame id={fieldId} label={label} labelAside={labelAside} help={help} tone={tone}>
      <div
        className={styles.control}
        style={trailingWidth ? ({ "--trailing-width": `${trailingWidth}px` } as React.CSSProperties) : undefined}
      >
        <input
          {...rest}
          id={fieldId}
          aria-invalid={tone === "invalid" || undefined}
          aria-describedby={help ? `${fieldId}-help` : undefined}
          className={inputClasses(tone, [mono && styles.mono, !!trailing && styles.withTrailing, className])}
        />
        {trailing && (
          <div
            ref={trailingRef}
            className={`${styles.trailing} ${typeof trailing === "string" ? styles.trailingText : ""}`}
          >
            {trailing}
          </div>
        )}
      </div>
    </FieldFrame>
  );
};

export type TextAreaProps = CommonProps & React.TextareaHTMLAttributes<HTMLTextAreaElement>;

export const TextArea = ({
  label,
  labelAside,
  help,
  tone = "neutral",
  mono,
  id,
  className,
  ...rest
}: TextAreaProps) => {
  const ownId = useId();
  const fieldId = id ?? ownId;
  return (
    <FieldFrame id={fieldId} label={label} labelAside={labelAside} help={help} tone={tone}>
      <textarea
        {...rest}
        id={fieldId}
        aria-invalid={tone === "invalid" || undefined}
        aria-describedby={help ? `${fieldId}-help` : undefined}
        className={inputClasses(tone, [mono && styles.mono, className])}
      />
    </FieldFrame>
  );
};

export default TextField;
