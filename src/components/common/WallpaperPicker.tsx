import React, { useEffect } from "react";
import { useI18n } from "../../i18n/i18n";
import { useWallpaper } from "../../wallpaper/WallpaperProvider";
import { WALLPAPERS } from "../../wallpaper/scenes";
import Button from "../ui/Button";
import { Checkbox } from "../ui/Choice";
import { Modal } from "../ui/Modal";
import { WallpaperThumb } from "../ui/Wallpaper";
import styles from "./WallpaperPicker.module.css";

/** The chosen wallpaper by its name, and whether it stays still. */
export const useWallpaperLabel = (): string => {
  const { t } = useI18n();
  const { wallpaper, animate } = useWallpaper();
  const name: string = t(`settings.wallpaper-options.${wallpaper}`);
  return wallpaper === "none" || animate ? name : t("settings.wallpaper-still", { name });
};

/** The four wallpapers of the start and lock screens as tiles, and whether they move. Each pick applies at once. */
const WallpaperPicker = ({ isOpen, onClose }: { isOpen: boolean; onClose: () => void }) => {
  const { t } = useI18n();
  const { wallpaper, animate, setWallpaper, setAnimate, isNew, markSeen } = useWallpaper();
  useEffect(() => {
    if (isOpen && isNew) markSeen();
  }, [isOpen, isNew, markSeen]);
  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={t("settings.wallpaper-title")}
      footer={
        <Button variant="primary" className={styles.done} onClick={onClose}>
          {t("settings.wallpaper-done")}
        </Button>
      }
    >
      <p className={styles.sub}>{t("settings.wallpaper-desc")}</p>
      <div className={styles.grid} role="radiogroup" aria-label={t("settings.wallpaper-title")}>
        {WALLPAPERS.map((id) => (
          <button
            key={id}
            type="button"
            role="radio"
            aria-checked={id === wallpaper}
            className={`${styles.tile} ${id === wallpaper ? styles.selected : ""}`}
            onClick={() => setWallpaper(id)}
          >
            <WallpaperThumb id={id} animate={animate} />
            <span className={styles.label}>{t(`settings.wallpaper-options.${id}`)}</span>
          </button>
        ))}
      </div>
      <Checkbox
        label={t("settings.wallpaper-animate")}
        checked={animate}
        onChange={(e) => setAnimate(e.target.checked)}
      />
    </Modal>
  );
};

export default WallpaperPicker;
