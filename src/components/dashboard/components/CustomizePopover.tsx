import React, { useEffect, useRef, useState } from "react";
import { SlidersHorizontalIcon } from "lucide-react";
import { useI18n } from "../../../i18n/i18n";
import { Switch } from "../../ui/Choice";
import Icon from "../../ui/Icon";
import Button from "../../ui/Button";
import { DashboardLayout, DEFAULT_LAYOUT, isDefaultLayout, RIGHT_SLOTS, RightSlot } from "../dashboardLayout";
import styles from "../Dashboard.module.css";
import { effectiveSlot } from "./QuickPanels";

type CustomizePopoverProps = {
  layout: DashboardLayout;
  onChange: (layout: DashboardLayout) => void;
  /** Panels this wallet cannot use, as effectiveSlot decides, are not offered. */
  readOnly: boolean;
  chain: string | undefined;
};

/** Which modules the Dashboard shows and what sits in its right column; saved as it changes. */
const CustomizePopover = ({ layout, onChange, readOnly, chain }: CustomizePopoverProps) => {
  const { t } = useI18n();
  const [open, setOpen] = useState<boolean>(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  // A click anywhere else, or Escape, closes it.
  useEffect(() => {
    if (!open) return;
    const onPointer = (e: MouseEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const set = (patch: Partial<DashboardLayout>) => onChange({ ...layout, ...patch });
  const toggles: { key: "poolsOpen" | "syncBar" | "transfers"; label: string }[] = [
    { key: "poolsOpen", label: t("dashboard.customize-pools") },
    { key: "syncBar", label: t("dashboard.customize-sync") },
    { key: "transfers", label: t("dashboard.customize-transfers") },
  ];
  const offDisabled = (slot: RightSlot) => effectiveSlot(slot, readOnly, chain) !== slot;
  const shown = effectiveSlot(layout.rightSlot, readOnly, chain);
  const customized = !isDefaultLayout(layout);

  return (
    <div ref={wrapRef} className={styles.customize}>
      <button
        type="button"
        className={[styles.customizeButton, open ? styles.customizeOpen : "", customized ? styles.customized : ""]
          .filter(Boolean)
          .join(" ")}
        aria-label={t("dashboard.customize")}
        title={t("dashboard.customize")}
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => setOpen((o) => !o)}
      >
        <Icon icon={SlidersHorizontalIcon} size="sm" />
      </button>

      {open && (
        <div className={styles.popover} role="dialog" aria-label={t("dashboard.customize")}>
          <div>
            <div className={styles.popoverTitle}>{t("dashboard.customize-modules")}</div>
            {toggles.map((x) => (
              <div key={x.key} className={styles.popoverToggle}>
                <span>{x.label}</span>
                <Switch checked={layout[x.key]} onChange={(v) => set({ [x.key]: v })} label={x.label} />
              </div>
            ))}
          </div>

          <div>
            <div className={styles.popoverTitle}>{t("dashboard.customize-slot")}</div>
            <div className={styles.slotList} role="group" aria-label={t("dashboard.customize-slot")}>
              {RIGHT_SLOTS.map((slot) => (
                <button
                  key={slot}
                  type="button"
                  aria-pressed={shown === slot}
                  disabled={offDisabled(slot)}
                  className={`${styles.slotOption} ${shown === slot ? styles.slotActive : ""}`}
                  onClick={() => set({ rightSlot: slot })}
                >
                  <span>{t(`dashboard.slot-${slot}`)}</span>
                  <span className={styles.slotSub}>{t(`dashboard.slot-${slot}-sub`)}</span>
                </button>
              ))}
            </div>
          </div>

          <div className={styles.popoverFoot}>
            <span>{t("dashboard.saved-automatically")}</span>
            <Button
              variant="text"
              size="small"
              disabled={!customized}
              onClick={() => {
                onChange(DEFAULT_LAYOUT);
                setOpen(false);
              }}
            >
              {t("dashboard.reset")}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
};

export default CustomizePopover;
