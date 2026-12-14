import React, { useState } from "react";

import styles from "./Swap.module.css";
import Segmented from "../ui/Segmented";
import Button from "../ui/Button";
import { useI18n } from "../../i18n/i18n";

/** 0.5%, 1%, 2%, 3%. */
const PRESETS_BPS: ReadonlyArray<number> = [50, 100, 200, 300];

/** Past this, the tolerance stops protecting and starts inviting a bad fill. */
const WARNING_THRESHOLD_BPS = 5_000;

/** 100%. A tolerance above this means nothing. */
const MAX_BPS = 10_000;

/** As many decimals as the basis points need: 1 bps is 0.01%, not 0.0%. */
export function formatSlippagePercent(bps: number): string {
  return (bps / 100).toFixed(bps % 100 === 0 ? 0 : bps % 10 === 0 ? 1 : 2);
}

/** A typed percentage in basis points, or null when it is not one a swap can take. */
export function parseSlippagePercent(text: string): number | null {
  const parsed = parseFloat(text.replace(",", "."));
  if (!Number.isFinite(parsed)) return null;
  const bps = Math.round(parsed * 100);
  // Zero would guarantee the quote exactly, which no route can promise, and
  // above 100% the number has stopped meaning anything.
  return bps > 0 && bps <= MAX_BPS ? bps : null;
}

type SlippageControlProps = {
  slippageBps: number;
  onChange: (bps: number) => void;
};

/**
 * The slippage tolerance: four presets and a custom value, typed in place.
 *
 * It sets the floor the swap guarantees: the provider may fill anywhere
 * between the quote and that floor, and refuses rather than fill below it.
 * Neither direction is the safe choice in general, which is why it is the
 * user's.
 */
const SlippageControl: React.FC<SlippageControlProps> = ({ slippageBps, onChange }) => {
  const { t } = useI18n();
  const [customOpen, setCustomOpen] = useState<boolean>(false);
  const [customText, setCustomText] = useState<string>("");

  const isCustom = !PRESETS_BPS.includes(slippageBps);
  const typedBps = parseSlippagePercent(customText);
  const warn = (customOpen && typedBps !== null ? typedBps : slippageBps) > WARNING_THRESHOLD_BPS;

  const apply = () => {
    if (typedBps === null) return;
    onChange(typedBps);
    setCustomOpen(false);
  };

  return (
    <>
      <div className={styles.slippage}>
        <span className={styles.slippageLabel}>{t("swap.slippage")}</span>
        <Segmented
          label={t("swap.slippage-group")}
          value={customOpen || isCustom ? "custom" : String(slippageBps)}
          options={[
            ...PRESETS_BPS.map((bps) => ({ value: String(bps), label: `${formatSlippagePercent(bps)}%` })),
            {
              value: "custom",
              label: isCustom && !customOpen ? `${formatSlippagePercent(slippageBps)}%` : t("swap.slippage-other"),
            },
          ]}
          onChange={(value) => {
            if (value === "custom") {
              setCustomText("");
              setCustomOpen(true);
              return;
            }
            setCustomOpen(false);
            onChange(Number(value));
          }}
        />
        {customOpen && (
          <span className={styles.slippageCustom}>
            <input
              className={styles.slippageInput}
              aria-label={t("swap.slippage-input")}
              inputMode="decimal"
              placeholder={formatSlippagePercent(slippageBps)}
              value={customText}
              autoFocus
              onChange={(e) => setCustomText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") apply();
                if (e.key === "Escape") setCustomOpen(false);
              }}
            />
            <Button variant="secondary" size="small" disabled={typedBps === null} onClick={apply}>
              {t("swap.slippage-apply")}
            </Button>
          </span>
        )}
      </div>
      {warn && <div className={styles.slippageWarn}>{t("swap.slippage-too-high")}</div>}
    </>
  );
};

export default SlippageControl;
