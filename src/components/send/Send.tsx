import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import styles from "./Send.module.css";
import {
  AddressKindEnum,
  ToAddrClass,
  SendPageStateClass,
  ValueTransferClass,
  ServerChainNameEnum,
  ValueTransferStatusEnum,
  TotalBalanceClass,
} from "../appstate";
import { MAX_RECIPIENTS } from "../appstate/classes/SendPageStateClass";
import Utils from "../../utils/utils";
import { namesRecipient } from "./recheckZnsContacts";
import { describeSendRoute } from "../../rpc/components/mixnetPresenter";
import { parseZcashURITargets, ZcashURITarget } from "../../utils/uris";
import SendManyJsonType from "./components/SendManyJSONType";
import ToAddrBox from "./components/ToAddrBox";
import { PrivacyBadge, usePrivacyLevels, worstPrivacyLevel } from "./privacyLevel";
import SendConfirmModal from "./components/SendConfirmModal";
import { rowCarriesSomething, toZats, useSendFlow, ZATS_PER_ZEC } from "./useSendFlow";
import RecipientStatusType from "./components/RecipientStatusType";
import { ContextApp } from "../../context/ContextAppState";

import { useShieldState } from "../shieldBalance/ShieldBalance";
import { recipientsToSendManyJSON } from "./components/getSendManyJSON";
import { ArrowRightIcon, ChevronDownIcon, ChevronUpIcon, PlusIcon, RouteIcon } from "lucide-react";
import Icon from "../ui/Icon";
import Screen from "../ui/Screen";
import { Card } from "../ui/Card";
import Button from "../ui/Button";
import { Badge } from "../ui/Badge";
import InfoTip from "../ui/InfoTip";
import AlertBanner from "../ui/AlertBanner";
import { useI18n } from "../../i18n/i18n";
import { useDiscreet } from "../common/useDiscreet";
import { onChain } from "../addressBook/onChain";

// ZIP 317's marginal fee: the most one more output can add to a transaction's
// fee. "Max" on a row leaves this much room for each of the other rows'
// outputs. An upper bound, so the figure errs toward a little left over rather
// than toward a batch that cannot be paid.
const MARGINAL_FEE_ZATS: number = 5_000;

type SendProps = {
  sendTransaction: (sendJson: SendManyJsonType[]) => Promise<string>;
  setSendPageState: (sendPageState: SendPageStateClass) => void;
  /** Files the recipient under a name, without leaving the screen. */
  addAddressBookEntry: (
    label: string,
    address: string,
    chain: ServerChainNameEnum,
    swapChain?: string,
    znsAlias?: string,
  ) => void;
  /** Moves the contacts saved from a ZNS name to where the name points now. */
  followZnsAlias: (chain: ServerChainNameEnum, alias: string, address: string) => void;
};

