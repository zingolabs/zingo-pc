import React from "react";
import { WallpaperBackdrop } from "./Wallpaper";
import styles from "./Overlay.module.css";

type FullScreenProps = {
  children: React.ReactNode;
  /** wide: a fatal error with its details, left aligned; wizard: Add wallet's steps, left aligned; lock: the unlock card, narrower. */
  size?: "regular" | "wide" | "wizard" | "lock";
  role?: "alert";
};

/** One card over the whole window, sidebar included, on the chosen wallpaper: the start and lock screens. */
const FullScreen = ({ children, size = "regular", role }: FullScreenProps) => (
  <div className={styles.fullScreen}>
    <WallpaperBackdrop />
    <div
      className={`${styles.fullScreenCard} ${size === "wide" ? styles.fullScreenWide : size === "wizard" ? styles.fullScreenWizard : size === "lock" ? styles.fullScreenLock : ""}`}
      role={role}
    >
      {children}
    </div>
  </div>
);

export default FullScreen;
