import React from "react";
import { useWallpaper } from "../../wallpaper/WallpaperProvider";
import { wallpaperUrl, type WallpaperId } from "../../wallpaper/scenes";
import styles from "./Wallpaper.module.css";

/** The chosen wallpaper over the whole window, softened so the card on it stays legible. */
export const WallpaperBackdrop = () => {
  const { wallpaper, animate } = useWallpaper();
  const url = wallpaperUrl(wallpaper, animate);
  if (!url) return null;
  return (
    <div className={styles.stage} aria-hidden="true" data-testid="wallpaper" data-wallpaper={wallpaper}>
      <img className={styles.scene} src={url} alt="" />
    </div>
  );
};

/** One wallpaper in small, for a picker; none is the plain canvas. */
export const WallpaperThumb = ({ id, animate }: { id: WallpaperId; animate: boolean }) => {
  const url = wallpaperUrl(id, animate);
  return <span className={styles.thumb}>{!!url && <img src={url} alt="" />}</span>;
};
