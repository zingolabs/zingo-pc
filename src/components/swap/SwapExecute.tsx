import { isRefunding, isTerminalStatus, renderSwapText, type SwapTextType } from "../../swap";
import { useSwapRecords } from "../../context/ContextSwapService";
import SwapProgress from "./SwapProgress";
import SwapResult, { landedTransparent } from "./SwapResult";
import React, { useCallback, useContext, useState } from "react";
import { useNavigate } from "react-router-dom";

import styles from "./SwapExecute.module.css";
import swapStyles from "./Swap.module.css";
import DepositSlip from "./DepositSlip";
import PairHero from "./PairHero";
import SwapFlight from "./SwapFlight";
import { useShieldedRoutes } from "./useShieldedRoutes";
import { native } from "../../electronBridge";
import {
  describeCommitFailure,
  commitRefusalCondemnsRoute,
  SwapDirectionEnum,
  depositSpendsSourceAddress,
  orderNamesEphemeral,
  DepositAfterDeshieldError,
  providerLongLabel,
  providerShortLabel,
  recordDeshieldTxId,
  formatAmountForDisplay,
  zecNetworkFeeReserve,
  saleTransactionCount,
  isThorchainFamily,
  isTokenAsset,
  providerRequiresMemo,
  sentPaymentsFrom,
  shieldedPool,
  swapAddressOf,
  swapAddressTag,
} from "../../swap";
import { ContextApp } from "../../context/ContextAppState";
import { formatFromUsd, usdRate } from "../../price/fiatQuote";
import { chainDisplayName } from "./chainDisplayName";
import { assetLogoEntry } from "./swapAssets";
import { costVsMarketText, custodyText } from "./SwapRoutes";
import { formatSlippagePercent } from "./SlippageControl";
import { Modal } from "../ui/Modal";
import Button from "../ui/Button";
import InfoTip from "../ui/InfoTip";
import AlertBanner from "../ui/AlertBanner";
import CopyInline from "../ui/CopyInline";
import { Badge } from "../ui/Badge";
import { Checkbox } from "../ui/Choice";
import { DetailList, DetailRow } from "../ui/DetailList";
import Utils from "../../utils/utils";
import routes from "../../constants/routes.json";
import { useI18n } from "../../i18n/i18n";
import type {
  DepositInstructionsType,
  FiatValueBasisType,
  QuoteInput,
  RouteOptionType,
  SwapRecordType,
  SwapService,
  TokenEntryType,
} from "../../swap";

/**
 * Zatoshis for a ZEC amount written in display units.
 *
 * `Math.round` rather than a bare `* 1e8`: the multiplication drifts by an ULP
 * on exactly the boundary values a currency field produces, and a deposit that
 * is one zatoshi short is a deposit the provider refunds.
 */
/**
 * The deposit call a set of instructions asks for. Built in one place because
 * the send and the refund-address claim both read it, and a claim decided on
 * different arguments from the send could reserve the address the deposit
 * was about to spend from.
 */
function depositRequest(instructions: DepositInstructionsType) {
  return {
    depositAddress: instructions.depositAddress,
    amountAtomic: zecToZatoshis(instructions.amountHumanDecimal),
    memoBytes: instructions.memoBytes,
    viaSourceAddress: instructions.requiresDepositFromSourceAddress,
    shieldedMemoAddress: instructions.shieldedMemoAddress,
  };
}

function zecToZatoshis(amountHumanDecimal: string): number {
  return Math.round(parseFloat(amountHumanDecimal) * 1e8);
}

