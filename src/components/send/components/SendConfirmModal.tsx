import React, { useCallback, useContext, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import styles from "./SendConfirmModal.module.css";
import {
  SendPageStateClass,
  InfoClass,
  TotalBalanceClass,
  AddressKindEnum,
  AddressBookEntryClass,
  ToAddrClass,
  ServerChainNameEnum,
} from "../../appstate";
import { useAddressKind } from "../../common/useAddressKind";
import Utils from "../../../utils/utils";
import { useCopy } from "../../common/useCopy";
import { isSameZnsAlias } from "../../../utils/zns";
import routes from "../../../constants/routes.json";
import getSendManyJSON from "./getSendManyJSON";
import RecipientProfile from "./RecipientProfile";
import RecipientCheck from "./RecipientCheck";
import { useFoundName } from "../useFoundName";
import SendManyJsonType from "./SendManyJSONType";
import { ipcRenderer, native } from "../../../electronBridge";
import { showSnackbar } from "../../ui/Snackbar";
import { znsContactFor, type ZnsCheckType } from "../recheckZnsContacts";
import { ContextApp } from "../../../context/ContextAppState";
import { CheckIcon, CopyIcon, MailIcon, SquareArrowOutUpRightIcon, TriangleAlertIcon } from "lucide-react";
import Icon from "../../ui/Icon";
import IconButton from "../../ui/IconButton";
import Button from "../../ui/Button";
import Avatar from "../../ui/Avatar";
import { Badge, StatusPill, type Tone } from "../../ui/Badge";
import { DetailList, DetailRow } from "../../ui/DetailList";
import { Modal } from "../../ui/Modal";
import { ProgressRing, StepIndicator, type StepState } from "../../ui/Progress";
import { useI18n } from "../../../i18n/i18n";
import {
  MIN_CONFIRMATIONS,
  STEPS,
  SendStage,
  SendStep,
  SendView,
  expiredInPool,
  failedSince,
  followTxids,
  nowSeconds,
  sendStage,
} from "../sendProgress";

const PRIVACY_RANK: { [level: string]: number } = { Private: 0, "Amount Revealed": 1, Deshielded: 2 };

/**
 * The privacy of the transaction as a whole: the weakest of its outputs. One
 * deshielded recipient makes the transaction deshielded, whatever the others
 * receive, and a verdict that could not be reached ("-") outranks them all.
 */
export const worstPrivacyLevel = (levels: string[]): string => {
  if (levels.length === 0) {
    return "-";
  }
  return levels.reduce((worst: string, level: string) =>
    (PRIVACY_RANK[level] ?? 3) > (PRIVACY_RANK[worst] ?? 3) ? level : worst,
  );
};

/** A privacy level as the badge that says it, or none for a verdict not reached. */
const PRIVACY_LOOK: { [level: string]: { key: string; tone: Tone } } = {
  Private: { key: "send.private", tone: "accent" },
  "Amount Revealed": { key: "send.amountrevealed", tone: "warning" },
  Deshielded: { key: "send.deshielded", tone: "transparent" },
};

/**
 * How long Creating is told before Through NYM. The wallet creates and sends
 * in one call, so this switch is the only step a clock decides.
 */
const BUILD_MS: number = 2200;

/** The four steps listed while a send runs; the fifth, Sent, is the view that ends it. */
const LISTED: readonly SendStep[] = STEPS.slice(0, 4);

type Phase =
  | { kind: "review" }
  | { kind: "sending"; since: number }
  | { kind: "created"; txids: string[] }
  | { kind: "failed"; stage: SendStage; since: number; error: string };

/** What was sent, kept once the form is cleared: how much, to whom, and by which route. */
type Sent = { total: number; who: string; count: number; nymOn: boolean };

type SendConfirmModalProps = {
  sendPageState: SendPageStateClass;
  totalBalance: TotalBalanceClass;
  info: InfoClass;
  sendTransaction: (sendJson: SendManyJsonType[]) => Promise<string>;
  clearToAddrs: () => void;
  closeModal: () => void;
  modalIsOpen: boolean;
  sendFee: number;
  currencyName: string;
  znsChecks?: { [id: number]: ZnsCheckType };
  /** ZNS names a recipient was reached by that nobody holds any more: nothing can be sent. */
  goneNames?: string[];
};

const SendConfirmModal: React.FC<SendConfirmModalProps> = ({
  sendPageState,
  totalBalance,
  info,
  sendTransaction,
  clearToAddrs,
  closeModal,
  modalIsOpen,
  sendFee,
  znsChecks = {},
  goneNames = [],
}) => {
  const navigate = useNavigate();
  const { t } = useI18n();
  const context = useContext(ContextApp);
  const {
    currentWallet,
    addressBook,
    valueTransfers,
    mixnetView,
    blockExplorerMainnetTransaction,
    blockExplorerTestnetTransaction,
    blockExplorerMainnetTransactionCustom,
    blockExplorerTestnetTransactionCustom,
    fiat,
  } = context;

  const recipients: ToAddrClass[] = sendPageState.toaddrs;
  const currency: string = info.currencyName;
  const [privacyLevels, setPrivacyLevels] = useState<string[]>([]);
  const [phase, setPhase] = useState<Phase>({ kind: "review" });
  const [sent, setSent] = useState<Sent>({ total: 0, who: "", count: 1, nymOn: true });
  const [creating, setCreating] = useState<boolean>(true);
  /** The last step the send was seen at, which tells where it expired. */
  const [reached, setReached] = useState<SendStep>("nym");
  const [authorizing, setAuthorizing] = useState<boolean>(false);

  // Every opening starts at the review.
  useEffect(() => {
    if (modalIsOpen) {
      setPhase({ kind: "review" });
      setCreating(true);
      setReached("nym");
    }
  }, [modalIsOpen]);

  // Summed in zatoshis so a batch of decimal amounts adds up exactly.
  const recipientsTotal: number =
    recipients.reduce((sum: number, toaddr: ToAddrClass) => sum + Math.round(Number(toaddr.amount) * 10 ** 8), 0) /
    10 ** 8;
  const sendingTotal: number = recipientsTotal + sendFee;

  const currentChainName = currentWallet?.chain_name ?? ServerChainNameEnum.mainChainName;

  // `totalOut` is what the whole transaction spends, every recipient plus the
  // fee. The pool it is drawn from is decided by that total, not by this one
  // recipient's amount: two small payments that each fit in Orchard can still
  // need Sapling together, and that changes what each of them reveals.
  const getPrivacyLevel = useCallback(
    async (toaddr: ToAddrClass, totalOut: number) => {
      if (!toaddr.to) {
        return "-";
      }

      let from: "orchard" | "orchard+sapling" | "sapling" | "" = "";
      // Orchard and Ironwood are one shielded pool (Ironwood is Orchard at
      // NU6.3); after migration the funds sit in Ironwood, so both count as the
      // orchard-equivalent private source and the privacy verdicts below stay
      // the same.
      const confirmedShielded = totalBalance.confirmedOrchardBalance + totalBalance.confirmedIronwoodBalance;
      if (totalOut <= confirmedShielded) {
        from = "orchard";
      } else if (confirmedShielded > 0 && totalOut <= confirmedShielded + totalBalance.confirmedSaplingBalance) {
        from = "orchard+sapling";
      } else if (totalOut <= totalBalance.confirmedSaplingBalance) {
        from = "sapling";
      }

      if (from === "") {
        return "-";
      }

      let resultJSON;
      try {
        const result: string = await native.parse_address(toaddr.to);
        if (!result) {
          return "-";
        }

        try {
          resultJSON = JSON.parse(result);
        } catch (error) {
          console.error("parse-address", error);
          return "-";
        }
      } catch (error) {
        console.error(`Critical Error parse address ${error}`);
        return "-";
      }

      const currChain = currentChainName;

      if (
        !(
          resultJSON &&
          resultJSON.status &&
          resultJSON.status === "success" &&
          resultJSON.chain_name &&
          resultJSON.chain_name === currChain
        )
      ) {
        return "-";
      }

      if (resultJSON.status !== "success") {
        return "-";
      }

      // Private -> orchard to orchard (UA with orchard receiver)
      if (
        from === "orchard" &&
        resultJSON.address_kind === AddressKindEnum.unified &&
        resultJSON.receivers_available?.includes("orchard")
      ) {
        return "Private";
      }

      // Private -> sapling to sapling (ZA or UA with sapling receiver and NO orchard receiver)
      if (
        from === "sapling" &&
        (resultJSON.address_kind === AddressKindEnum.sapling ||
          (resultJSON.address_kind === AddressKindEnum.unified &&
            resultJSON.receivers_available?.includes("sapling") &&
            !resultJSON.receivers_available?.includes("orchard")))
      ) {
        return "Private";
      }

      // Amount Revealed -> orchard to sapling (ZA or UA with sapling receiver)
      if (
        from === "orchard" &&
        (resultJSON.address_kind === AddressKindEnum.sapling ||
          (resultJSON.address_kind === AddressKindEnum.unified && resultJSON.receivers_available?.includes("sapling")))
      ) {
        return "Amount Revealed";
      }

      // Amount Revealed -> sapling to orchard (UA with orchard receiver)
      if (
        from === "sapling" &&
        resultJSON.address_kind === AddressKindEnum.unified &&
        resultJSON.receivers_available?.includes("orchard")
      ) {
        return "Amount Revealed";
      }

      // Amount Revealed -> sapling+orchard to orchard or sapling (UA with orchard receiver or ZA or
      // UA with sapling receiver)
      if (
        from === "orchard+sapling" &&
        (resultJSON.address_kind === AddressKindEnum.sapling ||
          (resultJSON.address_kind === AddressKindEnum.unified &&
            (resultJSON.receivers_available?.includes("orchard") ||
              resultJSON.receivers_available?.includes("sapling"))))
      ) {
        return "Amount Revealed";
      }

      // Deshielded -> orchard or sapling or orchard+sapling to transparent, TEX, or a UA with only a
      // transparent receiver
      if (
        (from === "orchard" || from === "sapling" || from === "orchard+sapling") &&
        (resultJSON.address_kind === AddressKindEnum.transparent ||
          resultJSON.address_kind === AddressKindEnum.tex ||
          (resultJSON.address_kind === AddressKindEnum.unified &&
            resultJSON.receivers_available?.includes("transparent")))
      ) {
        return "Deshielded";
      }

      // whatever else
      return "-";
    },
    [
      totalBalance.confirmedOrchardBalance,
      totalBalance.confirmedIronwoodBalance,
      totalBalance.confirmedSaplingBalance,
      currentChainName,
    ],
  );

  useEffect(() => {
    let cancelled: boolean = false;
    (async () => {
      const levels: string[] = await Promise.all(
        recipients.map((toaddr: ToAddrClass) => getPrivacyLevel(toaddr, sendingTotal)),
      );
      if (!cancelled) {
        setPrivacyLevels(levels);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [getPrivacyLevel, sendingTotal, recipients]);

  // Creating, then on its way: the wallet answers only once both are over.
  useEffect(() => {
    if (phase.kind !== "sending" || !creating) return;
    const timer = setTimeout(() => setCreating(false), BUILD_MS);
    return () => clearTimeout(timer);
  }, [phase.kind, creating]);

  const view: SendView | null =
    phase.kind === "created"
      ? followTxids(phase.txids, valueTransfers)
      : phase.kind === "failed"
        ? failedSince(phase.stage, phase.since, valueTransfers)
        : phase.kind === "sending"
          ? { kind: "progress", step: creating ? "build" : "nym", confirmations: 0, rows: [] }
          : null;
  const progressStep: SendStep | undefined = view?.kind === "progress" ? view.step : undefined;
  useEffect(() => {
    if (progressStep) setReached(progressStep);
  }, [progressStep]);

  /** The name a recipient is filed under, or the name it was reached through. */
  const nameOf = (toaddr: ToAddrClass): string | undefined =>
    addressBook?.find(
      (entry: AddressBookEntryClass) =>
        entry.address === toaddr.to ||
        (!!toaddr.znsAlias && isSameZnsAlias(entry.znsAlias ?? entry.address, toaddr.znsAlias)),
    )?.label || toaddr.znsAlias;

  const nymOn: boolean = mixnetView.statusKey !== "mixnet.status.off";
  const zec = (amount: number): string => `${Utils.maxPrecisionTrimmed(amount)} ${currency}`;
  const fiatOf = (amount: number): string =>
    currency === "ZEC" && fiat.price > 0 && amount > 0 ? Utils.getZecToFiatString(fiat, amount) : "";

  // The main process asks for the device lock before the progress starts, and
  // a decline leaves the review open. The send runs once: a failure is shown,
  // never retried.
  const confirmSend = async () => {
    setAuthorizing(true);
    let authorized: boolean = false;
    try {
      authorized = !!(await ipcRenderer.invoke("spend:authorize"));
    } finally {
      setAuthorizing(false);
    }
    if (!authorized) {
      showSnackbar(t("send.not-authorized"));
      return;
    }
    const sendJson: SendManyJsonType[] = getSendManyJSON(sendPageState);
    const first: ToAddrClass = recipients[0];
    setSent({
      total: recipientsTotal,
      who:
        recipients.length > 1
          ? t("sendscreen.recipients-many", { n: recipients.length })
          : nameOf(first) || Utils.trimToSmall(first.to, 8),
      count: recipients.length,
      nymOn,
    });
    const since: number = nowSeconds();
    setCreating(true);
    setPhase({ kind: "sending", since });
    try {
      const result: string = await sendTransaction(sendJson);
      const txids: string[] = (result ?? "")
        .split(",")
        .map((id: string) => id.trim())
        .filter(Boolean);
      if (txids.length === 0) {
        setPhase({ kind: "failed", stage: "create", since, error: "" });
        return;
      }
      setPhase({ kind: "created", txids });
      clearToAddrs();
    } catch (err) {
      const error: string = err instanceof Error ? err.message : `${err}`;
      setPhase({ kind: "failed", stage: sendStage(error), since, error });
    }
  };

  const toHistory = () => {
    closeModal();
    navigate(routes.HISTORY);
  };

  const openTxid = (txid: string) =>
    Utils.openTxid(
      txid,
      currentWallet?.chain_name,
      currentWallet?.chain_name === ServerChainNameEnum.mainChainName
        ? blockExplorerMainnetTransaction
        : blockExplorerTestnetTransaction,
      currentWallet?.chain_name === ServerChainNameEnum.mainChainName
        ? blockExplorerMainnetTransactionCustom
        : blockExplorerTestnetTransactionCustom,
    );
  const canExplore: boolean = currentWallet?.chain_name !== ServerChainNameEnum.regtestChainName;

  const stepLabel = (step: SendStep, confirmations: number): string =>
    step === "build"
      ? t("send.step-build")
      : step === "nym"
        ? sent.nymOn
          ? t("send.step-nym")
          : t("sendscreen.step-server")
        : step === "pool"
          ? t("send.step-pool")
          : step === "conf"
            ? t("send.step-conf", { n: Math.max(1, confirmations), of: MIN_CONFIRMATIONS })
            : t("send.sent-title");

  // ---------- The views ----------

  let title: string | undefined;
  let body: React.ReactNode;
  let footer: React.ReactNode;
  let dismissible: boolean = true;

  if (view === null && goneNames.length > 0) {
    body = (
      <div className={styles.state}>
        <span className={`${styles.stateIcon} ${styles.stateDanger}`}>
          <Icon icon={TriangleAlertIcon} size="lg" />
        </span>
        <div className={styles.stateTitle}>{t("sendscreen.gone-title")}</div>
        <div className={styles.stateText}>{t("send.zns-gone", { name: goneNames.join(", ") })}</div>
        <div className={styles.dangerNote}>{t("sendscreen.gone-note")}</div>
      </div>
    );
    footer = (
      <Button variant="primary" onClick={closeModal}>
        {t("sendscreen.back-to-send")}
      </Button>
    );
  } else if (view === null) {
    title = t("send.confirm-title");
    const single: boolean = recipients.length === 1;
    const anyChanged: boolean = recipients.some((r: ToAddrClass) => znsChecks[r.id]?.kind === "changed");
    // A name looked up again that still points where it did leaves no check.
    const anyRechecked: boolean = recipients.some((r: ToAddrClass) => !!r.znsAlias && !znsChecks[r.id]);
    const worst: string = privacyLevels.length === recipients.length ? worstPrivacyLevel(privacyLevels) : "…";
    const heroFiat: string = fiatOf(recipientsTotal);
    body = (
      <>
        <div className={styles.hero}>
          <div className={styles.heroAmount}>
            {Utils.maxPrecisionTrimmed(recipientsTotal)}
            <small>{currency}</small>
          </div>
          <div className={styles.heroSub}>
            {heroFiat && `≈ ${heroFiat} · `}
            {single ? t("sendscreen.to-one") : t("sendscreen.to-many", { n: recipients.length })}
          </div>
        </div>

        <div className={styles.recipients}>
          {recipients.map((toaddr: ToAddrClass, index: number) => (
            <RecipientSummary
              key={toaddr.id}
              toaddr={toaddr}
              index={index}
              name={nameOf(toaddr)}
              privacyLevel={single ? undefined : (privacyLevels[index] ?? "…")}
              currency={currency}
              fiat={fiatOf(toaddr.amount)}
              znsCheck={znsChecks[toaddr.id]}
            />
          ))}
        </div>

        <DetailList>
          <DetailRow label={t("send.confirm-privacy-level")} value={<PrivacyBadge level={worst} />} />
          <DetailRow
            label={t("send.network-fee")}
            value={
              <>
                {zec(sendFee)}
                {!!fiatOf(sendFee) && <span className={styles.valueSub}>{fiatOf(sendFee)}</span>}
              </>
            }
          />
          <DetailRow
            label={t("sendscreen.route")}
            value={
              <span className={mixnetView.statusKey === "mixnet.status.ready" ? styles.routeNym : undefined}>
                {mixnetView.statusKey === "mixnet.status.ready"
                  ? t("sendscreen.route-nym")
                  : mixnetView.statusKey === "mixnet.status.off"
                    ? t("sendscreen.route-direct")
                    : t("sendscreen.route-wait")}
              </span>
            }
          />
          <DetailRow label={<span className={styles.totalLabel}>{t("send.total")}</span>} value={zec(sendingTotal)} />
        </DetailList>

        {anyRechecked && <div className={styles.infoNote}>{t("sendscreen.zns-rechecked")}</div>}
      </>
    );
    footer = (
      <>
        <Button variant="quiet" onClick={closeModal}>
          {t("cancel")}
        </Button>
        <Button variant={nymOn ? "nym" : "primary"} onClick={confirmSend} disabled={authorizing}>
          {anyChanged ? t("send.confirm-nym-new") : t("sendscreen.confirm-send")}
        </Button>
      </>
    );
  } else if (view.kind === "progress" && view.step !== "done") {
    const at: number = LISTED.indexOf(view.step);
    const states = (i: number): StepState => (i < at ? "done" : i === at ? "now" : "todo");
    const txids: string[] = phase.kind === "created" ? phase.txids : view.rows.map((r) => r.txid);
    // Until the wallet answers there is nothing to leave to: the send runs.
    dismissible = txids.length > 0;
    body = (
      <div className={styles.state}>
        <span className={`${styles.stateIcon} ${styles.stateSyncing}`}>
          <ProgressRing label={stepLabel(view.step, view.confirmations)} size={24} tone="syncing" />
        </span>
        <div className={styles.stateTitle}>{stepLabel(view.step, view.confirmations)}</div>
        <div className={styles.stateSub}>
          {t("sendscreen.step-of", { n: at + 1, of: LISTED.length })} · {t("sendscreen.up-to-three")}
        </div>
        <div className={styles.steps}>
          <StepIndicator
            steps={LISTED.map((step: SendStep, i: number) => ({
              label: stepLabel(step, step === view.step ? view.confirmations : 1),
              state: states(i),
            }))}
          />
        </div>
        {at < LISTED.indexOf("pool") ? (
          <div className={styles.stateSub}>{t("sendscreen.keep-open")}</div>
        ) : (
          <TxidList txids={txids} onOpen={canExplore ? openTxid : undefined} />
        )}
      </div>
    );
    footer = dismissible && (
      <>
        <Button variant="quiet" onClick={closeModal}>
          {t("sendscreen.done")}
        </Button>
        <Button variant="primary" onClick={toHistory}>
          {t("sendscreen.view-in-history")}
        </Button>
      </>
    );
  } else if (view.kind === "progress") {
    const txids: string[] = view.rows.map((r) => r.txid);
    body = (
      <div className={styles.state}>
        <span className={`${styles.stateIcon} ${styles.stateAccent}`}>
          <Icon icon={CheckIcon} size="lg" />
        </span>
        <div className={styles.stateTitle}>
          {txids.length > 1 ? t("sendscreen.sent-many", { n: txids.length }) : t("sendscreen.sent-one")}
        </div>
        <div className={styles.stateText}>{t("sendscreen.sent-to", { amount: zec(sent.total), who: sent.who })}</div>
        <TxidList
          txids={txids}
          onOpen={canExplore ? openTxid : undefined}
          status={<StatusPill tone="accent">{t("history.confirmed")}</StatusPill>}
        />
      </div>
    );
    footer = (
      <>
        <Button variant="quiet" onClick={closeModal}>
          {t("sendscreen.done")}
        </Button>
        <Button variant="primary" onClick={toHistory}>
          {t("sendscreen.view-in-history")}
        </Button>
      </>
    );
  } else {
    const pair: boolean = view.rows.length > 1 || sent.count > 1;
    const two = (key: string): string => (pair ? `${key}-two` : key);
    const failTitle: string = view.partial
      ? t(`send.fail-${view.stage}-title-2`)
      : view.stage === "expired" && pair
        ? t("send.fail-expired-title-two")
        : t(`send.fail-${view.stage}-title`);
    // Through NYM, or straight to the server: the words name the route taken.
    const failBodyKey: string =
      view.stage === "expired"
        ? expiredInPool(reached)
          ? "send.fail-expired-pool-body"
          : sent.nymOn
            ? "send.fail-expired-nym-body"
            : "sendscreen.fail-expired-server-body"
        : view.stage === "send" && !sent.nymOn
          ? "sendscreen.fail-send-server-body"
          : `send.fail-${view.stage}-body`;
    const failBody: string = view.partial
      ? t("send.fail-partial-body", { currency })
      : t(two(failBodyKey), { currency });
    const error: string = phase.kind === "failed" ? phase.error : "";
    body = (
      <div className={styles.state}>
        <span className={`${styles.stateIcon} ${styles.stateDanger}`}>
          <Icon icon={TriangleAlertIcon} size="lg" />
        </span>
        <div className={styles.stateTitle}>{failTitle}</div>
        <div className={styles.stateText}>{failBody}</div>
        {!!error && <div className={`${styles.dangerNote} ${styles.mono}`}>{error}</div>}
        {view.rows.length > 0 && (
          <TxidList txids={view.rows.map((r) => r.txid)} onOpen={canExplore ? openTxid : undefined} />
        )}
      </div>
    );
    footer = (
      <>
        {view.rows.length > 0 && (
          <Button variant="quiet" onClick={toHistory}>
            {t("sendscreen.view-in-history")}
          </Button>
        )}
        <Button variant="primary" onClick={closeModal}>
          {t("sendscreen.back-to-send")}
        </Button>
      </>
    );
  }

  return (
    <Modal
      isOpen={modalIsOpen}
      onClose={closeModal}
      title={title}
      label={t("send.title")}
      footer={footer}
      dismissible={dismissible}
    >
      {body}
    </Modal>
  );
};

/** A privacy level as its badge; a verdict not reached yet, or not reachable, as plain text. */
const PrivacyBadge: React.FC<{ level: string }> = ({ level }) => {
  const { t } = useI18n();
  const look = PRIVACY_LOOK[level];
  return look ? <Badge tone={look.tone}>{t(look.key)}</Badge> : <>{level}</>;
};

type RecipientSummaryProps = {
  toaddr: ToAddrClass;
  index: number;
  /** The contact it is filed under, or the ZNS name it was reached by. */
  name?: string;
  /** Each recipient's own level, in a batch only: the transaction's is stated under them all. */
  privacyLevel?: string;
  currency: string;
  fiat: string;
  /** What looking the recipient's ZNS name up again found, if it was one. */
  znsCheck?: ZnsCheckType;
};

const RecipientSummary: React.FC<RecipientSummaryProps> = ({
  toaddr,
  index,
  name,
  privacyLevel,
  currency,
  fiat,
  znsCheck,
}) => {
  const { t } = useI18n();
  // One press reveals the whole address and copies it, the gesture the
  // transfer detail and the address book already use.
  const [expandAddress, setExpandAddress] = useState<boolean>(false);
  const { copy } = useCopy();
  const requestLine: string = [toaddr.label, toaddr.message].filter(Boolean).join(" / ");
  const memoText: string = `${toaddr.memo ?? ""}${toaddr.memoReplyTo ?? ""}`;
  const { currentWallet, addressBook } = useContext(ContextApp);
  const chain: ServerChainNameEnum = currentWallet?.chain_name ?? ServerChainNameEnum.mainChainName;
  const kind = useAddressKind(toaddr.to, chain);
  const foundName: string = useFoundName(toaddr.znsAlias ? "" : toaddr.to, chain);
  const profileName: string = toaddr.znsAlias || znsContactFor(toaddr, addressBook, chain)?.znsAlias || foundName;
  const shownName: string | undefined = name || foundName || undefined;

  return (
    <div>
      <div className={styles.recipient}>
        {shownName ? <Avatar tone={2} name={shownName} /> : <span className={styles.numberMark}>{index + 1}</span>}
        <div className={styles.recipientMain}>
          <div className={styles.recipientName}>{shownName || t("sendscreen.recipient-n", { n: index + 1 })}</div>
          {!!requestLine && <div className={styles.recipientLine}>{requestLine}</div>}
          {!!kind && <div className={styles.recipientLine}>{t(`addressbook.type-${kind}`)}</div>}
          <button
            type="button"
            className={styles.address}
            aria-label="Copy address"
            title={toaddr.to}
            onClick={() => {
              copy(toaddr.to, t("history.addresscopied"));
              setExpandAddress(true);
            }}
          >
            {expandAddress ? toaddr.to : Utils.trimToSmall(toaddr.to, 10)}
          </button>
          {!!memoText && (
            <div className={styles.memo} title={memoText}>
              <Icon icon={MailIcon} size="sm" />
              <span>{memoText}</span>
            </div>
          )}
        </div>
        <div className={styles.recipientAmount}>
          <div className={styles.amount}>
            {Utils.maxPrecisionTrimmed(toaddr.amount)} {currency}
          </div>
          {!!fiat && <div className={styles.valueSub}>{fiat}</div>}
          {privacyLevel !== undefined && <PrivacyBadge level={privacyLevel} />}
        </div>
      </div>

      {!!profileName && <RecipientProfile name={profileName} address={toaddr.to} className={styles.recipientProfile} />}
      <RecipientCheck address={toaddr.to} className={styles.recipientProfile} />

      {znsCheck?.kind === "changed" && (
        <div className={styles.znsDiff}>
          <div className={styles.znsDiffTitle}>
            <Icon icon={TriangleAlertIcon} size="sm" />
            <span>{t("send.zns-changed-title", { name: znsCheck.alias })}</span>
          </div>
          <div className={styles.znsDiffRow}>
            <span>{t("sendscreen.zns-saved")}</span>
            <span className={`${styles.mono} ${styles.znsOld}`}>{Utils.trimToSmall(znsCheck.previous, 9)}</span>
          </div>
          <div className={styles.znsDiffRow}>
            <span>{t("sendscreen.zns-now")}</span>
            <span className={`${styles.mono} ${styles.znsNew}`}>{Utils.trimToSmall(toaddr.to, 9)}</span>
          </div>
          <div className={styles.znsDiffNote}>{t("sendscreen.zns-changed-note", { name: name ?? znsCheck.alias })}</div>
        </div>
      )}
      {znsCheck?.kind === "unchecked" && (
        <div className={styles.recipientLine}>{t("send.zns-unchecked", { name: znsCheck.alias })}</div>
      )}
    </div>
  );
};

type TxidListProps = {
  txids: string[];
  /** Opens a txid in the block explorer; absent on regtest. */
  onOpen?: (txid: string) => void;
  status?: React.ReactNode;
};

/** The transactions a send made, each copied by a press and opened in the explorer. */
export const TxidList: React.FC<TxidListProps> = ({ txids, onOpen, status }) => {
  const { t } = useI18n();
  const { copied, copy } = useCopy(1500);
  const [copiedId, setCopiedId] = useState<string>("");
  return (
    <div className={styles.txids}>
      <DetailList>
        {txids.map((txid: string, i: number) => (
          <DetailRow
            key={txid}
            label={txids.length > 1 ? `TXID #${i + 1}` : "TXID"}
            mono
            value={
              <span className={styles.txidValue}>
                <button
                  type="button"
                  className={styles.copyInline}
                  aria-label={t("sendscreen.copy-txid")}
                  onClick={() => {
                    copy(txid, t("history.txcopied"));
                    setCopiedId(txid);
                  }}
                >
                  {Utils.trimToSmall(txid, 8)}
                  <Icon icon={copied && copiedId === txid ? CheckIcon : CopyIcon} size="sm" />
                </button>
                {onOpen && (
                  <IconButton
                    icon={SquareArrowOutUpRightIcon}
                    label={t("sendscreen.open-explorer")}
                    onClick={() => onOpen(txid)}
                  />
                )}
              </span>
            }
          />
        ))}
        {status && <DetailRow label={t("sendscreen.status")} value={status} />}
      </DetailList>
    </div>
  );
};

export default SendConfirmModal;
