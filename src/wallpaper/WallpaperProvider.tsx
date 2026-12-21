import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { ipcRenderer } from "../electronBridge";
import { WALLPAPERS, type WallpaperId } from "./scenes";

type WallpaperState = {
  wallpaper: WallpaperId;
  animate: boolean;
  setWallpaper: (id: WallpaperId) => void;
  setAnimate: (on: boolean) => void;
  /** The picker was never opened on this install. */
  isNew: boolean;
  markSeen: () => void;
};

const DEFAULT_WALLPAPER: WallpaperId = "valley";

const WallpaperContext = createContext<WallpaperState>({
  wallpaper: DEFAULT_WALLPAPER,
  animate: true,
  setWallpaper: () => undefined,
  setAnimate: () => undefined,
  isNew: false,
  markSeen: () => undefined,
});

export const useWallpaper = (): WallpaperState => useContext(WallpaperContext);

const wallpaperOf = (value: unknown): WallpaperId =>
  WALLPAPERS.includes(value as WallpaperId) ? (value as WallpaperId) : DEFAULT_WALLPAPER;

/**
 * The wallpaper behind the start and lock screens, and whether it moves:
 * saved in the settings file, read before any wallet opens.
 */
export const WallpaperProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [wallpaper, setWallpaperState] = useState<WallpaperId>(DEFAULT_WALLPAPER);
  const [animate, setAnimateState] = useState<boolean>(true);
  // Off until the settings say otherwise, so the tag does not flash.
  const [isNew, setIsNew] = useState<boolean>(false);

  useEffect(() => {
    let alive = true;
    Promise.resolve()
      .then(() => ipcRenderer.invoke("loadSettings"))
      .then((settings: { wallpaper?: unknown; animatewallpaper?: unknown; wallpaperseen?: unknown } | undefined) => {
        if (!alive) return;
        setWallpaperState(wallpaperOf(settings?.wallpaper));
        setAnimateState(settings?.animatewallpaper !== false);
        setIsNew(settings?.wallpaperseen !== true);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

  const setWallpaper = useCallback((id: WallpaperId) => {
    setWallpaperState(id);
    Promise.resolve()
      .then(() => ipcRenderer.invoke("saveSettings", { key: "wallpaper", value: id }))
      .catch(() => undefined);
  }, []);

  const setAnimate = useCallback((on: boolean) => {
    setAnimateState(on);
    Promise.resolve()
      .then(() => ipcRenderer.invoke("saveSettings", { key: "animatewallpaper", value: on }))
      .catch(() => undefined);
  }, []);

  const markSeen = useCallback(() => {
    setIsNew(false);
    Promise.resolve()
      .then(() => ipcRenderer.invoke("saveSettings", { key: "wallpaperseen", value: true }))
      .catch(() => undefined);
  }, []);

  const value = useMemo(
    () => ({ wallpaper, animate, setWallpaper, setAnimate, isNew, markSeen }),
    [wallpaper, animate, setWallpaper, setAnimate, isNew, markSeen],
  );
  return <WallpaperContext.Provider value={value}>{children}</WallpaperContext.Provider>;
};
