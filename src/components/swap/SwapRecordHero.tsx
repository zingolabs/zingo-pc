import React, { useContext } from "react";

import { ContextApp } from "../../context/ContextAppState";
import { useI18n } from "../../i18n/i18n";
import { formatAmountForDisplay, inputUsd, SwapStatusEnum } from "../../swap";
import type { SwapRecordType } from "../../swap";
import Utils from "../../utils/utils";
import PairHero from "./PairHero";
import { assetLogoEntry } from "./swapAssets";

type SwapRecordHeroProps = {
  record: SwapRecordType;
  /** Under the pair: the swap's status. */
  badge: React.ReactNode;
};

/** A swap record's pair: what was sent, what was or will be received. */
const SwapRecordHero: React.FC<SwapRecordHeroProps> = ({ record, badge }) => {
  const { t } = useI18n();
  const { fiat } = useContext(ContextApp);
  const sellSymbol = record.sellAsset.ticker ?? record.sellAsset.chain ?? record.sellAsset.symbol;
  const receiveSymbol = record.receiveAsset.ticker ?? record.receiveAsset.chain ?? record.receiveAsset.symbol;
  const done = record.status === SwapStatusEnum.Completed;
  /** A failed or expired swap moved nothing: its amounts are crossed out. */
  const struck = record.status === SwapStatusEnum.Failed || record.status === SwapStatusEnum.Expired;
  /** What was sent was worth this: at settlement once the swap completed, at the quote before. */
  const sentValue = inputUsd(record);
  const sentUsd = fiat.currency === "USD" && sentValue > 0 ? Utils.getZecToUsdString(1, sentValue) : "";

  return (
    <PairHero
      title={
        done
          ? t("swap.detail-swapped", { from: sellSymbol, to: receiveSymbol })
          : t("swap.pair-title", { from: sellSymbol, to: receiveSymbol })
      }
      sent={{
        token: assetLogoEntry(record.sellAsset),
        label: t("swap.hero-send"),
        amount: `−${formatAmountForDisplay(record.sellAmountHumanDecimal)}`,
        symbol: sellSymbol,
        fiat: sentUsd,
        tone: struck ? "struck" : "default",
      }}
      received={{
        token: assetLogoEntry(record.receiveAsset),
        label: t("swap.hero-receive"),
        amount: `${done ? "+" : "≈ "}${formatAmountForDisplay(record.actualReceiveAmount ?? record.expectedReceiveAmount)}`,
        symbol: receiveSymbol,
        tone: done ? "pos" : struck ? "struck" : "default",
      }}
      badge={badge}
    />
  );
};

export default SwapRecordHero;
