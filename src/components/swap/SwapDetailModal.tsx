import { swapStatusKey } from "../history/transferText";
import { renderSwapText, type SwapTextType } from "../../swap";
import React, { useContext, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowDownIcon, ArrowUpIcon, SquareArrowOutUpRightIcon, Trash2Icon, UserPlusIcon } from "lucide-react";
import SaveContact from "../common/SaveContact";

import styles from "./SwapExecute.module.css";
import swapStyles from "./Swap.module.css";
import hstyles from "../history/History.module.css";
import { ServerChainNameEnum } from "../appstate";
import routes from "../../constants/routes.json";
import { ContextApp } from "../../context/ContextAppState";
import { useSwapService } from "../../context/ContextSwapService";
import { native, shell } from "../../electronBridge";
import { useI18n } from "../../i18n/i18n";
import { formatDateTime } from "../../utils/dates";
import { isOffline } from "../../utils/isOffline";
import {
  SwapDirectionEnum,
  buildChainAddressUrl,
  buildChainExplorerUrl,
  buildTrackerEntries,
  canRemoveSwap,
  settledFeesUsd,
  describeRealizedSlippage,
  describeSlippageTolerance,
  formatAmountForDisplay,
  isPrePaymentStatus,
  isRefunding,
  depositPhase,
  hasDepositEvidence as hasDepositEvidenceOf,
  isRealLegHash,
  isTerminalStatus,
  isThorchainFamily,
  lacksDelivery,
  SwapStatusEnum,
  providerLongLabel,
  shieldedPool,
  canonicalChainAddress,
  swapAddressOf,
} from "../../swap";
import type { SwapRecordType, TrackerEntryType } from "../../swap";
import { isEvmSourceChain, memoToHexCalldata, pendingDeshieldTxId, recordDeshieldTxId } from "../../swap";
import { hashRowsForRecord } from "../../swap/hashRowsForRecord";
import Utils from "../../utils/utils";
import { Modal } from "../ui/Modal";
import { DetailList, DetailRow } from "../ui/DetailList";
import { StatusPill } from "../ui/Badge";
import AlertBanner from "../ui/AlertBanner";
import Button from "../ui/Button";
import CopyInline from "../ui/CopyInline";
import IconButton from "../ui/IconButton";
import { shorten } from "../history/components/TransferRow";
import DepositSlip from "./DepositSlip";
import { feeRows as feeRowsOf } from "./feeRows";
import SwapRecordHero from "./SwapRecordHero";
import SwapProgress from "./SwapProgress";
import { chainDisplayName } from "./chainDisplayName";
import ProviderIcon from "./ProviderIcon";
import { custodyText } from "./SwapRoutes";

type SwapDetailModalProps = {
  record: SwapRecordType;
  /** Where this swap sits in the list History is showing, and how long it is. */
  index: number;
  length: number;
  /** Steps to the neighbouring row, whatever kind it turns out to be. */
  moveDetail: (delta: number) => void;
  modalIsOpen: boolean;
  closeModal: () => void;
  onRemove: (record: SwapRecordType) => void;
  /** Finishes a sale's deposit that stopped after its deshield. */
  resumeSwapDeposit?: (opReturnTxId?: string) => Promise<string[]>;
};

/**
 * The per-swap detail. The record is read from the live store on every
 * render, so a poller tick that advances the swap reaches an open view.
 * History owns the step, so the arrows can move onto a transfer.
 */
