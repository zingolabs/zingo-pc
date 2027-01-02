import React, { useContext, useEffect, useState } from "react";
import { ContextApp } from "../../context/ContextAppState";
import { useI18n } from "../../i18n/i18n";
import RPC from "../../rpc/rpc";
import { CurrencyPicker } from "../settings/Pickers";
import AlertBanner from "../ui/AlertBanner";
import Screen from "../ui/Screen";
import BalanceCard, { SyncPill } from "./components/BalanceCard";
import MigrationNotices, { DrainProgress } from "./components/MigrationNotices";
import SeedBackupNotice from "./components/SeedBackupNotice";
import UpdateNotice from "./components/UpdateNotice";
import SyncCard from "./components/SyncCard";
import RecentTransfers from "./components/RecentTransfers";
import ServerInfoCard from "./components/ServerInfoCard";
import CustomizePopover from "./components/CustomizePopover";
import { effectiveSlot, QuickReceive, QuickRequest, QuickSend } from "./components/QuickPanels";
import { useDashboardLayout } from "./dashboardLayout";
import { NoWallet, WalletOpenError } from "./components/WalletUnavailable";
import styles from "./Dashboard.module.css";
import { ServerChainNameEnum } from "../appstate";
import { isOffline } from "../../utils/isOffline";
import type { SendManyJsonType } from "../send";

type DashboardProps = {
  navigateToHistory: () => void;
  /** Quick send goes out the way Send does. */
  sendTransaction: (sendJson: SendManyJsonType[]) => Promise<string>;
  followZnsAlias: (chain: ServerChainNameEnum, alias: string, address: string) => void;
  doRescan: () => void;
  resumeSwapDeposit?: (opReturnTxId?: string) => Promise<string[]>;
};

const Dashboard: React.FC<DashboardProps> = ({
  navigateToHistory,
  sendTransaction,
  followZnsAlias,
  doRescan,
  resumeSwapDeposit,
}) => {
  const { t } = useI18n();
  const { info, fetchError, syncingStatus, currentWallet, currentWalletOpenError, verificationProgress, readOnly } =
    useContext(ContextApp);
  const { layout, setLayout } = useDashboardLayout();
  const [currencyOpen, setCurrencyOpen] = useState<boolean>(false);
  const [mapOpen, setMapOpen] = useState<boolean>(false);

  // Two decimals, and a bare "100" once done, as the sidebar shows the same
  // figure. Truncated rather than rounded, and "complete" keyed to the real
  // value: rounding would turn 99.996 into a finished "100.00" on a wallet
  // still scanning. Null while the figure has not been fetched.
  const scanIsComplete: boolean = verificationProgress !== null && verificationProgress >= 100;
  const scanPercent: string | null =
    verificationProgress === null
      ? null
      : scanIsComplete
        ? "100"
        : (Math.floor(verificationProgress * 100) / 100).toFixed(2);
  const stopped: boolean = !!syncingStatus.stopped;

  const offline: boolean = isOffline(currentWallet);
  const syncPill: SyncPill = offline
    ? { tone: "muted", label: t("server.offline") }
    : scanPercent === null
      ? { tone: "warning", label: t("syncing") }
      : stopped
        ? { tone: "muted", label: t("dashboard.not-syncing") }
        : scanIsComplete
          ? { tone: "accent", label: t("header.sync-synced") }
          : { tone: "warning", label: t("dashboard.scanning", { n: scanPercent }) };

  // The immediate migration runs in the native while the sync loop is stopped,
  // so fetchInfo is frozen. drain_status is a lock-free side channel that stays
  // live during the drain, so the notice shows it even after the user leaves
  // the migration screen.
  const [drain, setDrain] = useState<DrainProgress>(null);
  useEffect(() => {
    let active = true;
    const id = setInterval(async () => {
      const s = await RPC.drainStatus();
      if (active) setDrain(s);
    }, 1500);
    return () => {
      active = false;
      clearInterval(id);
    };
  }, []);

  const walletOpen: boolean = currentWallet !== null && !currentWalletOpenError;
  const serverKnown: boolean = !!info.serverUri && !!info.chainName && !!info.latestBlock;
  const slot = effectiveSlot(layout.rightSlot, readOnly || offline);
  const right: React.ReactNode =
    slot === "server" ? (
      serverKnown && <ServerInfoCard />
    ) : slot === "receive" ? (
      <QuickReceive />
    ) : slot === "send" ? (
      <QuickSend sendTransaction={sendTransaction} followZnsAlias={followZnsAlias} />
    ) : slot === "request" ? (
      <QuickRequest />
    ) : null;

  return (
    <Screen title={t("dashboard.title")}>
      {currentWallet === null && <NoWallet />}
      {!!currentWalletOpenError && <WalletOpenError />}

      {walletOpen && (
        <>
          <MigrationNotices drain={drain} />
          <SeedBackupNotice />
          <UpdateNotice />
          <BalanceCard
            syncPill={syncPill}
            onSyncPill={() => setMapOpen((o) => !o)}
            onFiat={() => setCurrencyOpen(true)}
            migrationBusy={info.migrationInProgress || drain !== null}
            headerEnd={<CustomizePopover layout={layout} onChange={setLayout} readOnly={readOnly} />}
          />
          {!!fetchError?.error && (
            <AlertBanner tone="danger">{`${fetchError.command}: ${fetchError.error}`}</AlertBanner>
          )}
          {/* Hidden by Customize, the bar still opens from the sync pill. */}
          {(layout.syncBar || mapOpen) && (
            <SyncCard
              scanPercent={scanPercent}
              scanIsComplete={scanIsComplete}
              offline={offline}
              expanded={mapOpen}
              onToggle={() => setMapOpen((o) => !o)}
              doRescan={doRescan}
            />
          )}
          {(layout.transfers || !!right) && (
            <div className={`${styles.bottomGrid} ${layout.transfers && right ? "" : styles.bottomSingle}`}>
              {layout.transfers && (
                <RecentTransfers navigateToHistory={navigateToHistory} resumeSwapDeposit={resumeSwapDeposit} />
              )}
              {right}
            </div>
          )}
        </>
      )}

      <CurrencyPicker isOpen={currencyOpen} onClose={() => setCurrencyOpen(false)} />
    </Screen>
  );
};

export default Dashboard;