type SwapExecuteProps = {
  swapService: SwapService;
  quoteInput: QuoteInput;
  route: RouteOptionType;
  fiatValueBasis: FiatValueBasisType;
  direction: SwapDirectionEnum;
  sendSwapDeposit: (args: {
    depositAddress: string;
    amountAtomic: number;
    memoBytes?: Uint8Array;
    viaSourceAddress?: boolean;
    shieldedMemoAddress?: string;
  }) => Promise<string[]>;
  /** Finishes a deposit that stopped after its deshield. */
  resumeSwapDeposit: (opReturnTxId?: string) => Promise<string[]>;
  /** The swap ran and the user is finished with it. The screen behind is
   *  cleared, because the next swap is a new decision. */
  onDone: () => void;
  /** The user backed out of the review before committing. Nothing was
   *  reserved, so the quote, the amount and the addresses all stay: they
   *  walked up to the edge and stepped back, not away. */
  onCancel: () => void;
  /** The provider refused this route, so the screen behind should stop
   *  offering it. Nothing was reserved; the reason is the user's. */
  onRouteRefused: (reason: string) => void;
  /** The address book's name for the address the user gave: the destination
   *  of a sale, the refund address of a purchase. */
  contactLabel?: string;
  /** Tags the new shielded address a swap makes in the open wallet. */
  tagSwapAddress?: (label: string, address: string) => void;
  /** What to ask before the review, if anything. */
  warnings?: { nearAccount?: string; smallPurchase: boolean };
  /** The user asked not to see NEAR's no-refunds line again. */
  onHideNearWarning?: () => void;
  /** The catalog entry of the asset on the other chain, for its logo. */
  token?: TokenEntryType | null;
};

type PostCommit = {
  record: SwapRecordType;
  instructions: DepositInstructionsType;
  txId?: string;
};

/**
 * Commits the chosen route and, for an outbound swap, pays its deposit.
 *
 * Two phases. Before the commit the user is looking at a summary they can
 * still back out of. After it the swap exists at the provider and locally, so
 * the view turns into deposit instructions: for an inbound swap that is what
 * the user needs in order to pay from their other wallet, and for an outbound
 * one it is the fallback if the broadcast fails, since the deposit can still
 * be paid by hand.
 */
