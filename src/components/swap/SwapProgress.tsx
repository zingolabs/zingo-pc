import React, { useContext, useEffect, useState } from "react";

import { ContextApp } from "../../context/ContextAppState";
import { useI18n } from "../../i18n/i18n";
import {
  SwapDirectionEnum,
  SwapStatusEnum,
  awaitsDeposit,
  depositPhase,
  formatAmountForDisplay,
  hasDepositEvidence,
  providerShortLabel,
  slowDeposit,
} from "../../swap";
import type { SwapRecordType } from "../../swap";
import AlertBanner from "../ui/AlertBanner";
import Button from "../ui/Button";
import { chainDisplayName } from "./chainDisplayName";
import SwapFlight from "./SwapFlight";
import { assetLogoEntry } from "./swapAssets";
import styles from "./SwapExecute.module.css";

/** How often the wait is read again: the warning turns on by the clock, not by a record change. */
const TICK_MS = 30 * 1000;

/** The steps a swap walks: a sale leaves, swaps and pays out; a purchase is awaited, seen, swapped and lands. */
const stepKeys = (direction: SwapDirectionEnum, nym: boolean): string[] =>
  direction === SwapDirectionEnum.Outbound
    ? [nym ? "swap.step-sell-1" : "swap.step-sell-1-direct", "swap.step-sell-2", "swap.step-sell-3"]
    : ["swap.step-buy-1", "swap.step-buy-2", "swap.step-buy-3", "swap.step-buy-4"];

/** The step a swap in flight sits on; a payment seen counts as detected. */
const stepIndex = (record: SwapRecordType): number => {
  if (record.direction === SwapDirectionEnum.Outbound) return record.status === SwapStatusEnum.PendingDeposit ? 0 : 1;
  switch (record.status) {
    case SwapStatusEnum.AwaitingExternalDeposit:
      return hasDepositEvidence(record) ? 1 : 0;
    case SwapStatusEnum.Pending:
      return 1;
    default:
      return 2;
  }
};

type SwapProgressProps = {
  record: SwapRecordType;
  /** Back to the deposit slip, from the warning that no payment turned up. */
  onReviewPayment?: () => void;
};

/**
 * A swap on its way, as mobile tracks it: the token flies from coin to coin
 * through the provider (waiting in place until a purchase's payment is seen),
 * the step it reached with its dots, and half an hour on with nothing seen, a
 * warning with the way back to the slip.
 */
const SwapProgress: React.FC<SwapProgressProps> = ({ record, onReviewPayment }) => {
  const { t } = useI18n();
  const { mixnetView } = useContext(ContextApp);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), TICK_MS);
    return () => clearInterval(timer);
  }, []);

  const isOutbound = record.direction === SwapDirectionEnum.Outbound;
  const nym = isOutbound && mixnetView.statusKey !== "mixnet.status.off";
  const steps = stepKeys(record.direction, nym);
  const current = Math.min(stepIndex(record), steps.length - 1);
  const awaiting = awaitsDeposit(record);
  const notDetected = depositPhase(record, nowMs) === "notDetected";
  const slowWait = awaiting && !notDetected && slowDeposit(record);
  const symbol = (asset: SwapRecordType["sellAsset"]): string => asset.ticker ?? asset.symbol;
  const provider = providerShortLabel(record.provider);

  return (
    <div className={styles.state} data-testid="swap-progress">
      <SwapFlight
        from={assetLogoEntry(record.sellAsset)}
        to={assetLogoEntry(record.receiveAsset)}
        provider={provider}
        nym={nym}
        waiting={awaiting}
      />
      <div className={styles.stateTitle}>{t(steps[current])}</div>
      <div className={styles.stateLine}>
        {`${formatAmountForDisplay(record.sellAmountHumanDecimal)} ${symbol(record.sellAsset)} → ${formatAmountForDisplay(
          record.actualReceiveAmount ?? record.expectedReceiveAmount,
        )} ${symbol(record.receiveAsset)} · ${provider}`}
      </div>
      {slowWait && (
        <div className={styles.stateText}>
          {t("swap.slow-deposit", { chain: chainDisplayName(record.sellAsset.chain) || record.sellAsset.chain })}
        </div>
      )}
      <div className={styles.progressDots} aria-hidden="true">
        {steps.map((key, index) => (
          <span
            key={key}
            className={`${styles.progressDot} ${index < current ? styles.progressDone : index === current ? styles.progressNow : ""}`}
          />
        ))}
      </div>
      {notDetected && (
        <AlertBanner
          tone="warning"
          className={styles.progressBanner}
          title={t("swap.not-detected-title")}
          action={
            onReviewPayment && (
              <Button variant="text" size="small" onClick={onReviewPayment}>
                {t("swap.not-detected-review")}
              </Button>
            )
          }
        >
          {t("swap.not-detected-body", {
            amount: formatAmountForDisplay(record.sellAmountHumanDecimal),
            coin: symbol(record.sellAsset),
          })}
        </AlertBanner>
      )}
      <div className={styles.stateText}>{t("swap.tracking-background")}</div>
    </div>
  );
};

export default SwapProgress;
