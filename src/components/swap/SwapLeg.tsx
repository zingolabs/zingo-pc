import React from "react";
import { ChevronDownIcon } from "lucide-react";

import styles from "./Swap.module.css";
import Icon from "../ui/Icon";
import TokenLogo from "./TokenLogo";
import { ZEC_TOKEN_ENTRY } from "./swapAssets";
import { chainDisplayName } from "./chainDisplayName";
import type { TokenEntryType } from "../../swap";

type SwapLegProps = {
  /** Which side: the one paid, or the one received. */
  side: "from" | "to";
  label: string;
  /** Right of the label: the balance to fill from, or where the side lands. */
  aside?: React.ReactNode;
  /** The typed amount on the side paid, the estimate on the side received. */
  amount: React.ReactNode;
  /** Whether ZEC is this side: its chip is fixed, the other one opens the picker. */
  isZec: boolean;
  token: TokenEntryType | null;
  onPick?: () => void;
  pickDisabled?: boolean;
  pickLabel?: string;
  footStart?: React.ReactNode;
  footEnd?: React.ReactNode;
  invalid?: boolean;
};

/**
 * One side of the swap: what is paid or received, how much, and in which
 * asset. ZEC is one side of every swap, so its chip is fixed and carries no
 * caret; the other side's chip opens the asset picker.
 */
const SwapLeg: React.FC<SwapLegProps> = ({
  side,
  label,
  aside,
  amount,
  isZec,
  token,
  onPick,
  pickDisabled,
  pickLabel,
  footStart,
  footEnd,
  invalid,
}) => {
  const entry = isZec ? ZEC_TOKEN_ENTRY : token;
  const symbol = isZec ? "ZEC" : (token?.ticker ?? token?.symbol ?? "—");
  const chain = isZec ? "Zcash" : chainDisplayName(token?.chain ?? "") || (token?.chain ?? "");
  const chip = (
    <>
      <TokenLogo token={entry} size={24} surfaceColor="var(--bg-surface)" />
      <span className={styles.assetMeta}>
        <span className={styles.assetSymbol}>{symbol}</span>
        <span className={styles.assetChain}>{chain}</span>
      </span>
    </>
  );

  return (
    <div
      className={`${styles.leg} ${side === "from" ? styles.legFrom : styles.legTo} ${invalid ? styles.legInvalid : ""}`}
    >
      <div className={styles.legTop}>
        <span>{label}</span>
        {aside && <span className={styles.legAside}>{aside}</span>}
      </div>
      <div className={styles.legMid}>
        <div className={styles.legAmount}>{amount}</div>
        {isZec ? (
          <span className={`${styles.assetButton} ${styles.assetFixed}`}>{chip}</span>
        ) : (
          <button
            type="button"
            className={styles.assetButton}
            onClick={onPick}
            disabled={pickDisabled}
            aria-label={pickLabel}
          >
            {chip}
            <Icon icon={ChevronDownIcon} size="sm" />
          </button>
        )}
      </div>
      <div className={styles.legFoot}>
        <span>{footStart}</span>
        <span>{footEnd}</span>
      </div>
    </div>
  );
};

export default SwapLeg;