const SwapExecute: React.FC<SwapExecuteProps> = ({
  swapService,
  quoteInput,
  route,
  fiatValueBasis,
  direction,
  sendSwapDeposit,
  resumeSwapDeposit,
  onDone,
  onCancel,
  onRouteRefused,
  contactLabel,
  tagSwapAddress,
  warnings,
  onHideNearWarning,
  token,
}) => {
  const { t } = useI18n();
  const swapText = useCallback((text: SwapTextType): string => renderSwapText(text, t), [t]);
  const navigate = useNavigate();
  const [warningsOpen, setWarningsOpen] = useState<boolean>(
    !!warnings && (warnings.smallPurchase || !!warnings.nearAccount),
  );
  const [dontShowNear, setDontShowNear] = useState<boolean>(false);
  const shieldedRoute = useShieldedRoutes({
    direction,
    providers: [route.provider],
  }).isShielded(route.provider);
  const { valueTransfers, fiat, zecPrice, mixnetView, handleShieldButton } = useContext(ContextApp);
  const records = useSwapRecords();
  const rate = usdRate(fiat, zecPrice);
  const [committing, setCommitting] = useState<boolean>(false);
  const [error, setError] = useState<string>("");
  // Set when the provider refused this route. Pressing again would ask the
  // same question and get the same answer, so the press goes away and the
  // way out is the other route the screen behind now offers.
  const [refused, setRefused] = useState<boolean>(false);
  const [postCommit, setPostCommit] = useState<PostCommit | null>(null);
  // Set when the deposit stopped after its deshield: the retry then resumes
  // it instead of sending it again, which would deshield a second time.
  const [afterDeshield, setAfterDeshield] = useState<{ deshieldTxId: string; opReturnTxId?: string } | null>(null);

  const isOutbound = direction === SwapDirectionEnum.Outbound;
  // Buying ZEC, the other wallet pays: to an address alone, or with a memo it
  // must add. A token transfer has no room for one, so paying a token to Maya
  // or THORChain takes a wallet that adds it some other way, and the user says
  // so before the address is reserved.
  const paysWithMemo = !isOutbound && providerRequiresMemo(route.provider);
  const memoAckNeeded = paysWithMemo && isTokenAsset(quoteInput.sellAsset);
  const [memoAcknowledged, setMemoAcknowledged] = useState<boolean>(false);
  const [confirmingSent, setConfirmingSent] = useState<boolean>(false);
  // A purchase the user said they paid is followed here, live, as a sale is once its deposit went out.
  const [tracking, setTracking] = useState<boolean>(false);
  const depositSent = useCallback(
    async (record: SwapRecordType) => {
      await swapService
        .markDepositSent({ recordId: record.recordId })
        .catch((e) => console.log(`SwapExecute: markDepositSent failed ${e}`));
      setConfirmingSent(false);
      setTracking(true);
    },
    [swapService],
  );
  const sellSymbol = quoteInput.sellAsset.ticker ?? quoteInput.sellAsset.symbol;
  const receiveSymbol = quoteInput.receiveAsset.ticker ?? quoteInput.receiveAsset.symbol;
  const counterparty = isOutbound ? quoteInput.receiveAsset : quoteInput.sellAsset;
  // Named only when the coin lives on a chain of another name (USDC on Solana).
  const counterpartyNetwork =
    counterparty.chain !== counterparty.symbol ? chainDisplayName(counterparty.chain) || counterparty.chain : "";
  // The provider's fees, in whichever asset the route states them.
  const feesInSell = parseFloat(route.totalFeesInSellAsset ?? "");
  const feesInReceive = parseFloat(route.totalFeesInReceiveAsset ?? "");
  const feeText = Number.isFinite(feesInSell)
    ? `${formatAmountForDisplay(route.totalFeesInSellAsset)} ${sellSymbol} (${formatFromUsd(fiatValueBasis.sellUsdUnitPrice * feesInSell, rate)})`
    : Number.isFinite(feesInReceive)
      ? `${formatAmountForDisplay(route.totalFeesInReceiveAsset)} ${receiveSymbol} (${formatFromUsd(fiatValueBasis.receiveUsdUnitPrice * feesInReceive, rate)})`
      : "";

  const broadcast = useCallback(
    async (
      record: SwapRecordType,
      instructions: DepositInstructionsType,
      resume?: { deshieldTxId: string; opReturnTxId?: string },
    ) => {
      try {
        const txIds = resume
          ? [resume.deshieldTxId, ...(await resumeSwapDeposit(resume.opReturnTxId))]
          : await sendSwapDeposit(depositRequest(instructions));
        // The provider watches the transaction that pays the vault, which is
        // the last one: a two-hop send emits shielded → ephemeral first. Taking
        // the last regardless of length also survives a future step being added
        // in the middle.
        const depositTxId = txIds[txIds.length - 1];
        const broadcasted = await swapService.markBroadcasted({
          recordId: record.recordId,
          txId: depositTxId,
          allTxIds: txIds,
        });
        setError("");
        setAfterDeshield(null);
        setPostCommit({ record: broadcasted, instructions, txId: depositTxId });
      } catch (e) {
        // A deposit held for another swap is that swap's to finish: marking
        // this record with its deshield, and resuming it from here, would
        // book the other swap's payment under this one.
        if (
          e instanceof DepositAfterDeshieldError &&
          e.kind === "pending" &&
          e.deshieldTxId !== recordDeshieldTxId(record)
        ) {
          setError(t("swap.other-deposit-held"));
          setPostCommit({ record, instructions });
          return;
        }
        if (e instanceof DepositAfterDeshieldError) {
          const deshielded = await swapService.markDeshielded({
            recordId: record.recordId,
            deshieldTxId: e.deshieldTxId,
            opReturnTxId: e.opReturnTxId,
          });
          setAfterDeshield({ deshieldTxId: e.deshieldTxId, opReturnTxId: e.opReturnTxId });
          setError(t("swap.after-deshield"));
          setPostCommit({ record: deshielded, instructions });
          return;
        }
        // Falling back to the instructions rather than an error alone: the swap
        // is reserved and payable by hand, so the address and amount are the
        // useful thing to show.
        setError(t("swap.not-broadcast", { error: String(e) }));
        setPostCommit({ record, instructions });
      }
    },
    [swapService, sendSwapDeposit, resumeSwapDeposit, t],
  );

  const retry = useCallback(async () => {
    if (!postCommit) return;
    setCommitting(true);
    /** A deposit the wallet already shows leaving is this sale's: never pay twice. */
    const { recordId } = postCommit.record;
    const found = await swapService
      .claimSaleDeposits(sentPaymentsFrom(valueTransfers ?? []))
      .catch(() => [] as string[]);
    const claimed = found.includes(recordId) ? await swapService.getRecord(recordId) : null;
    if (claimed?.broadcast?.txId) {
      setError("");
      setAfterDeshield(null);
      setPostCommit({ record: claimed, instructions: postCommit.instructions, txId: claimed.broadcast.txId });
      setCommitting(false);
      return;
    }
    await broadcast(postCommit.record, postCommit.instructions, afterDeshield ?? undefined);
    setCommitting(false);
  }, [postCommit, broadcast, afterDeshield, swapService, valueTransfers]);

  const commit = useCallback(async () => {
    // The device lock is asked by the main process when the deposit is
    // signed; refused, the deposit does not broadcast and retry asks again.
    setCommitting(true);
    setError("");

    // The record exists locally from here on, whatever happens to the
    // broadcast below. That is deliberate: a swap the provider has reserved
    // must be visible to the user even if this wallet never manages to pay it.
    let committed;
    try {
      committed = await swapService.commitRoute({ quoteInput, chosenRoute: route, direction, fiatValueBasis });
    } catch (e) {
      const reason = swapText(describeCommitFailure(e, route.provider));
      setError(reason);
      if (commitRefusalCondemnsRoute(e)) {
        setRefused(true);
        onRouteRefused(reason);
      }
      setCommitting(false);
      return;
    }

    // The address the commit just named to SwapKit is spoken for from here,
    // paid or not, and has to be claimed so the next swap is handed the
    // following one. Two swaps naming one address can be tied together, and
    // two were: a NEAR swap on 2026-09-02 and a Flashnet swap on 2026-09-11
    // both named the same transparent address. Inbound is paid from
    // another wallet and an ordinary outbound send never touches the address,
    // so nothing else ever claimed it.
    //
    // Except a deposit paid through the source address, which applies a
    // proposal that reserves the address itself. Claiming first would make
    // that proposal derive the following index and pay from an address the
    // provider was never told about, which is the check Flashnet refunds on.
    //
    // Failure is logged rather than surfaced. The swap is already live at the
    // provider and the address is still one this wallet watches; what is lost
    // is the freshness of the next one, which is not worth failing a swap the
    // user has just committed to.
    const claimedByDeposit: boolean = isOutbound && depositSpendsSourceAddress(depositRequest(committed.instructions));
    const named = orderNamesEphemeral({ isOutbound, quoted: quoteInput, ordered: committed.ordered });
    if (named && !claimedByDeposit) {
      try {
        await native.reserve_refund_address();
      } catch (e) {
        console.error(`SwapExecute: could not reserve the refund address ${e}`);
      }
    }

    const madeAddress = swapAddressOf(committed.record);
    if (madeAddress && tagSwapAddress) {
      tagSwapAddress(swapAddressTag(committed.record), madeAddress);
    }

    if (!isOutbound) {
      setPostCommit({ record: committed.record, instructions: committed.instructions });
      setCommitting(false);
      return;
    }

    await broadcast(committed.record, committed.instructions);
    setCommitting(false);
  }, [
    swapService,
    quoteInput,
    route,
    fiatValueBasis,
    direction,
    isOutbound,
    broadcast,
    onRouteRefused,
    tagSwapAddress,
    swapText,
  ]);

  const providerName: string = providerLongLabel(route.provider);
  const custody = custodyText(route.provider, t);
  const counterpartyChain: string = chainDisplayName(counterparty.chain) || counterparty.chain;
  const sellEntry = assetLogoEntry(quoteInput.sellAsset, token);
  const receiveEntry = assetLogoEntry(quoteInput.receiveAsset, token);
  const nymOn: boolean = mixnetView.statusKey !== "mixnet.status.off";
  const mainVariant = isOutbound && nymOn ? "nym" : "primary";
  const etaText: string = route.estimatedTimeText ?? "";
  const flight = (
    <SwapFlight
      from={sellEntry}
      to={receiveEntry}
      provider={providerShortLabel(route.provider)}
      nym={isOutbound && nymOn}
    />
  );
  const toHistory = () => {
    onDone();
    navigate(routes.HISTORY);
  };
  /** A row's label with its explanation in a tip beside it, as mobile's review. */
  const tipped = (label: string, tip: string): React.ReactNode => (
    <span className={styles.tippedLabel}>
      {label}
      <InfoTip label={label}>{tip}</InfoTip>
    </span>
  );

  let title: string | undefined;
  let body: React.ReactNode;
  let footer: React.ReactNode;
  // Dismissable only before the commit: nothing is reserved yet, so backing
  // out costs nothing. After it the provider holds a quote against the deposit
  // address, and a stray click must not take the address off screen.
  let dismissible: boolean = !committing && !postCommit;
  let onClose: () => void = onCancel;

  const followed: SwapRecordType | null =
    postCommit && (isOutbound ? !!postCommit.txId : tracking)
      ? (records.find((r) => r.recordId === postCommit.record.recordId) ?? postCommit.record)
      : null;

  if (followed && (isTerminalStatus(followed.status) || isRefunding(followed))) {
    onClose = onDone;
    dismissible = true;
    body = <SwapResult record={followed} contactLabel={contactLabel} />;
    footer = (
      <>
        <Button variant="quiet" onClick={onDone}>
          {t("swap.close")}
        </Button>
        {landedTransparent(followed) ? (
          <Button
            variant="primary"
            onClick={() => {
              onDone();
              handleShieldButton();
            }}
          >
            {t("swap.result-shield-now")}
          </Button>
        ) : (
          <Button variant="primary" onClick={toHistory}>
            {t("sendscreen.view-in-history")}
          </Button>
        )}
      </>
    );
  } else if (followed) {
    const txId = postCommit?.txId;
    onClose = onDone;
    dismissible = true;
    body = (
      <>
        <SwapProgress record={followed} onReviewPayment={isOutbound ? undefined : () => setTracking(false)} />
        {!!txId && (
          <div className={styles.stateList}>
            <DetailList>
              <DetailRow
                label={t("swap.deposit-tx")}
                value={
                  <CopyInline mono value={txId} display={Utils.trimToSmall(txId, 8)} label={t("history.copy-txid")} />
                }
              />
            </DetailList>
          </div>
        )}
      </>
    );
    footer = (
      <>
        <Button variant="quiet" onClick={onDone}>
          {t("swap.close")}
        </Button>
        <Button variant="primary" onClick={toHistory}>
          {t("sendscreen.view-in-history")}
        </Button>
      </>
    );
  } else if (postCommit && isOutbound) {
    const { record, instructions } = postCommit;
    title = t("swap.deposit-unsent-title");
    body = (
      <div className={styles.stack}>
        {!!swapAddressOf(record) && <Badge tone="accent">{t("swap.shielded-created")}</Badge>}
        {!!error && <AlertBanner tone="danger">{error}</AlertBanner>}
        {/* Not for a deposit stopped after its deshield: the ZEC is already on
            its way, and paying from another wallet would pay twice. */}
        {!afterDeshield && <AlertBanner tone="warning">{t("swap.deposit-unsent")}</AlertBanner>}
        {/* The deposit is still payable by hand, so the slip stays, without a
            QR to pay twice with. Not on a Maya or THORChain sale, followed by
            the hash of the payment, which only this wallet's own send gives. */}
        {!isThorchainFamily(instructions.provider) && (
          <DepositSlip
            provider={instructions.provider}
            direction={direction}
            sellAsset={record.sellAsset}
            depositAddress={instructions.depositAddress}
            amountHumanDecimal={instructions.amountHumanDecimal}
            memoText={instructions.memoText}
            shieldedMemo={!!instructions.shieldedMemoAddress}
            expiresAtMs={instructions.expiresAtMs ?? route.expiresAtMs}
            leadingRows={<DetailRow label={t("swap.provider")} value={providerName} />}
          />
        )}
      </div>
    );
    footer = (
      <>
        <Button variant="quiet" disabled={committing} onClick={onDone}>
          {t("swap.close")}
        </Button>
        <Button variant={mainVariant} busy={committing} onClick={retry}>
          {t("swap.deposit-retry")}
        </Button>
      </>
    );
  } else if (postCommit) {
    const { record, instructions } = postCommit;
    title = t("swap.slip-title", { provider: providerName });
    body = (
      <div className={styles.stack}>
        {!!swapAddressOf(record) && <Badge tone="accent">{t("swap.shielded-created")}</Badge>}
        {!!error && <AlertBanner tone="danger">{error}</AlertBanner>}
        <DepositSlip
          provider={instructions.provider}
          direction={direction}
          sellAsset={record.sellAsset}
          depositAddress={instructions.depositAddress}
          amountHumanDecimal={instructions.amountHumanDecimal}
          memoText={instructions.memoText}
          shieldedMemo={!!instructions.shieldedMemoAddress}
          expiresAtMs={instructions.expiresAtMs ?? route.expiresAtMs}
          summary={t("swap.slip-summary", {
            amount: `${instructions.amountHumanDecimal} ${sellSymbol}`,
            chain: counterpartyChain,
            receive: `${formatAmountForDisplay(route.expectedReceiveAmount)} ${receiveSymbol}`,
          })}
        />
        {/* A purchase is paid from the user's other wallet, which this one
            cannot see. Saying it was sent makes the swap look for it, and warn
            when nothing turns up. Confirmed first, with what had to be sent. */}
        {confirmingSent && (
          <AlertBanner tone="info">
            {t("swap.sent-confirm-body", {
              amount: instructions.amountHumanDecimal,
              coin: record.sellAsset.ticker ?? record.sellAsset.symbol,
              address: Utils.trimToSmall(instructions.depositAddress, 6),
            })}
          </AlertBanner>
        )}
      </div>
    );
    footer = confirmingSent ? (
      <>
        <Button variant="quiet" onClick={() => setConfirmingSent(false)}>
          {t("swap.sent-confirm-no")}
        </Button>
        <Button variant="primary" onClick={() => depositSent(record)}>
          {t("swap.sent-confirm-yes")}
        </Button>
      </>
    ) : (
      <>
        <Button variant="quiet" onClick={onDone}>
          {t("swap.close")}
        </Button>
        <Button variant="primary" onClick={() => setConfirmingSent(true)}>
          {t("swap.i-sent-deposit")}
        </Button>
      </>
    );
  } else if (committing && isOutbound) {
    body = (
      <div className={styles.state}>
        {flight}
        <div className={styles.stateTitle}>{isOutbound ? t("swap.submitting") : t("swap.creating")}</div>
        <div className={styles.stateLine}>
          {t(isOutbound && nymOn ? "swap.flight-line-nym" : "swap.flight-line", {
            sell: `${formatAmountForDisplay(quoteInput.sellAmountHumanDecimal)} ${sellSymbol}`,
            receive: `${formatAmountForDisplay(route.expectedReceiveAmount)} ${receiveSymbol}`,
            provider: providerName,
          })}
        </div>
      </div>
    );
  } else if (warningsOpen && warnings) {
    // Asked before the review, in one place: NEAR's no-refunds line for a
    // small purchase, and whether a name that could be another chain's
    // address really is a NEAR account.
    title = warnings.smallPurchase ? t("swap.near-small-title") : t("swap.near-confirm-title");
    body = (
      <div className={styles.stack}>
        {warnings.smallPurchase && <AlertBanner tone="warning">{t("swap.near-small-body")}</AlertBanner>}
        {!!warnings.nearAccount && (
          <div className={styles.text}>
            {t("swap.near-confirm-body")} <span className={styles.mono}>{warnings.nearAccount}</span>
          </div>
        )}
        {warnings.smallPurchase && (
          <Checkbox
            data-testid="swap.near-small.dont-show"
            label={t("swap.dont-show-again")}
            checked={dontShowNear}
            onChange={(e) => setDontShowNear(e.target.checked)}
          />
        )}
      </div>
    );
    footer = (
      <>
        <Button variant="quiet" onClick={onCancel}>
          {t("swap.cancel")}
        </Button>
        <Button
          variant="primary"
          onClick={() => {
            if (dontShowNear) onHideNearWarning?.();
            setWarningsOpen(false);
          }}
        >
          {t("swap.continue-review")}
        </Button>
      </>
    );
  } else {
    title = t("swap.review-swap-title");
    const sellAmount = parseFloat(quoteInput.sellAmountHumanDecimal);
    const expected = parseFloat(route.expectedReceiveAmount);
    const minimum = parseFloat(route.minReceiveAmount);
    const yourAddress: string = isOutbound ? quoteInput.destinationAddress : quoteInput.sourceAddress;
    const cost: string = costVsMarketText(route.costVsMarketBps, t);
    const slippage: string = quoteInput.slippageBps === undefined ? "" : formatSlippagePercent(quoteInput.slippageBps);
    body = (
      <div className={styles.stack}>
        <PairHero
          title={t("swap.pair-title", { from: sellSymbol, to: receiveSymbol })}
          sent={{
            token: sellEntry,
            label: t("swap.hero-send"),
            amount: formatAmountForDisplay(quoteInput.sellAmountHumanDecimal),
            symbol: sellSymbol,
            fiat: formatFromUsd(fiatValueBasis.sellUsdUnitPrice * sellAmount, rate),
          }}
          received={{
            token: receiveEntry,
            label: t("swap.hero-receive"),
            amount: formatAmountForDisplay(route.expectedReceiveAmount),
            symbol: receiveSymbol,
            fiat: formatFromUsd(fiatValueBasis.receiveUsdUnitPrice * expected, rate),
            tone: "pos",
          }}
        />

        <DetailList>
          <DetailRow
            label={t("swap.provider")}
            value={
              <span className={styles.provider}>
                {providerName}
                {!!custody && (
                  <span className={swapStyles.custody} title={custody.title}>
                    {custody.label}
                  </span>
                )}
              </span>
            }
          />
          {!isOutbound && (
            <DetailRow
              label={tipped(
                t("swap.review-you-get"),
                shieldedRoute
                  ? t("swap.tip-get-shielded", { provider: providerName, pool: shieldedPool(route.provider) })
                  : t("swap.tip-get-transparent", { provider: providerName }),
              )}
              value={shieldedRoute ? t("swap.review-get-shielded") : t("swap.review-get-transparent")}
            />
          )}
          <DetailRow
            label={tipped(
              t("swap.guaranteed-min"),
              t("swap.expected-note", {
                amount: `${formatAmountForDisplay(route.expectedReceiveAmount)} ${receiveSymbol}`,
              }),
            )}
            value={`${t("swap.at-least", {
              amount: `${formatAmountForDisplay(route.minReceiveAmount)} ${receiveSymbol}`,
            })} (${formatFromUsd(fiatValueBasis.receiveUsdUnitPrice * minimum, rate)})`}
          />
          {!!feeText && <DetailRow label={tipped(t("swap.provider-fees"), t("swap.tip-fees"))} value={feeText} />}
          {isOutbound && (
            <DetailRow
              label={tipped(t("swap.review-zcash-fee"), t("swap.tip-net"))}
              value={t(
                saleTransactionCount(route.provider, shieldedRoute) === 2 ? "swap.zcash-fee-two" : "swap.zcash-fee-one",
                { fee: formatAmountForDisplay(String(zecNetworkFeeReserve(route.provider, shieldedRoute))) },
              )}
            />
          )}
          {!!cost && <DetailRow label={t("swap.cost-vs-market")} value={cost} />}
          {!!counterpartyNetwork && (
            <DetailRow
              label={isOutbound ? t("swap.review-dest-network") : t("swap.review-source-network")}
              value={counterpartyNetwork}
            />
          )}
          {!isOutbound && (
            <DetailRow
              label={
                paysWithMemo
                  ? tipped(
                      t("swap.review-how-you-pay"),
                      t("swap.memo-required-note", { provider: providerName, coin: sellSymbol }),
                    )
                  : t("swap.review-how-you-pay")
              }
              value={
                paysWithMemo ? (
                  <span className={styles.warnText}>{t("swap.pay-address-memo")}</span>
                ) : (
                  t("swap.pay-address-only")
                )
              }
            />
          )}
          {/* The address the user typed or picked: where a sale pays, or where
              a purchase is refunded. Named as the address book names it. */}
          <DetailRow
            label={
              isOutbound
                ? t("swap.destination-on", { chain: counterpartyChain })
                : t("swap.refund-on", { chain: counterpartyChain })
            }
            value={
              <span title={yourAddress}>
                {contactLabel ? `${contactLabel} · ` : ""}
                <span className={styles.mono}>{Utils.trimToSmall(yourAddress, 8)}</span>
              </span>
            }
          />
          {isOutbound && shieldedRoute && (
            <DetailRow
              label={tipped(t("swap.if-refunded"), t("swap.shielded-refund-note"))}
              value={t("swap.review-refund-new-shielded")}
            />
          )}
          {!!slippage && (
            <DetailRow
              label={tipped(t("swap.slippage-group"), t("swap.tip-slip"))}
              value={t("swap.slippage-pct", { pct: slippage })}
            />
          )}
          {!!etaText && (
            <DetailRow
              label={tipped(
                t("swap.review-arrives"),
                t("swap.tip-arrives", {
                  min: `${formatAmountForDisplay(route.minReceiveAmount)} ${receiveSymbol}`,
                  sellCoin: sellSymbol,
                }),
              )}
              value={etaText}
            />
          )}
        </DetailList>

        {memoAckNeeded && (
          <Checkbox
            label={t("swap.review-memo-ack", { provider: providerShortLabel(route.provider) })}
            checked={memoAcknowledged}
            disabled={committing}
            onChange={(e) => setMemoAcknowledged(e.target.checked)}
          />
        )}
        {!!error && <AlertBanner tone="danger">{error}</AlertBanner>}
        {/* One line beside the press that spends the money. */}
        <div className={styles.note}>
          {t("swap.review-price-fixed")}. {t("swap.no-call-back")}
        </div>
      </div>
    );
    footer = (
      <>
        <Button variant="quiet" disabled={committing} onClick={onCancel}>
          {refused ? t("swap.back-to-routes") : t("swap.back")}
        </Button>
        {!refused && (
          <Button
            variant={mainVariant}
            disabled={memoAckNeeded && !memoAcknowledged}
            busy={committing}
            onClick={commit}
          >
            {isOutbound ? t("swap.confirm-send-deposit") : t("swap.create-slip")}
          </Button>
        )}
      </>
    );
  }

  return (
    <Modal isOpen onClose={onClose} title={title} label={t("swap.title")} footer={footer} dismissible={dismissible}>
      {body}
    </Modal>
  );
};

export default SwapExecute;
