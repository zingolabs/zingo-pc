import React from "react";
import type { LucideIcon } from "lucide-react";
import Icon from "./Icon";
import styles from "./Surface.module.css";

export type AvatarTone = "neutral" | "danger" | 1 | 2 | 3 | 4 | 5;

const toneClass = (tone: AvatarTone): string =>
  tone === "neutral" ? styles.avatarNeutral : tone === "danger" ? styles.toneDanger : styles[`category${tone}`];

type AvatarProps = {
  /** Contacts: their category, kept for life. Transactions: neutral, or danger when failed. */
  tone: AvatarTone;
  /** An icon, or the first letter of `name` when no icon is given. */
  icon?: LucideIcon;
  name?: string;
  size?: "regular" | "large";
  /** A mark on the lower right corner: the other asset of a swap. */
  corner?: React.ReactNode;
  testId?: string;
};

/** A round mark for a contact or a transaction. */
const Avatar = ({ tone, icon, name, size = "regular", corner, testId }: AvatarProps) => (
  <span
    aria-hidden="true"
    data-testid={testId}
    className={[styles.avatar, toneClass(tone), size === "large" ? styles.avatarLarge : ""].filter(Boolean).join(" ")}
  >
    {icon ? (
      <Icon icon={icon} size={size === "large" ? "token-lg" : "md"} />
    ) : (
      (name ?? "").trim().charAt(0).toUpperCase()
    )}
    {corner && <span className={styles.avatarCorner}>{corner}</span>}
  </span>
);

export default Avatar;
