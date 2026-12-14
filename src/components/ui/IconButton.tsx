import React from "react";
import type { LucideIcon } from "lucide-react";
import Icon from "./Icon";
import styles from "./Button.module.css";

export type IconButtonProps = Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "type" | "aria-label" | "title"> & {
  icon: LucideIcon;
  /** Names the button for screen readers and shows as its tooltip. */
  label: string;
};

/** A round, borderless button that holds one icon: Close, Copy, More. */
const IconButton = ({ icon, label, className, ...rest }: IconButtonProps) => (
  <button
    {...rest}
    type="button"
    aria-label={label}
    title={label}
    className={[styles.iconButton, className ?? ""].filter(Boolean).join(" ")}
  >
    <Icon icon={icon} size="md" />
  </button>
);

export default IconButton;
