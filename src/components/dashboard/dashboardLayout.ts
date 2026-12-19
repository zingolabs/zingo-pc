import { useCallback, useEffect, useRef, useState } from "react";
import { ipcRenderer } from "../../electronBridge";

/** What fills the column beside Last Transactions. */
export type RightSlot = "server" | "receive" | "send" | "request" | "insight" | "none";

export const RIGHT_SLOTS: readonly RightSlot[] = ["server", "receive", "send", "request", "insight", "none"];

/** The Dashboard as the user arranged it with Customize. */
export type DashboardLayout = {
  poolsOpen: boolean;
  syncBar: boolean;
  transfers: boolean;
  rightSlot: RightSlot;
};

export const DEFAULT_LAYOUT: DashboardLayout = {
  poolsOpen: false,
  syncBar: true,
  transfers: true,
  rightSlot: "server",
};

/** The saved layout, each field checked on its own so one bad value keeps the rest. */
export const parseLayout = (saved: unknown): DashboardLayout => {
  const s = (saved ?? {}) as Partial<Record<keyof DashboardLayout, unknown>>;
  const bool = (v: unknown, d: boolean) => (typeof v === "boolean" ? v : d);
  return {
    poolsOpen: bool(s.poolsOpen, DEFAULT_LAYOUT.poolsOpen),
    syncBar: bool(s.syncBar, DEFAULT_LAYOUT.syncBar),
    transfers: bool(s.transfers, DEFAULT_LAYOUT.transfers),
    rightSlot: RIGHT_SLOTS.includes(s.rightSlot as RightSlot) ? (s.rightSlot as RightSlot) : DEFAULT_LAYOUT.rightSlot,
  };
};

export const isDefaultLayout = (layout: DashboardLayout): boolean =>
  (Object.keys(DEFAULT_LAYOUT) as (keyof DashboardLayout)[]).every((k) => layout[k] === DEFAULT_LAYOUT[k]);

const SETTING = "dashboard";

/** The layout, read from the settings once and saved on every change. */
export const useDashboardLayout = () => {
  const [layout, setLayoutState] = useState<DashboardLayout>(DEFAULT_LAYOUT);
  // A change made before the saved layout arrives is newer than it.
  const changed = useRef<boolean>(false);

  useEffect(() => {
    let live = true;
    (async () => {
      const all = await ipcRenderer.invoke("loadSettings");
      if (live && !changed.current) setLayoutState(parseLayout(all?.[SETTING]));
    })();
    return () => {
      live = false;
    };
  }, []);

  const setLayout = useCallback((next: DashboardLayout) => {
    changed.current = true;
    setLayoutState(next);
    ipcRenderer.invoke("saveSettings", { key: SETTING, value: next });
  }, []);

  return { layout, setLayout };
};
