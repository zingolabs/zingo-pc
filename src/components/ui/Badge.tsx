import React from "react";
import type { LucideIcon } from "lucide-react";
import Icon from "./Icon";
import styles from "./Surface.module.css";

export type Tone =
  | "accent"
  | "warning"
  | "danger"
  | "muted"
  | "nym"
  | "viewOnly"
  | "transparent"
  | "ironwood"
  | "contact"
  | "zns"
  | "wallet";

const toneClass: Record<Tone, string> = {
  accent: styles.toneAccent,
  warning: styles.toneWarning,
  danger: styles.toneDanger,
  muted: styles.toneMuted,
  nym: styles.toneNym,
  viewOnly: styles.toneViewOnly,
  transparent: styles.toneTransparent,
  ironwood: styles.toneIronwood,
  contact: styles.category2,
  zns: styles.category5,
  wallet: styles.toneWallet,
};

type BadgeProps = {
  tone: Tone;
  icon?: LucideIcon;
  children: React.ReactNode;
  className?: string;
};

/** A square-cornered label for what a thing is: Fully shielded, Contact, ZNS, Public recipient. */
export const Badge = ({ tone, icon, children, className }: BadgeProps) => (
  <span className={[styles.badge, toneClass[tone], className ?? ""].filter(Boolean).join(" ")}>
    {icon && <Icon icon={icon} size="sm" />}
    {children}
  </span>
);

/** A round-cornered label for a state that changes: Confirmed, Pending, Failed. */
export const StatusPill = ({ tone, icon, children, className }: BadgeProps) => (
  <span className={[styles.pill, toneClass[tone], className ?? ""].filter(Boolean).join(" ")}>
    {icon && <Icon icon={icon} size="sm" />}
    {children}
  </span>
);
