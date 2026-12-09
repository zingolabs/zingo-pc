import React, { useContext } from "react";
import { useNavigate } from "react-router-dom";
import { KeyRoundIcon } from "lucide-react";
import { ContextApp } from "../../../context/ContextAppState";
import { useI18n } from "../../../i18n/i18n";
import routes from "../../../constants/routes.json";
import Button from "../../ui/Button";
import { IconTile } from "../../seedBackup/SeedParts";
import styles from "../Dashboard.module.css";

/**
 * A wallet created in this app whose seed was never written down and checked.
 * Wallets restored from a seed, and those from before the check existed, are
 * not asked.
 */
const SeedBackupNotice = () => {
  const { t } = useI18n();
  const navigate = useNavigate();
  const { currentWallet, readOnly } = useContext(ContextApp);

  if (readOnly || currentWallet?.backedUp !== false) return null;

  return (
    <div className={`${styles.notice} ${styles.noticePlain}`} role="status">
      <span className={styles.noticeBody}>
        <IconTile icon={KeyRoundIcon} accent />
        <span className={styles.noticeText}>
          <strong>{t("seedbackup.notice-title")}</strong>
          <span className={styles.noticeSub}>{t("seedbackup.notice-text")}</span>
        </span>
      </span>
      <span className={styles.noticeActions}>
        <Button variant="primary" size="small" onClick={() => navigate(routes.SEEDBACKUP)}>
          {t("seedbackup.notice-button")}
        </Button>
      </span>
    </div>
  );
};

export default SeedBackupNotice;
