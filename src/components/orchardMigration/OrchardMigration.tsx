import React, { useContext, useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { CircleAlertIcon, SquareArrowOutUpRightIcon } from "lucide-react";
import RPC from "../../rpc/rpc";
import { ContextApp } from "../../context/ContextAppState";
import routes from "../../constants/routes.json";
import Utils from "../../utils/utils";
import { RPCIronwoodDrainType } from "../../rpc/components/RPCIronwoodDrainType";
import { ironwoodReady } from "../../constants/ironwood";
import { ServerChainNameEnum } from "../appstate";
import { useI18n } from "../../i18n/i18n";
import { useDiscreet } from "../common/useDiscreet";
import AlertBanner from "../ui/AlertBanner";
import { Badge } from "../ui/Badge";
import Button from "../ui/Button";
import CopyInline from "../ui/CopyInline";
import { DetailList, DetailRow } from "../ui/DetailList";
import Icon from "../ui/Icon";
import IconButton from "../ui/IconButton";
import { Modal } from "../ui/Modal";
import { ProgressRing } from "../ui/Progress";
import {
  HeroStage,
  PagerDots,
  PhaseGraphic,
  PoolCard,
  SimulationBand,
  StateCenter,
  StrategyCard,
} from "./MigrationArt";
import PrivateMigration from "./PrivateMigration";
import styles from "./Migration.module.css";

// intro → how → strategy → (private flow | now: confirm → executing → result)
type Step = "intro" | "how" | "strategy" | "confirm" | "executing" | "result" | "private";
type Strategy = "now" | "private" | "none";

// Provided by Routes (runRPCDrainToIronwood): stops the sync loop, drains, and
// resumes — the drain syncs internally, so it cannot run while a sync is active.
// The private path drives the scheduled split flow itself (via RPC statics), so
// it needs no callback here.
type OrchardMigrationProps = {
  drainToIronwood: () => Promise<{ result: RPCIronwoodDrainType | null; error: string }>;
};

// The drain result reports zatoshis; the rest of the UI works in ZEC.
const zatsToZec = (zats: number): string => Utils.maxPrecisionTrimmed(zats / 100_000_000);

const shortTxid = (txid: string): string => (txid.length > 20 ? `${txid.slice(0, 8)}…${txid.slice(-8)}` : txid);

const OrchardMigration: React.FC<OrchardMigrationProps> = ({ drainToIronwood }) => {
  const { t } = useI18n();
  const navigate = useNavigate();
  const location = useLocation();
  const { hide } = useDiscreet();
  const {
    totalBalance,
    readOnly,
    info,
    mixnetView,
    currentWallet,
    blockExplorerMainnetTransaction,
    blockExplorerTestnetTransaction,
    blockExplorerMainnetTransactionCustom,
    blockExplorerTestnetTransactionCustom,
  } = useContext(ContextApp);

  // Simulation (dry-run) is entered from the pre-activation banner: the plan can
  // be computed but nothing can be sent until Ironwood is active.
  // Resume is entered from the "Migration in Progress" banner's Details link: it
  // must land straight on the private-path status (which migration is already
  // underway), NOT the intro/strategy sequence that would offer starting a
  // different migration.
  let simulation = false;
  let resume = false;
  if (location.state) {
    simulation = (location.state as { simulation?: boolean }).simulation ?? false;
    resume = (location.state as { resume?: boolean }).resume ?? false;
  }
  // A migration already in progress can only be resumed, never restarted, so
  // jump to the private flow whether the flag or the live status says so.
  const resumeInProgress: boolean = resume || info.migrationInProgress;

  // Ironwood only exists once the wallet has synced to the NU6.3 activation block.
  const ready: boolean = ironwoodReady(info.nu63ActivationHeight, info.walletHeight);

  const [step, setStep] = useState<Step>(resumeInProgress ? "private" : "intro");
  const [strategy, setStrategy] = useState<Strategy>("now");
  const [result, setResult] = useState<RPCIronwoodDrainType | null>(null);
  const [error, setError] = useState<string>("");
  // Live drain progress (built/sent of total), polled while executing.
  const [drainProgress, setDrainProgress] = useState<{
    total: number;
    built: number;
    sent: number;
    phase: string;
  } | null>(null);
  // A drain runs in the native even after this screen unmounts. When the user
  // re-enters mid-drain we RESUME the executing view (rather than offering a fresh
  // start that would queue a second drain). Its final result was returned to the
  // now-gone promise, so on resume we can only show a generic completion.
  const [resumedDrain, setResumedDrain] = useState<boolean>(false);
  const [resumedComplete, setResumedComplete] = useState<boolean>(false);

  // On entry, if a drain is already running in the native (started from a prior
  // visit the user navigated away from), resume the executing view instead of
  // the intro — so we neither hide the in-flight migration nor let a second one
  // be queued behind it. Only when not already resuming a scheduled migration.
  useEffect(() => {
    if (resumeInProgress) return;
    let active = true;
    (async () => {
      const s = await RPC.drainStatus();
      if (active && s) {
        setResumedDrain(true);
        setStep("executing");
      }
    })();
    return () => {
      active = false;
    };
  }, [resumeInProgress]);

  // Poll the drain's lock-free progress side channel while it runs. The drain
  // holds the wallet lock across its whole run, so this side channel — not the
  // wallet state — is what surfaces "built i/N, sent i/N".
  useEffect(() => {
    if (step !== "executing") return;
    let active = true;
    const id = setInterval(async () => {
      const s = await RPC.drainStatus();
      if (!active) return;
      setDrainProgress(s);
      // A resumed drain has no local promise to land its result: once its status
      // goes idle it has finished, so show a generic done — the balance/history
      // carry the real outcome. (resumedDrain is only set after mount confirmed a
      // drain was running, so idle here means completed, not never-started.)
      if (!s && resumedDrain) {
        setResumedComplete(true);
        setStep("result");
      }
    }, 1000);
    return () => {
      active = false;
      clearInterval(id);
    };
  }, [step, resumedDrain]);

  // Confirmed (spendable) balance — that is what the drain can actually move,
  // and it matches the Dashboard banner's gate.
  const orchardBalance: number = totalBalance ? totalBalance.confirmedOrchardBalance : 0;
  const zec = (value: number): string => hide(`${Utils.maxPrecisionTrimmed(value)} ${info.currencyName}`);
  const amount: string = zec(orchardBalance);

  // Whether the quick migration can actually run now.
  const canRun: boolean = ready && !readOnly && orchardBalance > 0;
  const blocksToGo: number = Math.max(info.nu63ActivationHeight - info.walletHeight, 0);

  const backToWallet = () => navigate(routes.DASHBOARD, { replace: true, state: {} });

  // Happy path: one-shot drain of the whole Orchard balance into Ironwood.
  const runQuickMigration = async () => {
    setStep("executing");
    setError("");
    setResult(null);
    setDrainProgress(null);
    const { result: drain, error: drainError } = await drainToIronwood();
    if (drainError || !drain) {
      setError(drainError || t("migration.no-result"));
    } else {
      setResult(drain);
    }
    setStep("result");
  };

  const mainnet: boolean = currentWallet?.chain_name === ServerChainNameEnum.mainChainName;
  const explorerUrl = (txid: string): string | null =>
    Utils.zecExplorerTxUrl(
      txid,
      currentWallet?.chain_name,
      mainnet ? blockExplorerMainnetTransaction : blockExplorerTestnetTransaction,
      mainnet ? blockExplorerMainnetTransactionCustom : blockExplorerTestnetTransactionCustom,
    );

  const simBand = !ready && <SimulationBand>{t("migration.sim-band")}</SimulationBand>;
  const simNote = !ready && (
    <AlertBanner tone="info" title={t("migration.sim-title")}>
      {t("migration.sim-text", {
        block: info.nu63ActivationHeight.toLocaleString(),
        left: blocksToGo.toLocaleString(),
      })}
    </AlertBanner>
  );
  const simSuffix: string = ready ? "" : t("migration.sim-suffix");
  // The migration's transactions travel over Nym while it is on for the session.
  const nymOn: boolean = mixnetView.statusKey !== "mixnet.status.off";
  const sendVariant = nymOn ? "nym" : "primary";

  if (step === "private") {
    return (
      <PrivateMigration
        currencyName={info.currencyName}
        orchardBalance={orchardBalance}
        simulation={simulation || !ready}
        activationHeight={info.nu63ActivationHeight}
        walletHeight={info.walletHeight}
        latestBlock={info.latestBlock}
        onBack={() => setStep("strategy")}
        onExit={backToWallet}
      />
    );
  }

  if (step === "intro") {
    return (
      <Modal
        isOpen
        size="large"
        onClose={backToWallet}
        title={t("migration.intro-title")}
        footer={
          <>
            <Button variant="quiet" onClick={backToWallet}>
              {t("migration.not-now")}
            </Button>
            <Button variant="primary" onClick={() => setStep("how")}>
              {t("migration.next")}
            </Button>
          </>
        }
      >
        {simBand}
        <HeroStage orchard={t("migration.orchard")} ironwood={t("migration.ironwood")} />
        <div className={styles.stack}>
          <p className={styles.text}>{t("migration.intro-1", { currency: info.currencyName })}</p>
          <p className={styles.text}>{t("migration.intro-2", { amount })}</p>
        </div>
        <PagerDots index={0} />
      </Modal>
    );
  }

  if (step === "how") {
    return (
      <Modal
        isOpen
        size="large"
        onClose={backToWallet}
        title={t("migration.how-title")}
        footer={
          <>
            <Button variant="quiet" onClick={() => setStep("intro")}>
              {t("migration.back")}
            </Button>
            <Button variant="primary" onClick={() => setStep("strategy")}>
              {t("migration.choose-strategy")}
            </Button>
          </>
        }
      >
        <div className={styles.phases}>
          <div className={styles.phase}>
            <PhaseGraphic phase={1} />
            <div className={styles.phaseTitle}>{t("migration.phase1-title")}</div>
            <p className={styles.small}>{t("migration.phase1-text")}</p>
          </div>
          <div className={styles.phase}>
            <PhaseGraphic phase={2} />
            <div className={styles.phaseTitle}>{t("migration.phase2-title")}</div>
            <p className={styles.small}>{t("migration.phase2-text")}</p>
          </div>
        </div>
        <PagerDots index={1} />
      </Modal>
    );
  }

  if (step === "strategy") {
    return (
      <Modal
        isOpen
        size="large"
        onClose={backToWallet}
        title={t("migration.strategy-title")}
        footer={
          <>
            <Button variant="quiet" onClick={() => setStep("how")}>
              {t("migration.back")}
            </Button>
            <Button
              variant="primary"
              onClick={() =>
                strategy === "none" ? backToWallet() : setStep(strategy === "private" ? "private" : "confirm")
              }
            >
              {strategy === "none" ? t("migration.accept") : t("migration.review-plan")}
            </Button>
          </>
        }
      >
        {simBand}
        <p className={styles.small}>{t("migration.strategy-text", { amount })}</p>
        <div className={styles.strategies} role="radiogroup" aria-label={t("migration.strategy-title")}>
          <StrategyCard
            selected={strategy === "now"}
            onSelect={() => setStrategy("now")}
            title={t("migration.now-title")}
            tag={<Badge tone="contact">{t("migration.default")}</Badge>}
          >
            {t("migration.now-text", { amount })}
          </StrategyCard>
          <StrategyCard
            selected={strategy === "private"}
            onSelect={() => setStrategy("private")}
            title={t("migration.private-title")}
            tag={<Badge tone="nym">{t("migration.private-tag")}</Badge>}
          >
            {t("migration.private-text", { amount })}
          </StrategyCard>
          <StrategyCard
            selected={strategy === "none"}
            onSelect={() => setStrategy("none")}
            title={t("migration.none-title")}
          >
            {t("migration.none-text")}
          </StrategyCard>
        </div>
        <PagerDots index={2} />
      </Modal>
    );
  }

  if (step === "confirm") {
    const route: string =
      mixnetView.statusKey === "mixnet.status.ready"
        ? t("sendscreen.route-nym")
        : mixnetView.statusKey === "mixnet.status.off"
          ? t("sendscreen.route-direct")
          : t("sendscreen.route-wait");
    return (
      <Modal
        isOpen
        size="large"
        onClose={backToWallet}
        title={`${t("migration.confirm-title")}${simSuffix}`}
        footer={
          <>
            <Button variant="quiet" onClick={() => setStep("strategy")}>
              {t("migration.back")}
            </Button>
            <Button variant={sendVariant} disabled={!canRun || mixnetView.sendBlocked} onClick={runQuickMigration}>
              {t("migration.now-title")}
            </Button>
          </>
        }
      >
        <DetailList>
          <DetailRow
            label={t("migration.moving")}
            value={<span className={styles.ironwoodText}>{zec(info.orchardMigratable)}</span>}
          />
          <DetailRow label={t("migration.fee")} value={zec(info.orchardFee)} />
          {info.orchardDust > 0 && (
            <DetailRow
              label={t("migration.dust")}
              value={<span className={styles.warningText}>{zec(info.orchardDust)}</span>}
            />
          )}
          <DetailRow
            label={t("sendscreen.route")}
            value={<span className={mixnetView.statusKey === "mixnet.status.off" ? "" : styles.nymText}>{route}</span>}
          />
        </DetailList>
        {info.orchardDust > 0 && (
          <AlertBanner tone="info">{t("migration.dust-note", { amount: zec(info.orchardDust) })}</AlertBanner>
        )}
        <p className={styles.small}>{t("migration.public-note")}</p>
        {readOnly && <AlertBanner tone="warning">{t("migration.view-only")}</AlertBanner>}
        {simNote}
      </Modal>
    );
  }

  if (step === "executing") {
    const phase: string = drainProgress
      ? drainProgress.phase === "building"
        ? t("migration.proving", { i: drainProgress.built, n: drainProgress.total })
        : t("migration.broadcasting", { i: drainProgress.sent, n: drainProgress.total })
      : t("migration.preparing");
    return (
      <Modal isOpen size="large" onClose={backToWallet} label={t("migration.executing-label")} dismissible={false}>
        <StateCenter mark={<ProgressRing label={phase} size={24} />} tone="working" title={phase}>
          {t("migration.executing-text")}
        </StateCenter>
      </Modal>
    );
  }

  // The result: done, failed, or done after a resume that lost the details.
  if (error || (!result && !resumedComplete)) {
    return (
      <Modal
        isOpen
        size="large"
        onClose={backToWallet}
        label={t("migration.failed-title")}
        footer={
          <>
            <Button variant="quiet" onClick={backToWallet}>
              {t("migration.close")}
            </Button>
            <Button variant={sendVariant} disabled={mixnetView.sendBlocked} onClick={runQuickMigration}>
              {t("migration.try-again")}
            </Button>
          </>
        }
      >
        <StateCenter mark={<Icon icon={CircleAlertIcon} size="lg" />} tone="danger" title={t("migration.failed-title")}>
          {t("migration.failed-text")}
        </StateCenter>
        <AlertBanner tone="danger">
          <span className={styles.errorDetail}>{error || t("migration.no-result")}</span>
        </AlertBanner>
      </Modal>
    );
  }

  return (
    <Modal
      isOpen
      size="large"
      onClose={backToWallet}
      title={t("migration.done-title")}
      footer={
        <Button variant="primary" onClick={backToWallet}>
          {t("migration.done")}
        </Button>
      }
    >
      <StateCenter mark={<PoolCard pool="ironwood" size="small" />} tone="bare" title={t("migration.done-text")}>
        {result ? t("migration.txs-created", { n: result.txids.length }) : t("migration.done-resumed")}
      </StateCenter>
      {result && (
        <DetailList>
          <DetailRow label={t("migration.moved")} value={zec(result.migrated / 100_000_000)} />
          <DetailRow label={t("migration.fees-paid")} value={`${zatsToZec(result.fee)} ${info.currencyName}`} />
          {result.dust > 0 && <DetailRow label={t("migration.left-dust")} value={zec(result.dust / 100_000_000)} />}
          {result.txids.map((txid, i) => {
            const url = explorerUrl(txid);
            return (
              <DetailRow
                key={txid}
                label={t("migration.txid", { n: i + 1 })}
                mono
                value={
                  <span className={styles.txidCell}>
                    <CopyInline value={txid} display={shortTxid(txid)} label={t("history.copy-txid")} mono />
                    {url && (
                      <IconButton
                        icon={SquareArrowOutUpRightIcon}
                        label={t("history.view-explorer")}
                        onClick={() =>
                          Utils.openTxid(
                            txid,
                            currentWallet?.chain_name,
                            mainnet ? blockExplorerMainnetTransaction : blockExplorerTestnetTransaction,
                            mainnet ? blockExplorerMainnetTransactionCustom : blockExplorerTestnetTransactionCustom,
                          )
                        }
                      />
                    )}
                  </span>
                }
              />
            );
          })}
        </DetailList>
      )}
    </Modal>
  );
};

export default OrchardMigration;
