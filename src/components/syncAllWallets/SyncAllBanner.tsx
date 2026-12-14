import React, { useContext } from "react";
import { useNavigate } from "react-router-dom";
import styles from "./SyncAllBanner.module.css";
import routes from "../../constants/routes.json";
import { AUTO_SYNC_INTERVAL_MS, SyncAllContext, WalletProgress } from "../../syncAll";
import { useI18n } from "../../i18n/i18n";
import Button from "../ui/Button";

/**
 * Where a run of "sync all wallets" has got to, on every screen.
 *
 * The run goes on in the background, so the user is somewhere else while it
 * works. This says it is still going, wherever they are, and leads to the
 * dialog with every wallet's state.
 */
const SyncAllBanner: React.FC = () => {
  const { t } = useI18n();
  const navigate = useNavigate();
  const run = useContext(SyncAllContext);

  if (run.phase === "idle") return null;

  const total: number = run.wallets.length;
  const details = (
    <button type="button" className={styles.link} onClick={() => navigate(routes.SYNCALL)}>
      {t("syncall.details")}
    </button>
  );

  if (run.phase === "done") {
    const synced: number = run.wallets.filter((w) => run.progress[w.id]?.kind === "synced").length;
    return (
      <div className={styles.banner} data-testid="sync-all-banner">
        <div className={styles.side}>
          <span className={`${styles.dot} ${styles.dotDone}`} aria-hidden="true" />
          <strong className={styles.finished}>{t("syncall.banner-done")}</strong>
          <span className={styles.muted}>{t("syncall.done", { synced, total })}</span>
        </div>
        <div className={styles.side}>
          {details}
          <Button variant="quiet" size="small" onClick={run.dismiss}>
            {t("syncall.dismiss")}
          </Button>
        </div>
        <div className={styles.progress} style={{ width: "100%" }} />
      </div>
    );
  }

  const done: number = run.endedIds.length;
  const percent: number = total > 0 ? Math.round((done / total) * 100) : 0;
  const inHand = run.wallets.find((w) => run.progress[w.id]?.kind === "syncing");
  const state: WalletProgress | undefined = inHand ? run.progress[inHand.id] : undefined;

  return (
    <div className={styles.banner} data-testid="sync-all-banner">
      <div className={styles.side}>
        <span className={styles.dot} aria-hidden="true" />
        <strong>{t("syncall.banner-running")}</strong>
        <span className={styles.muted}>
          {run.autoEnabled
            ? t("syncall.banner-count-auto", { done, total, n: Math.round(AUTO_SYNC_INTERVAL_MS / 60000) })
            : t("syncall.banner-count", { done, total })}
        </span>
      </div>
      <div className={styles.side}>
        {inHand && state?.kind === "syncing" && (
          <span className={`${styles.inhand} ${styles.muted}`}>
            {t("syncall.banner-in-hand", { name: inHand.alias })}{" "}
            <strong className={styles.percent}>
              {state.percent === null ? t("syncall.opening") : `${state.percent.toFixed(2)}%`}
            </strong>
          </span>
        )}
        {details}
      </div>
      <div className={styles.progress} style={{ width: `${percent}%` }} />
    </div>
  );
};

export default SyncAllBanner;