const SwapDetailModal: React.FC<SwapDetailModalProps> = ({
  record,
  index,
  length,
  moveDetail,
  modalIsOpen,
  closeModal,
  onRemove,
  resumeSwapDeposit,
}) => {
  const { t, language } = useI18n();
  const swapText = (text: SwapTextType): string => renderSwapText(text, t);
  const {
    currentWallet,
    blockExplorerMainnetTransaction,
    blockExplorerTestnetTransaction,
    blockExplorerMainnetTransactionCustom,
    blockExplorerTestnetTransactionCustom,
    openConfirmModal,
    setSwapTo,
    readOnly,
    fiat,
    addressBook,
    addAddressBookEntry,
  } = useContext(ContextApp);
  const [saveContactOpen, setSaveContactOpen] = useState<boolean>(false);
  /** The swap's address outside the wallet: where a sale went, or a purchase's refund. */
  const outside =
    record.direction === SwapDirectionEnum.Outbound
      ? { chain: record.receiveAsset.chain, address: record.destinationAddress }
      : { chain: record.sellAsset.chain, address: record.sourceAddress };
  const outsideAddress: string = outside.address ? canonicalChainAddress(outside.chain, outside.address) : "";
  const outsideSaved: boolean = (addressBook ?? []).some(
    (c) => (c.swapChain ?? "").toUpperCase() === outside.chain.toUpperCase() && c.address === outsideAddress,
  );
  const pastFiat = fiat.currency === "USD";
  const navigate = useNavigate();
  const swapService = useSwapService();
  const [feesOpen, setFeesOpen] = useState<boolean>(false);
  /** The explorers and the record of how the swap ran, folded away on each opening. */
  const [recordOpen, setRecordOpen] = useState<boolean>(false);
  const feeRows = feeRowsOf(record);
  /** The fees charged once the swap completed, in USD; empty before, where the quote's estimate shows. */
  const settledFees =
    pastFiat && record.status === SwapStatusEnum.Completed && record.settledCost
      ? Utils.getZecToUsdString(1, settledFeesUsd(record, record.settledCost))
      : "";

  // A finished swap is no longer polled, so it is asked about when shown.
  // Keyed on the record id: the arrows step without remounting this view.
  const shownRecordId = record.recordId;
  useEffect(() => {
    if (!modalIsOpen || !swapService) return;
    swapService
      .backfillFinishedRecord(shownRecordId)
      .catch((err) => console.log(`SwapDetailModal: backfill failed for ${shownRecordId}:`, err));
  }, [modalIsOpen, swapService, shownRecordId]);

  // The arrow keys step the list while a detail is open, as the buttons do.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "ArrowUp") moveDetail(-1);
      else if (event.key === "ArrowDown") moveDetail(1);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [moveDetail]);

  // An unpaid sale gets a sharper warning: it may yet be paid by hand.
  const confirmRemove = () => {
    closeModal();
    openConfirmModal(
      t("swap.detail-remove-title"),
      isPrePaymentStatus(record.status) ? t("swap.detail-remove-unpaid") : t("swap.detail-remove-paid"),
      () => onRemove(record),
      undefined,
      { label: t("swap.detail-remove"), danger: true },
    );
  };

  const mainnet = currentWallet?.chain_name === ServerChainNameEnum.mainChainName;
  const trackers: TrackerEntryType[] = useMemo(
    () =>
      buildTrackerEntries({
        record,
        zecChainName: currentWallet?.chain_name,
        zecBlockExplorer: mainnet ? blockExplorerMainnetTransaction : blockExplorerTestnetTransaction,
        zecBlockExplorerCustom: mainnet ? blockExplorerMainnetTransactionCustom : blockExplorerTestnetTransactionCustom,
      }),
    [
      record,
      currentWallet,
      mainnet,
      blockExplorerMainnetTransaction,
      blockExplorerTestnetTransaction,
      blockExplorerMainnetTransactionCustom,
      blockExplorerTestnetTransactionCustom,
    ],
  );

  /** The explorer for one transaction, or null where its chain has none we know of. */
  const explorerForHash = (row: { value: string; chain?: string }): string | null =>
    row.chain
      ? buildChainExplorerUrl({
          chain: row.chain,
          hash: row.value,
          zecChainName: currentWallet?.chain_name,
          zecBlockExplorer: mainnet ? blockExplorerMainnetTransaction : blockExplorerTestnetTransaction,
          zecBlockExplorerCustom: mainnet
            ? blockExplorerMainnetTransactionCustom
            : blockExplorerTestnetTransactionCustom,
        })
      : null;
  // A refund is reported in one place: its reason, its transaction and the link to it.
  const refundHash: string | undefined = isRealLegHash(record.refundInfo?.refundTxHash)
    ? (record.refundInfo?.refundTxHash as string)
    : undefined;
  const refundTracker: TrackerEntryType | undefined = trackers.find((tracker) => tracker.key === "refund-explorer");
  // Every transaction carries its own link; these two are about the swap itself.
  const routeTrackers: TrackerEntryType[] = trackers.filter(
    (tracker) => tracker.key === "swapkit" || tracker.key === "provider",
  );

  const isOutbound = record.direction === SwapDirectionEnum.Outbound;
  const sellSymbol = record.sellAsset.ticker ?? record.sellAsset.chain ?? record.sellAsset.symbol;
  const receiveSymbol = record.receiveAsset.ticker ?? record.receiveAsset.chain ?? record.receiveAsset.symbol;
  const memo = (record.providerData as { memo?: string } | undefined)?.memo;

  // Paid to a vault every user shares, so its address says nothing of this
  // swap, and not finding the payment is not to say it wasn't sent.
  const sharedVault = isThorchainFamily(record.provider);
  // A vault purchase's delivery shows in the plain view, so it is not listed again.
  const deliveryHash: string | undefined =
    !isOutbound && sharedVault && isRealLegHash(record.destinationTxHash)
      ? (record.destinationTxHash as string)
      : undefined;
  const uniqueHashRows = hashRowsForRecord(record).filter(
    (row) => row.value !== refundHash && row.value !== deliveryHash,
  );

  // A purchase that ran out of time with no payment seen: the provider gave
  // no verdict, Zingo stopped waiting.
  const notDetected =
    record.status === SwapStatusEnum.Expired && !isOutbound && !hasDepositEvidenceOf(record) && !record.failureReason;
  const endedBadlyReason =
    record.refundInfo?.refundReason ??
    record.failureReason ??
    (notDetected
      ? sharedVault
        ? t("swap.detail-not-found-vault")
        : t("swap.detail-not-detected-reason", { symbol: sellSymbol })
      : undefined);

  const toleranceText = describeSlippageTolerance(record.requestedSlippageBps, record.slippageToleranceBps);
  const slippageTolerance = toleranceText && swapText(toleranceText);
  const realizedText = describeRealizedSlippage(record.realizedSlippageBps);
  const realizedSlippage = realizedText && swapText(realizedText);

  // The status decides whether there is an ending to report; SwapKit often
  // gives a refund no reason.
  const endedBadly: boolean =
    record.status === SwapStatusEnum.Refunded ||
    record.status === SwapStatusEnum.Failed ||
    record.status === SwapStatusEnum.Expired ||
    !!endedBadlyReason;

  const removable = canRemoveSwap(record);

  const hasDepositEvidence = isRealLegHash(record.broadcast?.txId) || isRealLegHash(record.observedDepositTxHash);
  // A sale whose deposit stopped after its deshield: paying the slip from
  // elsewhere would pay twice.
  const deshieldTxId = isOutbound ? recordDeshieldTxId(record) : undefined;
  const awaitingDeposit = !isTerminalStatus(record.status) && !hasDepositEvidence && !deshieldTxId;
  const depositAddressUrl = buildChainAddressUrl(record.sellAsset.chain, record.depositAddress);
  // With no deposit seen on a vault, a purchase's trail starts at the address the user gave.
  const unfoundOnVault = sharedVault && !hasDepositEvidence;
  const sourceAddressUrl =
    unfoundOnVault && !isOutbound ? buildChainAddressUrl(record.sellAsset.chain, record.sourceAddress) : null;
  const completedWithoutDelivery = record.status === SwapStatusEnum.Completed && lacksDelivery(record);
  const done = record.status === SwapStatusEnum.Completed;
  /** A failed or expired swap moved nothing: its amounts are crossed out. */
  const struck = record.status === SwapStatusEnum.Failed || record.status === SwapStatusEnum.Expired;
  const deliveryUrl = deliveryHash ? explorerForHash({ value: deliveryHash, chain: record.receiveAsset.chain }) : null;
  const halfPaid = !isTerminalStatus(record.status) && !!deshieldTxId;
  /** On its way: told by the flight and its steps, as where it was started. */
  const inFlight = !isTerminalStatus(record.status) && !isRefunding(record) && !halfPaid;
  const depositDetailsRef = useRef<HTMLDetailsElement>(null);
  const openDepositDetails = () => {
    const details = depositDetailsRef.current;
    if (!details) return;
    details.open = true;
    details.scrollIntoView({ block: "nearest", behavior: "smooth" });
  };
  const opReturnTxId = record.broadcast?.opReturnTxId;
  // Finishable when the OP_RETURN transaction was built, which the wallet
  // keeps, or when the wallet still holds this deposit's proposal, in memory only.
  const [heldHere, setHeldHere] = useState<boolean>(false);
  useEffect(() => {
    setHeldHere(false);
    if (!modalIsOpen || !deshieldTxId || opReturnTxId) return;
    let live = true;
    native
      .pending_swap_deposit()
      .then((answer: string) => live && setHeldHere(pendingDeshieldTxId(answer) === deshieldTxId))
      .catch((err: unknown) => console.log(`SwapDetailModal: pending deposit check failed: ${err}`));
    return () => {
      live = false;
    };
  }, [modalIsOpen, deshieldTxId, opReturnTxId]);
  const finishable = halfPaid && !!resumeSwapDeposit && (!!opReturnTxId || heldHere);
  const [finishing, setFinishing] = useState<boolean>(false);
  const [finishError, setFinishError] = useState<string>("");

  /** Sends the vault payment of a half-paid sale; the main process asks for the device lock. */
  const finishDeposit = async () => {
    if (!resumeSwapDeposit || !deshieldTxId || !swapService) return;
    setFinishing(true);
    setFinishError("");
    try {
      const txIds = [deshieldTxId, ...(await resumeSwapDeposit(opReturnTxId))];
      await swapService.markBroadcasted({ recordId: record.recordId, txId: txIds[txIds.length - 1], allTxIds: txIds });
    } catch (error) {
      setFinishError(t("swap.detail-finish-failed", { error: `${error instanceof Error ? error.message : error}` }));
    } finally {
      setFinishing(false);
    }
  };

  /** The swap form filled in again: the same coin and address, with the amount when asked. */
  const swapAgain = (withAmount: boolean) => {
    const counterparty = isOutbound ? record.receiveAsset : record.sellAsset;
    setSwapTo({
      address: isOutbound ? record.destinationAddress : record.sourceAddress,
      swapChain: counterparty.chain,
      swapKitId: counterparty.swapKitId,
      direction: record.direction,
      ...(withAmount ? { amount: record.sellAmountHumanDecimal } : {}),
    });
    closeModal();
    navigate(routes.SWAP);
  };

  const viewLink = (url: string | null | undefined, label: string) =>
    url ? <IconButton icon={SquareArrowOutUpRightIcon} label={label} onClick={() => shell.openExternal(url)} /> : null;

  /** A hash or address that copies itself, with its explorer beside it when there is one. */
  const linkedValue = (value: string, copyLabel: string, url: string | null | undefined, viewLabel: string) => (
    <span className={hstyles.inlineActions}>
      <CopyInline value={value} display={shorten(value)} label={copyLabel} mono />
      {viewLink(url, viewLabel)}
    </span>
  );

  const statusText = t(swapStatusKey(record.status, isRefunding(record), record.depositSentAtMs !== undefined));
  const statusTone =
    done && !completedWithoutDelivery
      ? "accent"
      : struck || record.status === SwapStatusEnum.Refunded
        ? "danger"
        : "warning";
  const custody = custodyText(record.provider, t);
  const zecPool: string | undefined = isOutbound
    ? undefined
    : swapAddressOf(record)
      ? shieldedPool(record.provider)
      : t("pools.transparent-title");
  const totalFees: string = settledFees || `${formatAmountForDisplay(record.totalFeesInReceiveAsset)} ${receiveSymbol}`;
  const showFees = !!record.feesRaw?.length || !!settledFees;
  const swapMoreAddress = isOutbound ? record.destinationAddress : record.sourceAddress;

  return (
    <Modal
      isOpen={modalIsOpen}
      onClose={closeModal}
      label={t("swap.detail-title")}
      headStart={
        <div className={hstyles.nav}>
          <IconButton
            icon={ArrowUpIcon}
            label={t("history.previous")}
            disabled={index <= 0}
            onClick={() => moveDetail(-1)}
          />
          <IconButton
            icon={ArrowDownIcon}
            label={t("history.next")}
            disabled={index >= length - 1}
            onClick={() => moveDetail(1)}
          />
          <span className={hstyles.navCount}>{`${index + 1} / ${length}`}</span>
          <h2 className={styles.detailTitle}>{t("swap.detail-title")}</h2>
        </div>
      }
      footer={
        <>
          {removable && (
            <Button variant="dangerText" icon={Trash2Icon} className={styles.footStart} onClick={confirmRemove}>
              {t("swap.detail-remove")}
            </Button>
          )}
          <Button
            variant="quiet"
            icon={SquareArrowOutUpRightIcon}
            aria-expanded={recordOpen}
            onClick={() => setRecordOpen((open) => !open)}
          >
            {t("swap.detail-explorers")}
          </Button>
          {struck && !isOffline(currentWallet) && (
            <Button variant="secondary" onClick={() => swapAgain(true)}>
              {t("swap.detail-new-quote")}
            </Button>
          )}
          {!readOnly && !!outsideAddress && !outsideSaved && (
            <Button variant="secondary" icon={UserPlusIcon} onClick={() => setSaveContactOpen(true)}>
              {t("swap.save-contact")}
            </Button>
          )}
          {!readOnly && !isOffline(currentWallet) && !!swapMoreAddress && (
            <Button variant="secondary" onClick={() => swapAgain(false)}>
              {t("swap.detail-swap-more")}
            </Button>
          )}
          <Button variant="primary" onClick={closeModal}>
            {t("swap.close")}
          </Button>
        </>
      }
    >
      <div className={styles.stack}>
        {inFlight ? (
          <SwapProgress record={record} onReviewPayment={awaitingDeposit ? openDepositDetails : undefined} />
        ) : (
          <SwapRecordHero record={record} badge={<StatusPill tone={statusTone}>● {statusText}</StatusPill>} />
        )}

        {/* First when it applies: it is the only thing here the user can act on. */}
        {record.status === SwapStatusEnum.IncompleteDeposit && (
          <AlertBanner tone="warning" title={t("swap.detail-incomplete-title")}>
            {t("swap.detail-incomplete")}
          </AlertBanner>
        )}

        {halfPaid && (
          <AlertBanner
            tone="warning"
            title={t("swap.detail-halfway-title")}
            action={
              finishable && (
                <Button variant="primary" size="small" busy={finishing} onClick={finishDeposit}>
                  {t("swap.detail-finish")}
                </Button>
              )
            }
          >
            {finishable ? t("swap.detail-halfway-finishable") : t("swap.detail-halfway-stuck")}
          </AlertBanner>
        )}
        {!!finishError && <AlertBanner tone="danger">{finishError}</AlertBanner>}

        {awaitingDeposit && (
          <details
            ref={depositDetailsRef}
            className={styles.depositDetails}
            open={record.depositSentAtMs === undefined}
          >
            <summary className={hstyles.sectionTitle}>
              {isOutbound ? t("swap.detail-unpaid") : t("swap.detail-pay")}
            </summary>
            {/* A Maya or THORChain sale is followed by the hash of the payment,
                which only this wallet's own send gives the app. */}
            {!(isOutbound && sharedVault) && (
              <DepositSlip
                provider={record.provider}
                direction={record.direction}
                sellAsset={record.sellAsset}
                depositAddress={record.depositAddress}
                amountHumanDecimal={record.sellAmountHumanDecimal}
                memoText={memo}
              />
            )}
            {!isOutbound && swapService && (
              <PurchasePhase
                record={record}
                markSent={() => swapService.markDepositSent({ recordId: record.recordId })}
              />
            )}
          </details>
        )}

        {endedBadly && (
          <div>
            <div className={hstyles.sectionTitle}>
              {record.status === SwapStatusEnum.Refunded
                ? t("swap.detail-refund")
                : notDetected
                  ? t("swap.detail-not-detected")
                  : t("swap.detail-failure")}
            </div>
            <DetailList>
              <DetailRow
                label={t("swap.detail-reason")}
                stack
                value={
                  endedBadlyReason ?? (
                    <span className={styles.note}>
                      {t("swap.detail-no-reason", { provider: providerLongLabel(record.provider) })}
                    </span>
                  )
                }
              />
              {!!refundHash && (
                <DetailRow
                  label={t("swap.detail-refund-tx")}
                  value={linkedValue(
                    refundHash,
                    t("swap.detail-copy-tx"),
                    refundTracker?.url,
                    t("swap.detail-view-tx"),
                  )}
                />
              )}
            </DetailList>
          </div>
        )}

        {completedWithoutDelivery && (
          <AlertBanner tone="warning">{t("swap.detail-no-delivery", { symbol: receiveSymbol })}</AlertBanner>
        )}

        <DetailList>
          <DetailRow
            label={t("swap.provider")}
            value={
              <span className={styles.provider}>
                <ProviderIcon provider={record.provider} size={16} decorative />
                {providerLongLabel(record.provider)}
                {!!custody && (
                  <span className={swapStyles.custody} title={custody.title}>
                    {custody.label}
                  </span>
                )}
              </span>
            }
          />
          {!!zecPool && <DetailRow label={t("swap.detail-pool")} value={zecPool} />}
          {showFees && (
            <DetailRow
              label={t("swap.detail-total-fees")}
              value={
                <button
                  type="button"
                  className={styles.linkButton}
                  aria-expanded={feesOpen}
                  onClick={() => setFeesOpen((open) => !open)}
                >
                  {`${totalFees} · ${feesOpen ? t("swap.detail-hide-breakdown") : t("swap.detail-fee-breakdown")}`}
                </button>
              }
            />
          )}
          {showFees &&
            feesOpen &&
            (feeRows.length === 0 ? (
              <DetailRow label="" value={<span className={styles.note}>{t("swap.detail-no-fees")}</span>} />
            ) : (
              feeRows.map((row) => (
                <DetailRow
                  key={row.key}
                  label={<span className={styles.feeLabel}>↳ {row.label}</span>}
                  value={<span className={styles.feeValue}>{row.value}</span>}
                />
              ))
            ))}
          {!!record.swapKitInternalId && (
            <DetailRow
              label={t("swap.detail-swap-id")}
              mono
              value={
                <CopyInline
                  value={record.swapKitInternalId}
                  display={shorten(record.swapKitInternalId)}
                  label={t("swap.detail-copy-swap-id")}
                  mono
                />
              }
            />
          )}
          <DetailRow label={t("swap.detail-timestamp")} value={formatDateTime(record.createdAtMs / 1000, language)} />
          {!!deliveryHash && (
            <DetailRow
              label={t("swap.detail-tx-of", { symbol: receiveSymbol })}
              value={linkedValue(deliveryHash, t("swap.detail-copy-tx"), deliveryUrl, t("swap.detail-view-tx"))}
            />
          )}
          <DetailRow
            label={
              isOutbound
                ? t("swap.detail-sent-to", { symbol: receiveSymbol })
                : done
                  ? t("swap.detail-received-at", { symbol: receiveSymbol })
                  : t("swap.detail-receive-at", { symbol: receiveSymbol })
            }
            mono
            value={
              <CopyInline
                value={record.destinationAddress}
                display={shorten(record.destinationAddress)}
                label={t("swap.detail-copy-address")}
                mono
              />
            }
          />
          {!!record.refundAddress && (
            <DetailRow
              label={t("swap.detail-refund-address")}
              mono
              value={
                <CopyInline
                  value={record.refundAddress}
                  display={shorten(record.refundAddress)}
                  label={t("swap.detail-copy-address")}
                  mono
                />
              }
            />
          )}
        </DetailList>

        {/* How the swap was carried out: the record that answers a dispute,
            and none of what the user opened this for. */}
        {recordOpen && (
          <>
            <DetailList>
              {!!record.routeId && <DetailRow label={t("swap.detail-route-id")} mono value={record.routeId} />}
              {!!record.providerOrderId && (
                <DetailRow
                  label={t("swap.detail-order-id")}
                  mono
                  value={
                    <CopyInline
                      value={record.providerOrderId}
                      display={record.providerOrderId}
                      label={t("swap.detail-copy-order-id")}
                      mono
                    />
                  }
                />
              )}
              {!!record.updatedAtMs && (
                <DetailRow
                  label={t("swap.detail-updated")}
                  value={formatDateTime(record.updatedAtMs / 1000, language)}
                />
              )}
              {done && (
                <DetailRow
                  label={t("swap.detail-expected")}
                  value={`${formatAmountForDisplay(record.expectedReceiveAmount)} ${receiveSymbol}`}
                />
              )}
              {!!record.minReceiveAmount && (
                <DetailRow
                  label={t("swap.detail-minimum")}
                  value={`${formatAmountForDisplay(record.minReceiveAmount)} ${receiveSymbol}`}
                />
              )}
              {!!slippageTolerance && <DetailRow label={t("swap.detail-tolerance")} value={slippageTolerance} />}
              {!!realizedSlippage && <DetailRow label={t("swap.detail-actual-slippage")} value={realizedSlippage} />}
            </DetailList>

            {(!!record.sourceAddress || (!!record.depositAddress && !awaitingDeposit)) && (
              <div>
                <div className={hstyles.sectionTitle}>{t("swap.detail-route-addresses")}</div>
                <DetailList>
                  {!!record.sourceAddress && (
                    <DetailRow
                      label={unfoundOnVault ? t("swap.detail-your-address") : t("swap.detail-paid-from")}
                      value={linkedValue(
                        record.sourceAddress,
                        t("swap.detail-copy-address"),
                        sourceAddressUrl,
                        t("swap.detail-view-address"),
                      )}
                    />
                  )}
                  {/* Left out while the slip shows the same address. With no
                      deposit seen, the address's page is what can still show one. */}
                  {!!record.depositAddress && !awaitingDeposit && (
                    <DetailRow
                      label={t("swap.deposit-address")}
                      value={linkedValue(
                        record.depositAddress,
                        t("swap.detail-copy-address"),
                        !hasDepositEvidence ? depositAddressUrl : null,
                        t("swap.detail-view-address"),
                      )}
                    />
                  )}
                </DetailList>
              </div>
            )}

            {uniqueHashRows.length > 0 && (
              <div>
                <div className={hstyles.sectionTitle}>{t("swap.detail-transactions")}</div>
                <DetailList>
                  {uniqueHashRows.map((row) => (
                    <DetailRow
                      key={`${row.label}-${row.value}`}
                      label={row.label}
                      value={linkedValue(
                        row.value,
                        t("swap.detail-copy-tx"),
                        explorerForHash(row),
                        t("swap.detail-view-tx"),
                      )}
                    />
                  ))}
                </DetailList>
              </div>
            )}

            {!!memo && !awaitingDeposit && (
              <div>
                <div className={hstyles.sectionTitle}>{t("swap.memo")}</div>
                <DetailList>
                  <DetailRow
                    label={t("swap.detail-onchain-memo")}
                    mono
                    stack
                    value={<CopyInline value={memo} label={t("swap.copy-field", { label: t("swap.memo") })} mono />}
                  />
                  {isEvmSourceChain(record.sellAsset.chain) && (
                    <DetailRow
                      label={t("swap.memo-hex-label")}
                      mono
                      stack
                      value={
                        <CopyInline
                          value={memoToHexCalldata(memo)}
                          label={t("swap.copy-field", { label: t("swap.memo-hex-label") })}
                          mono
                        />
                      }
                    />
                  )}
                </DetailList>
              </div>
            )}

            {routeTrackers.length > 0 && (
              <div role="group" aria-label={t("swap.detail-trackers")} className={styles.trackers}>
                {routeTrackers.map((tracker) => (
                  <Button
                    key={tracker.key}
                    variant="secondary"
                    icon={SquareArrowOutUpRightIcon}
                    onClick={() => shell.openExternal(tracker.url)}
                  >
                    {tracker.label}
                  </Button>
                ))}
              </div>
            )}
          </>
        )}
      </div>
      {saveContactOpen && (
        <SaveContact
          address={outsideAddress}
          chainLabel={chainDisplayName(outside.chain) || outside.chain}
          modalIsOpen={saveContactOpen}
          closeModal={() => setSaveContactOpen(false)}
          onSave={(label) =>
            addAddressBookEntry(label, outsideAddress, ServerChainNameEnum.mainChainName, outside.chain)
          }
        />
      )}
    </Modal>
  );
};

