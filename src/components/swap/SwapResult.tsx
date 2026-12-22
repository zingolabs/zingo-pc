import React from "react";
import { CheckIcon, RotateCcwIcon, TriangleAlertIcon } from "lucide-react";

import { useI18n } from "../../i18n/i18n";
import {
  SwapDirectionEnum,
  SwapStatusEnum,
  formatAmountForDisplay,
  providerShortLabel,
  shieldedPool,
  swapAddressOf,
} from "../../swap";
import type { SwapRecordType } from "../../swap";
import Icon from "../ui/Icon";
import { DetailList, DetailRow } from "../ui/DetailList";
import { shorten } from "../history/components/TransferRow";
import styles from "./SwapExecute.module.css";

/** A purchase completed into a transparent address: the ZEC still needs shielding. */
export const landedTransparent = (record: SwapRecordType): boolean =>
  record.direction === SwapDirectionEnum.Inbound &&
  record.status === SwapStatusEnum.Completed &&
  !swapAddressOf(record);

type SwapResultProps = {
  record: SwapRecordType;
  /** The name the destination is saved under, if it is. */
  contactLabel?: string;
};

/** How a swap followed to the end came out: what arrived and where, or why nothing did. */
const SwapResult: React.FC<SwapResultProps> = ({ record, contactLabel }) => {
  const { t } = useI18n();
  const isOutbound = record.direction === SwapDirectionEnum.Outbound;
  const symbol = (asset: SwapRecordType["sellAsset"]): string => asset.ticker ?? asset.symbol;
  const sell = `${formatAmountForDisplay(record.sellAmountHumanDecimal)} ${symbol(record.sellAsset)}`;
  const received = `${formatAmountForDisplay(record.actualReceiveAmount ?? record.expectedReceiveAmount)} ${symbol(record.receiveAsset)}`;

  let tone: "accent" | "warning" | "danger" = "danger";
  let title: string;
  let text: string;
  switch (record.status) {
    case SwapStatusEnum.Completed:
      tone = "accent";
      title = t("swap.result-received", { amount: received });
      text = isOutbound
        ? t("swap.result-at-your-address", { who: contactLabel || shorten(record.destinationAddress) })
        : landedTransparent(record)
          ? t("swap.result-shield-note-received")
          : t("swap.result-in-pool", { pool: shieldedPool(record.provider) });
      break;
    case SwapStatusEnum.Refunded:
      tone = "warning";
      title = t("swap.result-refunded-title", { coin: symbol(record.sellAsset) });
      text = isOutbound
        ? t("swap.result-refunded-sell")
        : t("swap.result-refunded-buy", { coin: symbol(record.sellAsset) });
      break;
    case SwapStatusEnum.IncompleteDeposit:
      tone = "warning";
      title = t("swap.result-incomplete-title");
      text = t("swap.result-incomplete-line");
      break;
    case SwapStatusEnum.Expired:
      title = t("history.swap-expired");
      text = t("swap.expired-why");
      break;
    default:
      title = t("swap.result-failed-title");
      text = isOutbound ? t("swap.result-failed-sell") : t("swap.result-failed-buy");
  }

  return (
    <div className={styles.state} data-testid="swap-result">
      <span className={`${styles.resultMark} ${styles[`result-${tone}`]}`}>
        <Icon icon={tone === "accent" ? CheckIcon : tone === "warning" ? RotateCcwIcon : TriangleAlertIcon} size="lg" />
      </span>
      <div className={`${styles.stateTitle} ${tone === "accent" ? styles.titleAccent : ""}`}>{title}</div>
      <div className={styles.stateText}>{text}</div>
      <div className={styles.stateList}>
        <DetailList>
          <DetailRow label={t("swap.hero-send")} value={sell} />
          {record.status === SwapStatusEnum.Completed && <DetailRow label={t("swap.hero-receive")} value={received} />}
          <DetailRow label={t("swap.provider")} value={providerShortLabel(record.provider)} />
        </DetailList>
      </div>
    </div>
  );
};

export default SwapResult;
