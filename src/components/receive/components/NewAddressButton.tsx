import React, { useContext, useEffect, useRef, useState } from "react";

import styles from "../Receive.module.css";
import RPC from "../../../rpc/rpc";
import { ContextApp } from "../../../context/ContextAppState";
import { useI18n } from "../../../i18n/i18n";
import Button from "../../ui/Button";

/** How long the button stays busy: the new address reaches the list with the next sync. */
const CREATING_MS = 5000;

type NewAddressButtonProps = {
  kind: "unified" | "transparent";
  /** Called once zingolib made it, so the screen can show the list it lands in. */
  onCreated: () => void;
};

/**
 * Makes a new address of the kind on screen, at once. A unified one carries
 * the Ironwood receiver ("o"), the only kind a new one can have.
 */
const NewAddressButton: React.FC<NewAddressButtonProps> = ({ kind, onCreated }) => {
  const { t } = useI18n();
  const { openErrorModal } = useContext(ContextApp);
  const [creating, setCreating] = useState<boolean>(false);
  const creatingTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => () => clearTimeout(creatingTimerRef.current), []);

  const create = async () => {
    setCreating(true);
    try {
      // Throws on failure; the address list refreshes via sync.
      if (kind === "unified") {
        await RPC.createNewAddressUnified("o");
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
    <div>
      <Button variant="secondary" size="small" className={styles.newAddressButton} busy={creating} onClick={create}>
        {creating ? t("receive.creating") : t("receive.new-address")}
      </Button>
    </div>
  );
};

export default NewAddressButton;
