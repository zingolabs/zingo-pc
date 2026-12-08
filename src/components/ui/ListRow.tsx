import React from "react";
import styles from "./Surface.module.css";

type ListRowProps = {
  leading?: React.ReactNode;
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  /** The right column: an amount over its fiat value, a status, a chevron. */
  trailing?: React.ReactNode;
  /** A row with `onClick` is a button and highlights on hover. */
  onClick?: () => void;
  "aria-label"?: string;
};

/** One line of a list: history, contacts, wallets, servers. */
const ListRow = ({ leading, title, subtitle, trailing, onClick, "aria-label": ariaLabel }: ListRowProps) => {
  const content = (
    <>
      {leading}
      <span className={styles.rowText}>
        <span className={styles.rowTitle}>{title}</span>
        {subtitle && <span className={styles.rowSubtitle}>{subtitle}</span>}
      </span>
      {trailing && <span className={styles.rowTrailing}>{trailing}</span>}
    </>
  );
  return onClick ? (
    <button type="button" className={styles.row} onClick={onClick} aria-label={ariaLabel}>
      {content}
    </button>
  ) : (
    <div className={styles.row}>{content}</div>
  );
};

export default ListRow;
