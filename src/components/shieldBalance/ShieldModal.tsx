import React, { useContext, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowRightIcon, CheckIcon, ShieldIcon, TriangleAlertIcon } from "lucide-react";
import { ContextApp } from "../../context/ContextAppState";
import { ServerChainNameEnum } from "../appstate";
import { useI18n } from "../../i18n/i18n";
import { useDiscreet } from "../common/useDiscreet";
import Utils from "../../utils/utils";
import routes from "../../constants/routes.json";
import { Modal } from "../ui/Modal";
import Button from "../ui/Button";
import Icon from "../ui/Icon";
import AlertBanner from "../ui/AlertBanner";
import { DetailList, DetailRow } from "../ui/DetailList";
import { ProgressRing } from "../ui/Progress";
import { TxidList } from "../send/components/SendConfirmModal";
import sendStyles from "../send/components/SendConfirmModal.module.css";
import { useShieldState } from "./ShieldBalance";
import styles from "./ShieldModal.module.css";

/** Where zingolib shields to: it takes no pool, and sends everything to Ironwood. */
const POOL = "Ironwood";

type Phase =
  | { kind: "review" }
  | { kind: "sending"; net: number }
  | { kind: "done"; net: number; txids: string[] }
  | { kind: "failed"; error: string };

type ShieldModalProps = {
  onClose: () => void;
  /** Proposes and sends the shield; resolves to its txids, comma-separated. */
  shield: () => Promise<string>;
};

