import React from "react";
import styles from "./Overlay.module.css";

type FullScreenProps = {
  children: React.ReactNode;
  /** wide: a fatal error with its details, left aligned. */
  size?: "regular" | "wide";
  role?: "alert";
};

/** One card over the whole window, sidebar included: the start and lock screens. */
const FullScreen = ({ children, size = "regular", role }: FullScreenProps) => (
  <div className={styles.fullScreen}>
    <div className={`${styles.fullScreenCard} ${size === "wide" ? styles.fullScreenWide : ""}`} role={role}>
      {children}
    </div>
  </div>
);

export default FullScreen;
