import React from "react";
import { LoaderCircleIcon, type LucideIcon } from "lucide-react";
import Icon from "./Icon";
import styles from "./Button.module.css";

/**
 * primary: the one main action of a view or footer. secondary: a real
 * alternative, one per group. quiet: Back, Cancel, Close, Not now, Skip.
 * text: an inline link that moves forward. danger and dangerText:
 * destructive actions only. nym: an action that travels over Nym while Nym
 * is on for the session (DESIGN.md, Button hierarchy).
 */
export type ButtonVariant = "primary" | "secondary" | "quiet" | "text" | "danger" | "dangerText" | "nym";

export type ButtonProps = Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "type"> & {
  variant: ButtonVariant;
  /** small: inside banners, rows and toolbars only. */
  size?: "regular" | "small";
  /** An icon before the label, in the label's colour. */
  icon?: LucideIcon;
  /** Working: a spinner takes the icon's place and the button waits. */
  busy?: boolean;
  type?: "button" | "submit";
};

const Button = ({
  variant,
  size = "regular",
  icon,
  busy = false,
  type = "button",
  disabled,
  className,
  children,
  ...rest
}: ButtonProps) => {
  const classes = [styles.button, styles[variant], size === "small" ? styles.small : "", className ?? ""]
    .filter(Boolean)
    .join(" ");
  return (
    <button {...rest} type={type} className={classes} disabled={disabled || busy} aria-busy={busy || undefined}>
      {busy ? (
        <Icon icon={LoaderCircleIcon} size="md" className={styles.spinner} />
      ) : (
        icon && <Icon icon={icon} size="md" />
      )}
      {children}
    </button>
  );
};

export default Button;