/** Shield transparent funds: the review, the shield running, and how it ended. */
const ShieldModal: React.FC<ShieldModalProps> = ({ onClose, shield }) => {
  const { t } = useI18n();
  const navigate = useNavigate();
  const {
    info,
    currentWallet,
    mixnetView,
    shieldQuoteReason,
    blockExplorerMainnetTransaction,
    blockExplorerTestnetTransaction,
    blockExplorerMainnetTransactionCustom,
    blockExplorerTestnetTransactionCustom,
  } = useContext(ContextApp);
  const { hide } = useDiscreet();
  const [phase, setPhase] = useState<Phase>({ kind: "review" });
  // The fee is quoted only on the review: a quote proposes, and would race the shield.
  const { canShield, priced, shieldFee, confirmedTransparent, anyPending } = useShieldState(phase.kind === "review");

  const currency: string = info.currencyName;
  const num = (value: number): string => hide(Utils.maxPrecisionTrimmed(value));
  const amount = (value: number): string => hide(`${Utils.maxPrecisionTrimmed(value)} ${currency}`);
  const nymOn: boolean = mixnetView.statusKey === "mixnet.status.ready";
  const net: number = Math.max(confirmedTransparent - shieldFee, 0);
  const feeError: boolean = !priced && !!shieldQuoteReason;

  const mainnet: boolean = currentWallet?.chain_name === ServerChainNameEnum.mainChainName;
  const openTxid = (txid: string) =>
    Utils.openTxid(
      txid,
      currentWallet?.chain_name,
      mainnet ? blockExplorerMainnetTransaction : blockExplorerTestnetTransaction,
      mainnet ? blockExplorerMainnetTransactionCustom : blockExplorerTestnetTransactionCustom,
    );
  const canExplore: boolean = currentWallet?.chain_name !== ServerChainNameEnum.regtestChainName;

  const toHistory = () => {
    onClose();
    navigate(routes.HISTORY);
  };

  const run = async () => {
    setPhase({ kind: "sending", net });
    try {
      const txids: string[] = (await shield()).split(", ");
      setPhase({ kind: "done", net, txids });
    } catch (error) {
      setPhase({ kind: "failed", error: `${error}` });
    }
  };

  let title: React.ReactNode;
  let body: React.ReactNode;
  let footer: React.ReactNode = null;

  if (phase.kind === "review") {
    title = (
      <span className={styles.titleRow}>
        <span className={styles.titleIcon}>
          <Icon icon={ShieldIcon} size="md" />
        </span>
        {t("shield.title")}
      </span>
    );
    body = (
      <>
        <p className={styles.intro}>{t("dashboard.shield-why")}</p>
        <div className={styles.flow}>
          <div className={styles.flowBox}>
            <div className={styles.flowKey}>
              <span className={`${styles.dot} ${styles.dotTransparent}`} />
              {t("shield.transparent")}
            </div>
            <div className={`${styles.flowValue} ${styles.transparent}`}>
              {num(confirmedTransparent)} <span className={styles.flowUnit}>{currency}</span>
            </div>
          </div>
          <span className={styles.flowArrow}>
            <Icon icon={ArrowRightIcon} size="md" />
          </span>
          <div className={styles.flowBox}>
            <div className={styles.flowKey}>
              <span className={`${styles.dot} ${styles.dotIronwood}`} />
              {t("shield.yours", { pool: POOL })}
            </div>
            <div className={styles.flowValue}>
              {priced ? num(net) : "—"} <span className={styles.flowUnit}>{currency}</span>
            </div>
          </div>
        </div>
        <DetailList>
          <DetailRow
            label={t("shield.fee")}
            value={
              feeError ? (
                <span className={styles.feeError}>{t("shield.fee-unavailable")}</span>
              ) : shieldFee > 0 ? (
                amount(shieldFee)
              ) : (
                "—"
              )
            }
          />
          <DetailRow label={t("shield.target")} value={POOL} />
          <DetailRow
            label={t("sendscreen.route")}
            value={
              <span className={nymOn ? sendStyles.routeNym : undefined}>
                {nymOn
                  ? t("sendscreen.route-nym")
                  : mixnetView.statusKey === "mixnet.status.off"
                    ? t("sendscreen.route-direct")
                    : t("sendscreen.route-wait")}
              </span>
            }
          />
        </DetailList>
        <div className={styles.notes}>
          {feeError && <AlertBanner tone="danger">{t("shield.fee-error", { reason: shieldQuoteReason })}</AlertBanner>}
          {anyPending && (
            <AlertBanner
              tone="info"
              action={
                <Button variant="text" size="small" onClick={toHistory}>
                  {t("shield.see-pending")}
                </Button>
              }
            >
              {t("shield.pending")}
            </AlertBanner>
          )}
          {!anyPending && !feeError && !priced && shieldFee > 0 && (
            <AlertBanner tone="info">{t("shield.not-covered", { fee: amount(shieldFee) })}</AlertBanner>
          )}
          {priced && mixnetView.sendBlocked && <AlertBanner tone="info">{t("shield.nym-wait")}</AlertBanner>}
        </div>
      </>
    );
    footer = (
      <>
        <Button variant="quiet" onClick={onClose}>
          {t("cancel")}
        </Button>
        <Button variant={nymOn ? "nym" : "primary"} disabled={!canShield} onClick={run}>
          {t("shield.action", { amount: amount(confirmedTransparent) })}
        </Button>
      </>
    );
  } else if (phase.kind === "sending") {
    body = (
      <div className={sendStyles.state}>
        <span className={`${sendStyles.stateIcon} ${sendStyles.stateSyncing}`}>
          <ProgressRing label={t("shield.sending-title")} size={24} tone="syncing" />
        </span>
        <div className={sendStyles.stateTitle}>{t("shield.sending-title")}</div>
        <div className={sendStyles.stateText}>{t("shield.sending-text", { pool: POOL })}</div>
        <div className={sendStyles.stateSub}>{t("shield.keep-open")}</div>
      </div>
    );
  } else if (phase.kind === "done") {
    body = (
      <div className={sendStyles.state}>
        <span className={`${sendStyles.stateIcon} ${sendStyles.stateAccent}`}>
          <Icon icon={CheckIcon} size="lg" />
        </span>
        <div className={sendStyles.stateTitle}>{t("shield.done-title")}</div>
        <div className={sendStyles.stateText}>
          {t("shield.done-text", { amount: amount(phase.net), pool: POOL })} {t("shield.done-spendable")}
        </div>
        <TxidList txids={phase.txids} onOpen={canExplore ? openTxid : undefined} />
      </div>
    );
    footer = (
      <>
        <Button variant="quiet" onClick={onClose}>
          {t("sendscreen.done")}
        </Button>
        <Button variant="primary" onClick={toHistory}>
          {t("sendscreen.view-in-history")}
        </Button>
      </>
    );
  } else {
    body = (
      <div className={sendStyles.state}>
        <span className={`${sendStyles.stateIcon} ${sendStyles.stateDanger}`}>
          <Icon icon={TriangleAlertIcon} size="lg" />
        </span>
        <div className={sendStyles.stateTitle}>{t("shield.fail-title")}</div>
        <div className={sendStyles.stateText}>{t("shield.fail-text")}</div>
        {!!phase.error && <div className={`${sendStyles.dangerNote} ${sendStyles.mono}`}>{phase.error}</div>}
      </div>
    );
    footer = (
      <>
        <Button variant="quiet" onClick={onClose}>
          {t("close")}
        </Button>
        <Button variant="primary" onClick={() => setPhase({ kind: "review" })}>
          {t("shield.try-again")}
        </Button>
      </>
    );
  }

  return (
    <Modal
      isOpen
      onClose={onClose}
      title={title}
      label={t("shield.title")}
      footer={footer}
      dismissible={phase.kind !== "sending"}
    >
      {body}
    </Modal>
  );
};

export default ShieldModal;
