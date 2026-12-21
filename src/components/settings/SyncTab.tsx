import React, { useContext, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ClockIcon, RefreshCwIcon, WalletIcon } from "lucide-react";
import { ContextApp } from "../../context/ContextAppState";
import { SyncAllContext } from "../../syncAll";
import { useI18n } from "../../i18n/i18n";
import routes from "../../constants/routes.json";
import Button from "../ui/Button";
import InfoTip from "../ui/InfoTip";
import { Switch } from "../ui/Choice";
import { runMenuAction } from "../sideBar/menuBridge";
import { SectionHead, SettingRow } from "./parts";
import styles from "./Settings.module.css";

/** "4:07", from milliseconds. */
const minutesAndSeconds = (ms: number): string => {
  const total = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
};

/** When the app will next sync the other wallets by itself, counting down. */
const NextRun = () => {
  const { t } = useI18n();
  const { autoEnabled, nextAutoRunAt, phase } = useContext(SyncAllContext);
  const [now, setNow] = useState<number>(() => Date.now());

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  if (!autoEnabled) return <>{t("settings.auto-sync-off")}</>;
  if (phase === "running") return <>{t("settings.syncing-now")}</>;
  if (nextAutoRunAt === null) return <>{t("settings.waiting-wallet")}</>;
  return (
    <span data-testid="sync-all-next-run">
      {t("settings.next-sync")} <span className={styles.strong}>{minutesAndSeconds(nextAutoRunAt - now)}</span>
    </span>
  );
};

const SyncTab = () => {
  const { t } = useI18n();
  const navigate = useNavigate();
  const { wallets } = useContext(ContextApp);
  const { autoEnabled, setAutoEnabled, phase } = useContext(SyncAllContext);

  return (
    <>
      <SectionHead title={t("settings.tabs.sync")} subtitle={t("settings.sync-sub")} />
      <SettingRow
        icon={ClockIcon}
        title={
          <>
            <span>{t("settings.auto-sync")}</span>
            <InfoTip label={t("settings.auto-sync")}>{t("settings.auto-sync-tip")}</InfoTip>
          </>
        }
        subtitle={<NextRun />}
      >
        <Switch checked={autoEnabled} onChange={setAutoEnabled} label={t("settings.auto-sync")} />
      </SettingRow>
      <SettingRow
        icon={WalletIcon}
        title={t("settings.wallets-tracked", { count: wallets.length })}
        subtitle={t("settings.wallets-tracked-desc")}
      >
        {phase !== "idle" && (
          <Button variant="quiet" size="small" onClick={() => navigate(routes.SYNCALL)}>
            {t("settings.status")}
          </Button>
        )}
        <Button
          variant="primary"
          size="small"
          icon={RefreshCwIcon}
          disabled={phase === "running"}
          onClick={() => runMenuAction("syncallwallets")}
        >
          {t("settings.sync-all-now")}
        </Button>
      </SettingRow>
    </>
  );
};

export default SyncTab;
