import React from "react";
import type { LucideIcon } from "lucide-react";
import Icon from "../ui/Icon";
import styles from "./SeedBackup.module.css";

/** A small square holding an icon: the info rows and the notices. */
export const IconTile = ({
  icon,
  accent,
  warning,
  large,
}: {
  icon: LucideIcon;
  accent?: boolean;
  warning?: boolean;
  large?: boolean;
}) => (
  <span
    className={`${styles.tile} ${accent ? styles.tileAccent : ""} ${warning ? styles.tileWarning : ""} ${large ? styles.tileLarge : ""}`}
  >
    <Icon icon={icon} size={large ? "md" : "sm"} />
  </span>
);

/** Rows of one fact each, an icon before every one. */
export const InfoRows = ({ rows }: { rows: { icon: LucideIcon; text: string }[] }) => (
  <ul className={styles.infoRows}>
    {rows.map((row) => (
      <li key={row.text} className={styles.infoRow}>
        <IconTile icon={row.icon} large />
        <span>{row.text}</span>
      </li>
    ))}
  </ul>
);

/** The recovery words in numbered chips; veiled, only the words blur and cannot be selected. */
export const SeedWordGrid = ({
  words,
  columns,
  veiled = false,
}: {
  words: string[];
  columns: 3 | 4;
  veiled?: boolean;
}) => (
  <ol
    className={`${styles.words} ${columns === 4 ? styles.words4 : styles.words3} ${veiled ? styles.veiled : ""}`}
    aria-hidden={veiled || undefined}
  >
    {words.map((word, i) => (
      <li key={i} className={styles.chip}>
        <span className={styles.chipNumber}>{i + 1}</span>
        <span className={styles.chipWord}>{word}</span>
      </li>
    ))}
  </ol>
);
