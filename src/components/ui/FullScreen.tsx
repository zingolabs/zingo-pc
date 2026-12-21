import React from "react";
import { WallpaperBackdrop } from "./Wallpaper";
import styles from "./Overlay.module.css";

type FullScreenProps = {
  children: React.ReactNode;
  /** splash: no card, straight on the wallpaper; wide: a fatal error with its details, left aligned; wizard: Add wallet's steps, left aligned; lock: the unlock card, narrower. */
  size?: "regular" | "splash" | "wide" | "wizard" | "lock";
  /** A button in the window's top right corner, outside the card. */
  corner?: React.ReactNode;
  role?: "alert";
};

const SIZE_CLASS = {
  regular: styles.fullScreenCard,
  splash: styles.fullScreenSplash,
  wide: `${styles.fullScreenCard} ${styles.fullScreenWide}`,
  wizard: `${styles.fullScreenCard} ${styles.fullScreenWizard}`,
  lock: `${styles.fullScreenCard} ${styles.fullScreenLock}`,
} as const;

/** The whole window, sidebar included, on the chosen wallpaper: the start and lock screens. */
const FullScreen = ({ children, size = "regular", corner, role }: FullScreenProps) => (
  <div className={styles.fullScreen}>
    <WallpaperBackdrop />
    <div className={SIZE_CLASS[size]} role={role}>
      {children}
    </div>
    {corner && <div className={styles.fullScreenCorner}>{corner}</div>}
  </div>
);

export default FullScreen;
