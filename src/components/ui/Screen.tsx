import React from "react";
import styles from "./Surface.module.css";

type ScreenProps = {
  title: React.ReactNode;
  /** Beside the title, on its right: a way back. */
  aside?: React.ReactNode;
  children: React.ReactNode;
};

/** The canvas of a redesigned screen: its padding, the content width cap, the title and a column of cards. */
const Screen = ({ title, aside, children }: ScreenProps) => (
  <div className={styles.screen}>
    {aside ? (
      <div className={styles.screenHead}>
        <h1 className={styles.screenTitle}>{title}</h1>
        {aside}
      </div>
    ) : (
      <h1 className={styles.screenTitle}>{title}</h1>
    )}
    {children}
  </div>
);

export default Screen;
