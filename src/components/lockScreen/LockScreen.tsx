import React, { useEffect, useState } from "react";
import { CheckIcon, FingerprintIcon, LockIcon, ScanFaceIcon, type LucideIcon } from "lucide-react";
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
  /** Locked by hand with a wallet open: the sync goes on behind it, and it says so. */
  syncing?: boolean;
};

type DeviceAuth = "win" | "mac" | "linux";

/** The system's own authentication, named as it calls itself: Windows Hello, Touch ID, or the system password. */
const deviceAuth = (): DeviceAuth => {
  const agent: string = typeof navigator !== "undefined" ? navigator.userAgent : "";
  return /Windows/i.test(agent) ? "win" : /Macintosh|Mac OS X/i.test(agent) ? "mac" : "linux";
};

const AUTH_ICON: Record<DeviceAuth, LucideIcon> = { win: ScanFaceIcon, mac: FingerprintIcon, linux: LockIcon };

/** How long the unlocked state shows before the app opens. */
const UNLOCKED_MS = 800;

/** Before anything opens, when app security asks for it: the device's own authentication. */
const LockScreen: React.FC<Props> = ({ onUnlock, syncing = false }) => {
  const { t } = useI18n();
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [unlocked, setUnlocked] = useState(false);
  const auth: DeviceAuth = deviceAuth();

  useEffect(() => {
    if (!unlocked) return;
    const timer = setTimeout(onUnlock, UNLOCKED_MS);
    return () => clearTimeout(timer);
  }, [unlocked, onUnlock]);

  const handleUnlock = async () => {
    setLoading(true);
    setFailed(false);
    try {
      const result: { success: boolean } = await ipcRenderer.invoke("auth:verify", "Unlock Zingo PC");
      if (result.success) {
        setUnlocked(true);
      } else {
        setFailed(true);
      }
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  };

  if (unlocked) {
    return (
      <FullScreen size="lock">
        <div className={styles.done}>
          <span className={styles.doneMark} aria-hidden="true">
            <Icon icon={CheckIcon} size="lg" />
          </span>
          <div>
            <h1 className={styles.doneTitle}>{t("lock.unlocked")}</h1>
            <p className={styles.text}>{t(`lock.verified-${auth}`)}</p>
          </div>
        </div>
      </FullScreen>
    );
  }

  return (
    <FullScreen size="lock">
      <div className={styles.mark} aria-hidden="true">
        {loading && <span className={styles.ring} data-testid="lock-ring" />}
        <span className={styles.markIcon}>
          <Icon icon={AUTH_ICON[auth]} size="lg" />
        </span>
      </div>
      <div className={styles.head}>
        <h1 className={styles.title}>{t("lock.title")}</h1>
        <p className={styles.text}>{t(`lock.sub-${auth}`)}</p>
      </div>
      {failed && (
        <AlertBanner tone="danger" className={styles.failed}>
          {t("lock.failed")}
        </AlertBanner>
      )}
      <Button variant="primary" className={styles.unlock} onClick={handleUnlock} disabled={loading}>
        {loading ? t("lock.authenticating") : t(`lock.unlock-${auth}`)}
      </Button>
      {syncing && <div className={styles.syncing}>{t("lock.syncing")}</div>}
      <div className={styles.version}>v{APP_VERSION}</div>
    </FullScreen>
  );
};

export default LockScreen;
