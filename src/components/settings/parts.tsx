import React from "react";
import { CheckIcon, ChevronRightIcon } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import Icon from "../ui/Icon";
import { NymLogo } from "../ui/MixnetIcon";
import styles from "./Settings.module.css";

type SectionHeadProps = {
  title: React.ReactNode;
  subtitle: React.ReactNode;
  aside?: React.ReactNode;
};

/** A tab's title, what it holds, and an action or tag at the end. */
export const SectionHead = ({ title, subtitle, aside }: SectionHeadProps) => (
  <div className={styles.sectionHead}>
    <div className={styles.sectionText}>
      <h2 className={styles.sectionTitle}>{title}</h2>
      <div className={styles.sectionSub}>{subtitle}</div>
    </div>
    {aside}
  </div>
);

type RowIconProps = {
  icon: LucideIcon | "nym";
  danger?: boolean;
};

/** The tile that starts every row. Nym's is its own logo. */
export const RowIcon = ({ icon, danger = false }: RowIconProps) => (
  <span
    className={[styles.prefIcon, icon === "nym" ? styles.iconNym : "", danger ? styles.iconDanger : ""]
      .filter(Boolean)
      .join(" ")}
    aria-hidden="true"
  >
    {icon === "nym" ? <NymLogo size={18} /> : <Icon icon={icon} size="sm" />}
  </span>
);

type SettingRowProps = RowIconProps & {
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  /** The control or buttons at the end of the line. */
  children?: React.ReactNode;
};

/** One setting: its name, what it does, and its control. */
export const SettingRow = ({ icon, danger, title, subtitle, children }: SettingRowProps) => (
  <div className={styles.row}>
    <RowIcon icon={icon} danger={danger} />
    <div className={styles.rowMain}>
      <div className={styles.rowTitle}>{title}</div>
      {subtitle !== undefined && <div className={styles.rowSub}>{subtitle}</div>}
    </div>
    {children !== undefined && <div className={styles.rowActions}>{children}</div>}
  </div>
);

type PrefRowProps = {
  icon: LucideIcon;
  title: string;
  /** Beside the title: a New tag. */
  badge?: React.ReactNode;
  subtitle: string;
  value: string;
  onClick: () => void;
};

/** A preference that opens its picker: language, currency, wallpaper. */
export const PrefRow = ({ icon, title, badge, subtitle, value, onClick }: PrefRowProps) => (
  <button type="button" className={styles.prefRow} onClick={onClick}>
    <span className={styles.prefLeft}>
      <RowIcon icon={icon} />
      <span>
        <span className={styles.rowTitle}>
          {title}
          {badge}
        </span>
        <span className={styles.rowSub}>{subtitle}</span>
      </span>
    </span>
    <span className={styles.prefValue}>
      <span>{value}</span>
      <Icon icon={ChevronRightIcon} size="sm" />
    </span>
  </button>
);

type PickerRowProps = {
  selected: boolean;
  onClick: () => void;
  children: React.ReactNode;
};

/** One choice in a picker, ticked when it is the current one. */
export const PickerRow = ({ selected, onClick, children }: PickerRowProps) => (
  <button
    type="button"
    aria-pressed={selected}
    className={[styles.pickerRow, selected ? styles.pickerActive : ""].filter(Boolean).join(" ")}
    onClick={onClick}
  >
    <span className={styles.pickerMain}>{children}</span>
    {selected && <Icon icon={CheckIcon} size="md" />}
  </button>
);
