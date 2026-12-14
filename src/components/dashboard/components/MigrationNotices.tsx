import React, { useContext, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ContextApp } from "../../../context/ContextAppState";
import { useI18n } from "../../../i18n/i18n";
import routes from "../../../constants/routes.json";
import Utils from "../../../utils/utils";
import RPC from "../../../rpc/rpc";
import Button from "../../ui/Button";
import { ProgressRing } from "../../ui/Progress";
import styles from "../Dashboard.module.css";
import { useDiscreet } from "../../common/useDiscreet";

export type DrainProgress = { built: number; sent: number; total: number; phase: string } | null;

type MigrationNoticesProps = {
  /** The immediate migration's side channel, polled by the Dashboard. */
  drain: DrainProgress;
};

/**
 * The Orchard → Ironwood migration while it runs or once it is done: the
 * immediate one (proving and broadcasting now), the scheduled one (batches
 * over several days), and its completion until dismissed.
 */
const MigrationNotices = ({ drain }: MigrationNoticesProps) => {
  const { t } = useI18n();
  const { hide } = useDiscreet();
  const navigate = useNavigate();
  const { info } = useContext(ContextApp);
  // Hidden the moment Dismiss is clicked; cancelIronwoodMigration clears the
  // persisted state so the next info refresh keeps it hidden too.
  const [dismissed, setDismissed] = useState<boolean>(false);

  const details = (resume: boolean) => (
    <Button
      variant="text"
      size="small"
      onClick={() => navigate(routes.MIGRATION, { replace: true, state: resume ? { resume: true } : {} })}
    >
      {t("server.details")}
    </Button>
  );

  const dot = <span className={styles.dot} style={{ background: "var(--fg-orchard)" }} />;

  return (
    <>
      {drain !== null && (
        <div className={styles.notice} role="status">
          <span className={styles.noticeBody}>
            {dot}
            <span className={styles.noticeText}>
              <strong>{t("dashboard.migration-progress")}</strong>
              <span className={styles.noticeSub}>
                {drain.total > 0
                  ? drain.phase === "building"
                    ? t("dashboard.migration-proving", { done: drain.built, total: drain.total })
                    : t("dashboard.migration-broadcasting", { done: drain.sent, total: drain.total })
                  : t("dashboard.migration-working")}{" "}
                {t("dashboard.keep-open")}
              </span>
            </span>
          </span>
          <span className={styles.noticeActions}>{details(false)}</span>
        </div>
      )}

      {info.migrationInProgress && info.migrationComplete && !dismissed && (
        <div className={styles.notice} role="status">
          <span className={styles.noticeBody}>
            {dot}
            <span className={styles.noticeText}>
              <strong>{t("dashboard.migration-complete")}</strong>
              <span className={styles.noticeSub}>{t("dashboard.migration-complete-text")}</span>
            </span>
          </span>
          <span className={styles.noticeActions}>
            {details(true)}
            <Button
              variant="quiet"
              size="small"
              onClick={async () => {
                setDismissed(true);
                await RPC.cancelIronwoodMigration();
              }}
            >
              {t("dashboard.dismiss")}
            </Button>
          </span>
        </div>
      )}

      {info.migrationInProgress && !info.migrationComplete && (
        <div className={styles.notice} role="status">
          <span className={styles.noticeBody}>
            <ProgressRing
              size={32}
              label={t("dashboard.migration-progress")}
              value={info.migrationBatchesTotal ? info.migrationBatchesConfirmed / info.migrationBatchesTotal : 0}
            />
            <span className={styles.noticeText}>
              <strong>
                {t("dashboard.migration-progress")} ·{" "}
                {t("dashboard.batches-sent", {
                  done: info.migrationBatchesConfirmed,
                  total: info.migrationBatchesTotal,
                })}
              </strong>
              <span className={styles.noticeSub}>
                {info.migrationNextBlocks > 0
                  ? t("dashboard.next-batch", { n: info.migrationNextBlocks })
                  : t("dashboard.sending-auto")}{" "}
                ·{" "}
                {t("dashboard.amount-pending", {
                  amount: hide(`${Utils.maxPrecisionTrimmed(info.migrationPendingZec)} ${info.currencyName}`),
                })}
              </span>
            </span>
          </span>
          <span className={styles.noticeActions}>{details(true)}</span>
        </div>
      )}
    </>
  );
};

export default MigrationNotices;