/**
 * Where an unpaid purchase stands: a press to say the payment went out, then
 * that Zingo is looking for it, and a warning half an hour after the address
 * was made if nothing has turned up.
 */
function PurchasePhase({ record, markSent }: { record: SwapRecordType; markSent: () => Promise<unknown> }) {
  const { t } = useI18n();
  const [confirming, setConfirming] = useState<boolean>(false);
  const coin = record.sellAsset.ticker ?? record.sellAsset.symbol;
  // Looking for it, or not seen yet, the progress above says so.
  if (depositPhase(record, Date.now()) !== "awaiting") return null;
  return (
    <div className={styles.purchaseNote}>
      {confirming && (
        <div className={styles.text}>
          {t("swap.sent-confirm-body", {
            amount: record.sellAmountHumanDecimal,
            coin,
            address: Utils.trimToSmall(record.depositAddress, 6),
          })}
        </div>
      )}
      <div className={styles.purchaseActions}>
        {confirming ? (
          <>
            <Button variant="quiet" onClick={() => setConfirming(false)}>
              {t("swap.sent-confirm-no")}
            </Button>
            <Button
              variant="primary"
              onClick={() => markSent().catch((e) => console.log(`SwapDetailModal: markDepositSent failed ${e}`))}
            >
              {t("swap.sent-confirm-yes")}
            </Button>
          </>
        ) : (
          <Button variant="primary" onClick={() => setConfirming(true)}>
            {t("swap.i-sent-deposit")}
          </Button>
        )}
      </div>
    </div>
  );
}

export default SwapDetailModal;
