import React from "react";
import styles from "./Surface.module.css";

type ScreenProps = {
  title: React.ReactNode;
  children: React.ReactNode;
};

/** The canvas of a redesigned screen: its padding, the content width cap, the title and a column of cards. */
const Screen = ({ title, children }: ScreenProps) => (
  <div className={styles.screen}>
    <h1 className={styles.screenTitle}>{title}</h1>
    {children}
  </div>
);

export default Screen;