const Send: React.FC<SendProps> = ({ sendTransaction, setSendPageState, addAddressBookEntry, followZnsAlias }) => {
  const context = useContext(ContextApp);
  const {
    addressesUnified,
    sendPageState,
    info,
    totalBalance,
    readOnly,
    fetchError,
    valueTransfers,
    currentWallet,
    addressBook,
    openConfirmModal,
    fiat,
    mixnetView,
  } = context;

  const { t } = useI18n();
  const { hide } = useDiscreet();
  const shield = useShieldState();

  const [privacyOpen, setPrivacyOpen] = useState<boolean>(false);
  const [tooltip, setTooltip] = useState<string>("");

  // Each row's own verdict, keyed by the row's id.
  const [rowStatuses, setRowStatuses] = useState<{ [id: number]: RecipientStatusType }>({});
  // The row being edited. The others fold to one line.
  const [activeId, setActiveId] = useState<number | null>(null);

  const rows: ToAddrClass[] = sendPageState.toaddrs;

  const replaceRows = (toaddrs: ToAddrClass[]) => {
    const newState = new SendPageStateClass();
    newState.toaddrs = toaddrs.length > 0 ? toaddrs : [new ToAddrClass()];
    setSendPageState(newState);
  };

  const flow = useSendFlow({ rows, rowStatuses, replaceRows, sendTransaction, followZnsAlias });
  const {
    serverChainName,
    totalAmountAvailable,
    sendFee,
    totalAmount,
    totalWithFee,
    quotable,
    priced,
    pricing,
    canReview,
    batchError,
    checkingNames,
    modalIsOpen,
    openModal,
  } = flow;
  // Another row while one has no address would only add an empty recipient.
  // Everything else a row can be missing — an amount, a memo, an amount that
  // does not parse — belongs to that row, shows in red on it, and does not stop
  // the batch from growing.
  const everyRowAddressed: boolean = rows.every((r: ToAddrClass) => !!r.to.trim());

  useEffect(() => {
    let _tooltip: string = "";
    // set somePending as well here when I know there is something new in ValueTransfers
    const pending: number =
      valueTransfers.length > 0
        ? valueTransfers
            .filter((vt: ValueTransferClass) => vt.status !== ValueTransferStatusEnum.failed)
            .filter((vt: ValueTransferClass) => vt.confirmations >= 0 && vt.confirmations < 3).length
        : 0;
    // If there are unverified funds, then show a tooltip
    const unconfirmed: number = TotalBalanceClass.total(totalBalance) - TotalBalanceClass.confirmedTotal(totalBalance);
    const { bigPart, smallPart }: { bigPart: string; smallPart: string } =
      Utils.splitZecAmountIntoBigSmall(unconfirmed);

    if (unconfirmed > 0) {
      _tooltip = `Waiting for confirmation of ZEC ${bigPart + smallPart} with 3 block (approx 5 minutes)`;
    }
    if (unconfirmed === 0 && pending > 0) {
      _tooltip = `Waiting for confirmation with 3 block (approx 5 minutes)`;
    }
    setTooltip(_tooltip);
  }, [addressesUnified, totalBalance, valueTransfers]);

  // A row that appears takes the focus: the one just added, or the last of the
  // several a payment request brought in.
  const previousRowCount = useRef<number>(rows.length);
  useEffect(() => {
    if (rows.length > previousRowCount.current) {
      setActiveId(rows[rows.length - 1].id);
    }
    previousRowCount.current = rows.length;
  }, [rows]);
  const activeRowId: number = rows.some((r: ToAddrClass) => r.id === activeId)
    ? (activeId as number)
    : rows[rows.length - 1].id;

  const setRowStatus = useCallback((id: number, status: RecipientStatusType) => {
    setRowStatuses((previous: { [id: number]: RecipientStatusType }) => {
      const current: RecipientStatusType | undefined = previous[id];
      if (
        current &&
        current.valid === status.valid &&
        current.addressKind === status.addressKind &&
        current.publicReceiver === status.publicReceiver
      ) {
        return previous;
      }
      return { ...previous, [id]: status };
    });
  }, []);

  // Rows are changed in place and the list handed back as a new state, the way
  // the single recipient always was: the card holds the same object, and reads
  // the new values off it.
  const updateRow = (id: number, change: (toaddr: ToAddrClass) => void) => {
    const toAddr: ToAddrClass | undefined = sendPageState.toaddrs.find((t: ToAddrClass) => t.id === id);
    if (!toAddr) return;
    change(toAddr);
    replaceRows(sendPageState.toaddrs.slice());
  };

  // A payment request pasted into a row fills that row with its first
  // recipient and adds the rest straight after it, in the request's order.
  const fillFromTargets = (id: number, targets: ZcashURITarget[]) => {
    const toaddrs: ToAddrClass[] = [];
    sendPageState.toaddrs.forEach((t: ToAddrClass) => {
      if (t.id !== id) {
        toaddrs.push(t);
        return;
      }
      targets.forEach((target: ZcashURITarget, i: number) => {
        const row: ToAddrClass = i === 0 ? t : new ToAddrClass();
        row.to = target.address ?? "";
        row.amount = target.amount ?? 0;
        row.memo = target.memoString ?? "";
        row.label = target.label ?? "";
        row.message = target.message ?? "";
        row.znsAlias = "";
        toaddrs.push(row);
      });
    });
    replaceRows(toaddrs);
  };

  const clearToAddrs = () => {
    setSendPageState(new SendPageStateClass());
    setRowStatuses({});
    flow.resetQuote();
  };

  // Clearing one recipient loses one line of typing. Clearing a batch loses
  // all of it, so that asks first.
  const requestClear = () => {
    const filled: number = rows.filter(ToAddrClass.hasContent).length;
    if (filled < 2) {
      clearToAddrs();
      return;
    }
    openConfirmModal(t("sendscreen.clear-title"), t("sendscreen.clear-body", { n: filled }), clearToAddrs, undefined, {
      label: t("sendscreen.clear"),
      danger: true,
    });
  };

  // Set when a recipient is added, so the screen scrolls down to it once drawn.
  const scrollToNewRow = useRef<boolean>(false);
  const listEndRef = useRef<HTMLButtonElement>(null);
  const addRecipient = () => {
    scrollToNewRow.current = true;
    replaceRows([...sendPageState.toaddrs, new ToAddrClass()]);
  };
  useEffect(() => {
    if (!scrollToNewRow.current) return;
    scrollToNewRow.current = false;
    listEndRef.current?.scrollIntoView?.({ block: "nearest" });
  }, [rows.length]);

  const removeRecipient = (id: number) => {
    replaceRows(sendPageState.toaddrs.filter((t: ToAddrClass) => t.id !== id));
  };

  // Removing a recipient loses what was written into it, so that asks first.
  // An empty one has nothing to lose and goes straight away.
  const requestRemove = (toaddr: ToAddrClass, index: number) => {
    if (!ToAddrClass.hasContent(toaddr)) {
      removeRecipient(toaddr.id);
      return;
    }
    // The contact's name as the row shows it; the alias only for a recipient
    // the book does not know.
    const contact = addressBook.find(
      (ab) => onChain(ab, serverChainName) && namesRecipient(ab, toaddr.to, toaddr.znsAlias),
    );
    const who: string = toaddr.to ? ` (${contact?.label || toaddr.znsAlias || Utils.trimToSmall(toaddr.to, 5)})` : "";
    openConfirmModal(
      t("sendscreen.remove-title"),
      t("sendscreen.remove-body", { n: index + 1, who }),
      () => removeRecipient(toaddr.id),
      undefined,
      { label: t("sendscreen.remove"), danger: true },
    );
  };

  const updateToField = async (id: number, address: string | null, amount: string | null, memo: string | null) => {
    const toAddr: ToAddrClass | undefined = sendPageState.toaddrs.find((t: ToAddrClass) => t.id === id);
    if (!toAddr) return;
    if (address !== null) {
      // First, check if this is a URI
      const parsedUri: string | ZcashURITarget[] = await parseZcashURITargets(
        address.replace(/ /g, ""),
        serverChainName,
      );
      if (typeof parsedUri === "string") {
        const previous: string = toAddr.to;
        if (!parsedUri || parsedUri.toLowerCase().startsWith("error")) {
          // with error leave the same value
          toAddr.to = address.replace(/ /g, ""); // Remove spaces
        } else {
          // if it is string with no error, it is an address
          toAddr.to = parsedUri;
        }
        // A request's name and message described the address it came with.
        if (toAddr.to !== previous) {
          toAddr.label = "";
          toAddr.message = "";
        }
      } else {
        fillFromTargets(id, parsedUri);
        return;
      }
    }

    if (amount !== null) {
      // Check to see the new amount if valid
      const newAmount: number = amount === "" ? 0 : parseFloat(amount);
      if (newAmount < 0 || newAmount > 21 * 10 ** 6) {
        return;
      }
      toAddr.amount = newAmount;
    }

    if (memo !== null) {
      toAddr.memo = memo;
    }

    replaceRows(sendPageState.toaddrs.slice());
  };

  const updateZnsAlias = (id: number, znsAlias: string) => {
    updateRow(id, (toAddr: ToAddrClass) => {
      toAddr.znsAlias = znsAlias;
    });
  };

  const setMaxAmount = (id: number, total: number) => {
    updateRow(id, (toAddr: ToAddrClass) => {
      toAddr.amount = Number(Utils.maxPrecisionTrimmed(total < 0 ? 0 : total));
    });
  };

  // What is left for one row: the spendable figure, less every other row's
  // amount, less room for the outputs those rows add to the fee.
  const maxForRow = (id: number): number => {
    const others: ToAddrClass[] = rows.filter((r: ToAddrClass) => r.id !== id);
    const othersZats: number = others.reduce((sum: number, r: ToAddrClass) => sum + toZats(r.amount), 0);
    const otherOutputs: number = recipientsToSendManyJSON(others.filter((r: ToAddrClass) => !!r.to)).length;
    const remainder: number = toZats(totalAmountAvailable) - othersZats - MARGINAL_FEE_ZATS * otherOutputs;
    return Math.max(0, remainder) / ZATS_PER_ZEC;
  };

  const duplicateOfIndex = (index: number): number | undefined => {
    const to: string = rows[index].to;
    if (!to) return undefined;
    const earlier: number = rows.findIndex((r: ToAddrClass) => r.to === to);
    return earlier < index ? earlier : undefined;
  };

  // Shielded outputs are encrypted, so an observer cannot tell who they pay or
  // how many there are. Transparent ones are public, and sharing a transaction
  // ties them to each other for anyone reading the chain.
  const transparentRecipients: number = rows.filter((r: ToAddrClass) => {
    const kind: AddressKindEnum | undefined = rowStatuses[r.id]?.addressKind;
    return kind === AddressKindEnum.transparent || kind === AddressKindEnum.tex || !!rowStatuses[r.id]?.publicReceiver;
  }).length;
  const shieldedRecipients: number =
    rows.filter((r: ToAddrClass) => rowStatuses[r.id]?.addressKind !== undefined).length - transparentRecipients;
  const mixedPrivacy: boolean = transparentRecipients > 0 && shieldedRecipients > 0;

  // The recipients carrying nothing, numbered as the rows are: once everything
  // else is ready they are why Send stays disabled. Only in a batch, where a
  // folded row cannot say it and the open one can scroll out of view; a single
  // recipient says it beside its own amount, and the footer repeating it was
  // one warning shown twice.
  const emptyRecipients: number[] = rows
    .map((r: ToAddrClass, i: number) => (rowCarriesSomething(r) ? 0 : i + 1))
    .filter((n: number) => n > 0);
  let emptyRecipientsHint: string = "";
  if (quotable && rows.length > 1 && emptyRecipients.length > 0) {
    if (emptyRecipients.length === 1) {
      emptyRecipientsHint = t("sendscreen.empty-one", { n: emptyRecipients[0] });
    } else {
      const last = emptyRecipients[emptyRecipients.length - 1];
      emptyRecipientsHint = t("sendscreen.empty-many", { list: emptyRecipients.slice(0, -1).join(", "), last });
    }
  }

  // The confirm modal's verdict, here before the review: which pool pays decides what a shielded send reveals.
  const knownRows: ToAddrClass[] = useMemo(
    () => rows.filter((r: ToAddrClass) => rowStatuses[r.id]?.addressKind !== undefined),
    [rows, rowStatuses],
  );
  const privacyLevels: string[] = usePrivacyLevels(knownRows, priced ? totalWithFee : totalAmount, totalBalance);
  const privacyLevel: string | undefined =
    knownRows.length > 0 && privacyLevels.length === knownRows.length ? worstPrivacyLevel(privacyLevels) : undefined;
  const levelKnown: boolean = privacyLevel !== undefined && privacyLevel !== "-";
  const nymTag = mixnetView.statusKey === "mixnet.status.ready" && <Badge tone="nym">{t("sendscreen.nym-tag")}</Badge>;

  if (readOnly) {
    return (
      <Screen title={t("send.title")}>
        <Card>{t("sendscreen.watch-only")}</Card>
      </Screen>
    );
  }

  const zec = (amount: number): string => `${Utils.maxPrecisionTrimmed(amount)} ${info.currencyName}`;
  const fiatOf = (amount: number): string | null =>
    info.currencyName === "ZEC" && fiat.price > 0 && amount > 0 ? `≈ ${Utils.getZecToFiatString(fiat, amount)}` : null;

  // Any recipient whose address is known decides how private the send is.
  const anyKnownAddress: boolean = rows.some((r: ToAddrClass) => rowStatuses[r.id]?.addressKind !== undefined);
  const showClear: boolean = rows.length > 1 || rows.some(ToAddrClass.hasContent);

  // Over Nym, direct for this session, or waiting for the mixnet.
  const routeClass: string =
    mixnetView.statusKey === "mixnet.status.ready"
      ? styles.routeNym
      : mixnetView.statusKey === "mixnet.status.off"
        ? styles.routeDirect
        : styles.routeWait;
  const nymOn: boolean = mixnetView.statusKey !== "mixnet.status.off";
  const fromFiat: string | null = fiatOf(totalAmountAvailable);

  return (
    <Screen title={t("send.title")}>
      <SendConfirmModal
        sendPageState={sendPageState}
        totalBalance={totalBalance}
        info={info}
        sendTransaction={flow.sendAndFollowNames}
        closeModal={flow.closeModal}
        znsChecks={flow.znsChecks}
        goneNames={flow.goneNames}
        newOwnerNames={flow.newOwnerNames}
        badAddressNames={flow.badAddressNames}
        modalIsOpen={modalIsOpen}
        clearToAddrs={clearToAddrs}
        sendFee={sendFee}
        currencyName={info.currencyName}
      />

      {!!fetchError && !!fetchError.error && (
        <AlertBanner tone="danger">{fetchError.command + ": " + fetchError.error}</AlertBanner>
      )}

      <div className={styles.layout}>
        <div className={styles.recipients}>
          {rows.map((toaddr: ToAddrClass, index: number) => (
            <ToAddrBox
              key={toaddr.id}
              toaddr={toaddr}
              index={index}
              total={rows.length}
              collapsed={rows.length > 1 && toaddr.id !== activeRowId}
              onExpand={() => setActiveId(toaddr.id)}
              onRemove={rows.length > 1 ? () => requestRemove(toaddr, index) : undefined}
              duplicateOfIndex={duplicateOfIndex(index)}
              fiat={fiat}
              // An amount typed in USD follows the price only until the send is being confirmed.
              amountFrozen={modalIsOpen}
              updateToField={(address, amount, memo) => updateToField(toaddr.id, address, amount, memo)}
              updateZnsAlias={(znsAlias) => updateZnsAlias(toaddr.id, znsAlias)}
              fromAmount={totalAmountAvailable}
              maxAmount={maxForRow(toaddr.id)}
              setMaxAmount={(total) => setMaxAmount(toaddr.id, total)}
              fee={priced ? sendFee : 0}
              onStatusChange={(status) => setRowStatus(toaddr.id, status)}
              serverChainName={serverChainName}
              block={info.latestBlock >= info.walletHeight ? info.latestBlock : info.walletHeight}
              currencyName={info.currencyName}
              addAddressBookEntry={addAddressBookEntry}
            />
          ))}

          <button
            ref={listEndRef}
            type="button"
            className={styles.addRecipient}
            disabled={rows.length >= MAX_RECIPIENTS || !everyRowAddressed}
            title={
              rows.length >= MAX_RECIPIENTS
                ? t("sendscreen.up-to", { max: MAX_RECIPIENTS })
                : everyRowAddressed
                  ? undefined
                  : t("sendscreen.add-first")
            }
            onClick={addRecipient}
          >
            <Icon icon={PlusIcon} size="md" />
            {t("sendscreen.add-recipient")}
            <span className={styles.addCount}>
              {rows.length}/{MAX_RECIPIENTS}
            </span>
          </button>
        </div>

        <div className={styles.side}>
          <Card as="div" className={styles.summary}>
            <div className={styles.summaryHead}>
              <div className={styles.summaryTitle}>{t("sendscreen.available-to-send")}</div>
              <span className={styles.fromName}>{currentWallet?.alias}</span>
            </div>

            <div className={styles.from}>
              <div className={styles.fromAmount}>
                <span data-testid="send-spendable">
                  {hide(Utils.maxPrecisionTrimmed(totalAmountAvailable))}{" "}
                  <span className={styles.fromUnit}>{info.currencyName}</span>
                </span>
                {!!tooltip && <InfoTip label={t("dashboard.pending")}>{tooltip}</InfoTip>}
              </div>
              <div className={styles.fromSub}>
                {fromFiat ? `${fromFiat} · ${t("sendscreen.spendable-shielded")}` : t("sendscreen.spendable-shielded")}
              </div>
            </div>

            {/* Transparent funds cannot be paid out from here: they are shielded
              into this same wallet first. */}
            {shield.worthQuoting && (
              <div className={styles.noteWarn}>
                {t("sendscreen.transparent-note", { amount: zec(shield.confirmedTransparent) })}{" "}
                <button
                  type="button"
                  className={styles.noteAction}
                  disabled={!shield.canShield}
                  title={shield.priced ? t("dashboard.shield-fee", { fee: zec(shield.shieldFee) }) : undefined}
                  onClick={shield.handleShieldButton}
                >
                  {t("sendscreen.shield-it")}
                </button>
                {!shield.canShield && <div>{shield.heldBack}</div>}
              </div>
            )}
          </Card>

          <Card as="div" className={styles.summary}>
            <div className={`${styles.summaryHead} ${styles.summaryHeadRule}`}>
              <div className={styles.summaryTitle}>{t("sendscreen.summary")}</div>
              {showClear && (
                <Button variant="quiet" size="small" onClick={requestClear}>
                  {t("sendscreen.clear")}
                </Button>
              )}
            </div>

            <div className={styles.rows}>
              <div className={styles.row}>
                <span className={styles.rowKey}>
                  {rows.length === 1
                    ? t("sendscreen.recipients-one")
                    : t("sendscreen.recipients-many", { n: rows.length })}
                </span>
                <span className={styles.rowValue}>
                  {zec(totalAmount)}
                  {!!fiatOf(totalAmount) && <span className={styles.rowSub}>{fiatOf(totalAmount)}</span>}
                </span>
              </div>
              <div className={styles.row}>
                <span className={styles.rowKey}>{t("send.network-fee")}</span>
                <span className={styles.rowValue} data-testid="send-fee">
                  {priced ? (
                    zec(sendFee)
                  ) : pricing ? (
                    <span className={styles.feeSkeleton} aria-label={t("sendscreen.calculating-fee")} />
                  ) : (
                    "—"
                  )}
                </span>
              </div>
              {anyKnownAddress && mixedPrivacy ? (
                <div className={styles.privacy}>
                  <button
                    type="button"
                    className={`${styles.row} ${styles.privacyToggle}`}
                    aria-expanded={privacyOpen}
                    onClick={() => setPrivacyOpen(!privacyOpen)}
                  >
                    <span className={styles.rowKey}>{t("sendscreen.privacy")}</span>
                    <span className={styles.privacyValue}>
                      <Badge tone="transparent">{t("sendscreen.privacy-mixed", { n: transparentRecipients })}</Badge>
                      {nymTag}
                      <Icon icon={privacyOpen ? ChevronUpIcon : ChevronDownIcon} size="sm" />
                    </span>
                  </button>
                  {privacyOpen && (
                    <div className={styles.privacyDetails}>
                      <div className={styles.privacyLine}>
                        <span className={styles.privacyShielded}>
                          {shieldedRecipients === 1
                            ? t("sendscreen.privacy-shielded-one")
                            : t("sendscreen.privacy-shielded", { n: shieldedRecipients })}
                        </span>
                        <span>{t("sendscreen.privacy-shielded-sub")}</span>
                      </div>
                      <div className={styles.privacyLine}>
                        <span className={styles.privacyTransparent}>
                          {transparentRecipients === 1
                            ? t("sendscreen.privacy-transparent-one")
                            : t("sendscreen.privacy-transparent", { n: transparentRecipients })}
                        </span>
                        <span>{t("sendscreen.privacy-transparent-sub")}</span>
                      </div>
                      <p className={styles.privacyNote}>{t("sendscreen.privacy-mixed-note")}</p>
                    </div>
                  )}
                </div>
              ) : (
                anyKnownAddress && (
                  <div className={styles.row}>
                    <span className={styles.rowKey}>{t("sendscreen.privacy")}</span>
                    <span className={styles.privacyValue}>
                      {levelKnown ? (
                        <PrivacyBadge level={privacyLevel ?? "-"} />
                      ) : transparentRecipients > 0 ? (
                        <Badge tone="transparent">{t("sendscreen.public-recipient")}</Badge>
                      ) : (
                        <Badge tone="accent">{t("sendscreen.fully-shielded")}</Badge>
                      )}
                      {nymTag}
                    </span>
                  </div>
                )
              )}
              <div className={`${styles.row} ${styles.rowTotal}`}>
                <span className={styles.rowKey}>{t("send.total")}</span>
                <span className={styles.rowValue}>
                  {priced ? zec(totalWithFee) : `— ${info.currencyName}`}
                  {priced && !!fiatOf(totalWithFee) && <span className={styles.rowSub}>{fiatOf(totalWithFee)}</span>}
                </span>
              </div>
            </div>

            {!mixedPrivacy && (privacyLevel === "Amount Revealed" || privacyLevel === "Deshielded") && (
              <div className={styles.noteWarn} data-testid="send-privacy-note">
                {privacyLevel === "Amount Revealed"
                  ? t("sendscreen.privacy-turnstile-note")
                  : t("sendscreen.privacy-deshielded-note")}
              </div>
            )}

            {/* Always shown: only two of its four states are a problem, and the
              other two are just the route the send will take. */}
            <div className={`${styles.route} ${routeClass}`}>
              <Icon icon={RouteIcon} size="sm" />
              <span>{describeSendRoute(mixnetView)}</span>
            </div>

            <Button
              variant={nymOn ? "nym" : "primary"}
              className={styles.reviewButton}
              disabled={!canReview}
              busy={checkingNames}
              onClick={openModal}
            >
              {checkingNames ? t("sendscreen.checking-names") : t("sendscreen.review-send")}
              {!checkingNames && <Icon icon={ArrowRightIcon} size="md" />}
            </Button>

            {/* What stops the batch as a whole, and what the batch says about
              itself. A row's own problem stays on the row. */}
            {(!!batchError || !!emptyRecipientsHint || transparentRecipients >= 2 || pricing || shield.anyPending) && (
              <div className={styles.reasons}>
                {!!batchError && <div className={styles.reasonErr}>{batchError}</div>}
                {!!emptyRecipientsHint && <div className={styles.reasonWarn}>{emptyRecipientsHint}</div>}
                {transparentRecipients >= 2 && (
                  <div className={styles.reasonWarn}>{t("sendscreen.linked", { n: transparentRecipients })}</div>
                )}
                {pricing && !batchError && <div>{t("sendscreen.calculating-fee")}</div>}
                {shield.anyPending && <div>{t("dashboard.pending-warning")}</div>}
              </div>
            )}
          </Card>
        </div>
      </div>
    </Screen>
  );
};

export default Send;
