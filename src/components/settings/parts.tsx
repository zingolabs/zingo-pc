import React from "react";
import { CheckIcon, ChevronRightIcon } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import Icon from "../ui/Icon";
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

type SettingRowProps = {
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  /** The control or buttons at the end of the line. */
  children?: React.ReactNode;
};

/** One setting: its name, what it does, and its control. */
export const SettingRow = ({ title, subtitle, children }: SettingRowProps) => (
  <div className={styles.row}>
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
      <span className={styles.prefIcon}>
        <Icon icon={icon} size="sm" />
      </span>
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
