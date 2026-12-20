import React from "react";
import styles from "./Surface.module.css";

/** Label and value rows in an inset box, as on the Dashboard's server card. */
export const DetailList = ({ children, className }: { children: React.ReactNode; className?: string }) => (
  <dl className={className ? `${styles.detailList} ${className}` : styles.detailList}>{children}</dl>
);

type DetailRowProps = {
  label: React.ReactNode;
  value: React.ReactNode;
  /** Addresses, versions, block heights. */
  mono?: boolean;
  /** Value under the label, for long values that wrap. */
  stack?: boolean;
};

export const DetailRow = ({ label, value, mono, stack }: DetailRowProps) => (
  <div className={`${styles.detailRow} ${stack ? styles.detailStack : ""}`}>
    <dt className={styles.detailLabel}>{label}</dt>
    <dd className={`${styles.detailValue} ${mono ? styles.detailMono : ""}`}>{value}</dd>
  </div>
);
