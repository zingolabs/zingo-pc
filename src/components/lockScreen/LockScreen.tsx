import React, { useState } from "react";
import { LockIcon } from "lucide-react";
import APP_VERSION from "../../version";
import { useI18n } from "../../i18n/i18n";
import AlertBanner from "../ui/AlertBanner";
import Button from "../ui/Button";
import FullScreen from "../ui/FullScreen";
import Icon from "../ui/Icon";
import styles from "./LockScreen.module.css";

const { ipcRenderer } = window.electronAPI;

type Props = {
  onUnlock: () => void;
};

/** Before anything opens, when app security asks for it: the device's own authentication. */
const LockScreen: React.FC<Props> = ({ onUnlock }) => {
  const { t } = useI18n();
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);

  const handleUnlock = async () => {
    setLoading(true);
    setFailed(false);
    try {
      const result: { success: boolean } = await ipcRenderer.invoke("auth:verify", "Unlock Zingo PC");
      if (result.success) {
        onUnlock();
      } else {
        setFailed(true);
      }
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  };

  return (
    <FullScreen>
      <span className={styles.tile} aria-hidden="true">
        <Icon icon={LockIcon} size="md" />
      </span>
      <div>
        <h1 className={styles.title}>Zingo PC</h1>
        <div className={styles.version}>v{APP_VERSION}</div>
      </div>
      <p className={styles.text}>{t("lock.text")}</p>
      {failed && (
        <AlertBanner tone="danger" className={styles.failed}>
          {t("lock.failed")}
        </AlertBanner>
      )}
      <Button variant="primary" onClick={handleUnlock} disabled={loading}>
        {loading ? t("lock.authenticating") : t("lock.unlock")}
      </Button>
    </FullScreen>
  );
};

export default LockScreen;
