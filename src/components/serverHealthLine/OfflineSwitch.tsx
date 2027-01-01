import React from "react";
import { useI18n } from "../../i18n/i18n";
import { Switch } from "../ui/Choice";
import styles from "../addNewWallet/AddNewWallet.module.css";

type OfflineSwitchProps = {
  checked: boolean;
  disabled?: boolean;
  onChange: (offline: boolean) => void;
};

/** The wallet's Offline switch: on, it connects to no server. */
const OfflineSwitch = ({ checked, disabled, onChange }: OfflineSwitchProps) => {
  const { t } = useI18n();
  return (
    <div className={styles.offline}>
      <span className={styles.offlineText}>
        <span className={styles.offlineTitle}>{t("server.offline")}</span>
        <span className={styles.help}>{t("server.offline-sub")}</span>
      </span>
      <Switch checked={checked} disabled={disabled} onChange={onChange} label={t("server.offline")} />
    </div>
  );
};

export default OfflineSwitch;
