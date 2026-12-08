import React, { useContext, useEffect, useRef, useState } from "react";

import styles from "../Receive.module.css";
import RPC from "../../../rpc/rpc";
import { ContextApp } from "../../../context/ContextAppState";
import { IRONWOOD_RECEIVER_LABEL } from "../../../constants/ironwood";
import { useI18n } from "../../../i18n/i18n";
import Button from "../../ui/Button";

/** The receivers a new unified address can carry, as zingolib names them. */
type UnifiedType = "o" | "oz" | "z";

const UNIFIED_TYPES: readonly { value: UnifiedType; label: string }[] = [
  { value: "o", label: IRONWOOD_RECEIVER_LABEL },
  { value: "oz", label: `${IRONWOOD_RECEIVER_LABEL} + Sapling` },
  { value: "z", label: "Sapling" },
];

/** How long the button stays busy: the new address reaches the list with the next sync. */
const CREATING_MS = 5000;

type NewAddressButtonProps = {
  kind: "unified" | "transparent";
  /** Called once zingolib made it, so the screen can show the list it lands in. */
  onCreated: () => void;
};

/**
 * Makes a new address of the kind on screen. A transparent one is made at
 * once; a unified one asks first which receivers it carries.
 */
const NewAddressButton: React.FC<NewAddressButtonProps> = ({ kind, onCreated }) => {
  const { t } = useI18n();
  const { openErrorModal } = useContext(ContextApp);
  const [creating, setCreating] = useState<boolean>(false);
  const [menuOpen, setMenuOpen] = useState<boolean>(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const creatingTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => () => clearTimeout(creatingTimerRef.current), []);

  // A click anywhere else, or Escape, closes the menu.
  useEffect(() => {
    if (!menuOpen) return;
    const onPointer = (e: MouseEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setMenuOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenuOpen(false);
    };
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [menuOpen]);

  const create = async (type?: UnifiedType) => {
    setMenuOpen(false);
    setCreating(true);
    try {
      // Throws on failure; the address list refreshes via sync.
      if (type) {
        await RPC.createNewAddressUnified(type);
      } else {
        await RPC.createNewAddressTransparent();
      }
      onCreated();
    } catch (error) {
      openErrorModal(t("receive.new-address-error"), `${error}`);
    }
    creatingTimerRef.current = setTimeout(() => setCreating(false), CREATING_MS);
  };

  return (
    <div ref={wrapRef} className={styles.newAddress}>
      <Button
        variant="secondary"
        size="small"
        className={styles.newAddressButton}
        busy={creating}
        aria-haspopup={kind === "unified" ? "menu" : undefined}
        aria-expanded={kind === "unified" ? menuOpen : undefined}
        onClick={() => (kind === "unified" ? setMenuOpen((open) => !open) : create())}
      >
        {creating ? t("receive.creating") : t("receive.new-address")}
      </Button>
      {menuOpen && (
        <div className={styles.menu} role="menu" aria-label={t("receive.new-address-type")}>
          {UNIFIED_TYPES.map((o) => (
            <button
              key={o.value}
              type="button"
              role="menuitem"
              className={styles.menuItem}
              onClick={() => create(o.value)}
            >
              {o.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
};

export default NewAddressButton;
