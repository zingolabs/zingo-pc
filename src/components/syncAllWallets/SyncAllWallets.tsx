import React, { useContext, useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import { ContextApp } from "../../context/ContextAppState";
import { WalletType } from "../appstate";
import Utils from "../../utils/utils";
import { AUTO_SYNC_INTERVAL_MS, SyncAllContext, WalletProgress, syncAllOrder } from "../../syncAll";
import { useI18n } from "../../i18n/i18n";
import Avatar from "../ui/Avatar";
import { Badge } from "../ui/Badge";
import Button from "../ui/Button";
import { Checkbox } from "../ui/Choice";
import { Modal } from "../ui/Modal";
import { ProgressBar } from "../ui/Progress";
import styles from "./SyncAllWallets.module.css";
import { isOffline } from "../../utils/isOffline";

type SyncAllWalletsProps = {
  /** Leaves the dialog. A run in progress goes on without it. */
  onClose: () => void;
};

const PENDING: WalletProgress = { kind: "pending" };

/** Minutes between the runs the app starts by itself. */
const every = Math.round(AUTO_SYNC_INTERVAL_MS / 60000);

/** The run's wallets as the dialog lists them: the one open in the app first. */
const openFirst = (wallets: readonly WalletType[], openId: number | undefined): WalletType[] => [
  ...wallets.filter((w) => w.id === openId),
  ...wallets.filter((w) => w.id !== openId),
];

/**
 * "Sync all wallets": the question before a run, the run wallet by wallet,
 * and the setting that starts one by itself.
 *
 * The run itself lives above the screens (`useSyncAllRun`): it goes on in the
 * background while the user uses the app, and this is only where they look at
 * it, by way of the banner. Closing the dialog changes nothing about the run.
 */
const SyncAllWallets: React.FC<SyncAllWalletsProps> = ({ onClose }) => {
  const { t } = useI18n();
  const location = useLocation();
  const { currentWallet, wallets: allWallets } = useContext(ContextApp);
  const run = useContext(SyncAllContext);
  // The menu asks before a run starts: it arrives with the question open.
  const [confirming, setConfirming] = useState<boolean>(
    !!(location.state as { confirm?: boolean } | null)?.confirm && run.phase === "idle",
  );
  const [cancelArmed, setCancelArmed] = useState<boolean>(false);
  const [now, setNow] = useState<number>(Date.now());

  // A run the app started by itself puts itself away when it ends with
  // nothing to report. Not from under a user who is reading it.
  const { setWatched } = run;
  useEffect(() => {
    setWatched(true);
    return () => setWatched(false);
  }, [setWatched]);

  // The minutes to the next automatic run move while the dialog is up.
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30 * 1000);
    return () => clearInterval(timer);
  }, []);
  // A run that just ended schedules the next one from this moment: measured
  // against a clock up to 30 s old, 15 minutes read as 16.
  useEffect(() => setNow(Date.now()), [run.nextAutoRunAt]);

  useEffect(() => {
    if (run.phase !== "running") setCancelArmed(false);
  }, [run.phase]);

  const idle = run.phase === "idle";
  const running = run.phase === "running";
  const done = run.phase === "done";
  const listed: WalletType[] = openFirst(idle ? syncAllOrder(allWallets ?? []) : run.wallets, currentWallet?.id);
  // A wallet the user took Offline has no server to sync from: shown, never run.
  const offlineWallets: WalletType[] = (allWallets ?? []).filter((w) => isOffline(w));
  const total = listed.length;
  const synced = run.wallets.filter((w) => run.progress[w.id]?.kind === "synced").length;
  const failed = run.wallets.filter((w) => run.progress[w.id]?.kind === "failed").length;
  const inHand = run.wallets.find((w) => run.progress[w.id]?.kind === "syncing");
  const inHandState = inHand ? run.progress[inHand.id] : undefined;
  const inHandPercent =
    inHandState?.kind === "syncing" && inHandState.percent !== null ? inHandState.percent.toFixed(2) : null;

  // A finished run is put away on the way out, by any way out.
  const leave = () => {
    if (done) run.dismiss();
    onClose();
  };

  const start = () => {
    setConfirming(false);
    run.start(syncAllOrder(allWallets ?? []));
  };

  if (confirming) {
    return (
      <Modal
        isOpen
        onClose={onClose}
        title={t("syncall.confirm-title")}
        footer={
          <>
            <Button variant="quiet" onClick={onClose}>
              {t("syncall.cancel")}
            </Button>
            <Button variant="primary" onClick={start}>
              {t("syncall.start")}
            </Button>
          </>
        }
      >
        <p className={styles.text}>{t("syncall.confirm-text", { n: total, name: currentWallet?.alias ?? "" })}</p>
        <ul className={styles.facts}>
          <li>{t("syncall.fact-order")}</li>
          <li>{t("syncall.fact-slower")}</li>
          <li>{t("syncall.fact-cancel")}</li>
        </ul>
      </Modal>
    );
  }

  const status = (wallet: WalletType): { text: string; tone: string; badge?: React.ReactNode } => {
    if (idle) {
      return wallet.id === currentWallet?.id
        ? { text: t("syncall.open"), tone: styles.accent }
        : { text: Utils.chainDisplayName(wallet.chain_name), tone: "" };
    }
    const state: WalletProgress = run.progress[wallet.id] ?? PENDING;
    switch (state.kind) {
      case "pending":
        return { text: t("syncall.waiting"), tone: "" };
      case "syncing":
        return state.percent === null
          ? { text: t("syncall.opening"), tone: styles.viewOnly }
          : {
              text: t("syncall.syncing", { percent: state.percent.toFixed(2) }),
              tone: styles.syncing,
              badge: (
                <>
                  <Badge tone="contact">{t("syncall.in-hand")}</Badge>
                  <Button variant="quiet" size="small" disabled={run.cancelling || run.skipping} onClick={run.skip}>
                    {run.skipping ? t("syncall.skipping") : t("syncall.skip")}
                  </Button>
                </>
              ),
            };
      case "synced":
        return { text: t("syncall.synced"), tone: styles.accent };
      case "failed":
        return {
          text: t("syncall.failed", { reason: state.reason }),
          tone: styles.danger,
          badge: <Badge tone="danger">{t("syncall.failed-badge")}</Badge>,
        };
      case "skipped":
        return { text: t("syncall.skipped"), tone: "" };
      case "open":
        return {
          text: t("syncall.open"),
          tone: styles.accent,
          badge: <Badge tone="accent">{t("syncall.open")}</Badge>,
        };
      case "cancelled":
        return { text: t("syncall.not-synced"), tone: "" };
    }
  };

  const server = (wallet: WalletType): string => {
    const state = run.progress[wallet.id];
    // Which server it was is half of what a failure says.
    return state && (state.kind === "syncing" || state.kind === "failed") && state.server ? state.server : "";
  };

  const minutes = run.nextAutoRunAt !== null ? Math.max(0, Math.ceil((run.nextAutoRunAt - now) / 60000)) : null;

  return (
    <Modal
      isOpen
      onClose={leave}
      title={t("syncall.title")}
      footer={
        running ? (
          <>
            <Button variant="dangerText" disabled={run.cancelling} onClick={() => setCancelArmed(true)}>
              {run.cancelling ? t("syncall.cancelling") : t("syncall.cancel-syncing")}
            </Button>
            <Button variant="primary" onClick={onClose}>
              {t("syncall.keep-background")}
            </Button>
          </>
        ) : (
          <>
            <Button variant="quiet" onClick={leave}>
              {t("syncall.close")}
            </Button>
            <Button variant="primary" disabled={total === 0} onClick={() => setConfirming(true)}>
              {t("syncall.sync-now")}
            </Button>
          </>
        )
      }
    >
      <div>
        <div className={styles.summary} data-testid="sync-all-summary">
          <span className={styles.summaryText}>
            {running
              ? t("syncall.running")
              : done
                ? t("syncall.done", { synced, total: run.wallets.length })
                : t("syncall.ready", { n: total })}
          </span>
          <span className={styles.summaryAside}>
            {running
              ? inHandPercent !== null
                ? t("syncall.in-hand-percent", { percent: inHandPercent })
                : ""
              : done
                ? t("syncall.failed-count", { n: failed })
                : run.autoEnabled
                  ? t("syncall.auto-every", { n: every })
                  : ""}
          </span>
        </div>
        <ProgressBar
          label={t("syncall.title")}
          value={running ? run.endedIds.length / Math.max(1, run.wallets.length) : done ? 1 : 0}
          tone={running ? "syncing" : "accent"}
        />
      </div>

      <ul className={styles.list}>
        {listed.map((wallet) => {
          const s = status(wallet);
          const srv = server(wallet);
          const failedRow = run.progress[wallet.id]?.kind === "failed";
          return (
            <li key={wallet.id} className={styles.row} data-testid={`sync-all-wallet-${wallet.id}`}>
              <div className={styles.who}>
                <Avatar tone={failedRow ? "danger" : 2} name={wallet.alias} />
                <div className={styles.names}>
                  <div className={styles.name}>{wallet.alias}</div>
                  <div className={`${styles.state} ${s.tone}`}>
                    {s.text}
                    {srv && <span className={styles.server}> · {srv}</span>}
                  </div>
                </div>
              </div>
              {s.badge && <div className={styles.badges}>{s.badge}</div>}
            </li>
          );
        })}
        {offlineWallets.map((wallet) => (
          <li key={wallet.id} className={styles.row} data-testid={`sync-all-wallet-${wallet.id}`}>
            <div className={styles.who}>
              <Avatar tone={2} name={wallet.alias} />
              <div className={styles.names}>
                <div className={styles.name}>{wallet.alias}</div>
                <div className={styles.state}>{t("syncall.offline")}</div>
              </div>
            </div>
          </li>
        ))}
      </ul>

      <Checkbox
        checked={run.autoEnabled}
        onChange={(e) => run.setAutoEnabled(e.target.checked)}
        label={
          run.autoEnabled && minutes !== null
            ? t("syncall.auto-next", { every, n: minutes })
            : t("syncall.auto", { every })
        }
      />

      {cancelArmed && running && (
        <div className={styles.cancel} role="alert">
          <div>
            <div className={styles.cancelTitle}>{t("syncall.cancel-question")}</div>
            <div className={styles.cancelText}>{t("syncall.cancel-consequence")}</div>
          </div>
          <div className={styles.cancelActions}>
            <Button variant="quiet" size="small" onClick={() => setCancelArmed(false)}>
              {t("syncall.keep-going")}
            </Button>
            <Button
              variant="danger"
              size="small"
              onClick={() => {
                setCancelArmed(false);
                run.cancel();
              }}
            >
              {t("syncall.yes-cancel")}
            </Button>
          </div>
        </div>
      )}
    </Modal>
  );
};

export default SyncAllWallets;
