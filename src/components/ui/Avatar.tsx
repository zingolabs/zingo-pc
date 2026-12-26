import React from "react";
import type { LucideIcon } from "lucide-react";
import Icon from "./Icon";
import styles from "./Surface.module.css";

export type AvatarTone = "neutral" | "warning" | "danger" | "wallet" | 1 | 2 | 3 | 4 | 5;

const toneClass = (tone: AvatarTone): string =>
  tone === "neutral"
    ? styles.avatarNeutral
    : tone === "wallet"
      ? styles.avatarWallet
      : tone === "warning"
        ? styles.toneWarning
        : tone === "danger"
          ? styles.toneDanger
          : styles[`category${tone}`];

/** An icon keeps room inside its circle at every size. */
const iconSize = {
  small: "avatar-small",
  mini: "avatar-mini",
  compact: "md",
  regular: "md",
  medium: "md",
  large: "token-lg",
} as const;

const sizeClass = {
  small: styles.avatarSmall,
  mini: styles.avatarMini,
  compact: styles.avatarCompact,
  regular: "",
  medium: styles.avatarMedium,
  large: styles.avatarLarge,
};

type AvatarProps = {
  /** Contacts: their category, kept for life. Transactions: neutral, or danger when failed. Fees: warning. */
  tone: AvatarTone;
  /** An icon, else `text` as written, else the first letter of `name`. */
  icon?: LucideIcon;
  text?: string;
  name?: string;
  /** Small sits inside a detail row, beside the value it names; mini is a contact to pick beside a field; compact a picked one. */
  size?: keyof typeof sizeClass;
  /** A mark on the lower right corner: the other asset of a swap. */
  corner?: React.ReactNode;
  testId?: string;
};

/** A round mark for a contact or a transaction. */
const Avatar = ({ tone, icon, text, name, size = "regular", corner, testId }: AvatarProps) => (
  <span
    aria-hidden="true"
    data-testid={testId}
    className={[styles.avatar, toneClass(tone), sizeClass[size]].filter(Boolean).join(" ")}
  >
    {icon ? <Icon icon={icon} size={iconSize[size]} /> : (text ?? (name ?? "").trim().charAt(0).toUpperCase())}
    {corner && <span className={styles.avatarCorner}>{corner}</span>}
  </span>
);

export default Avatar;
