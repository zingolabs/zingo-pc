import React from "react";
import Icon from "../ui/Icon";
import { ArrowLeftRightIcon } from "lucide-react";

import cstyles from "./Common.module.css";
import type { UsdAmount } from "./useUsdAmount";
import type { FiatCode } from "../../price/fiatCurrencies";

/**
 * The switch inside a ZEC amount field that makes it take the chosen fiat, or ZEC
 * again. It names the currency being typed, so the field never leaves the
 * user guessing which one the number is in. Disabled without a price.
 */
const AmountCurrencyToggle: React.FC<{ amount: UsdAmount; currencyName: string; fiatCurrency: FiatCode }> = ({
  amount,
  currencyName,
  fiatCurrency,
}) => {
  const unit = amount.usdMode ? fiatCurrency : currencyName;
  const title = !amount.canUseUsd
    ? `Typing the amount in ${fiatCurrency} needs the current price`
    : amount.usdMode
      ? `Type the amount in ${currencyName}`
      : `Type the amount in ${fiatCurrency}`;
  return (
    <button
      type="button"
      className={cstyles.fieldaction}
      aria-label={title}
      title={title}
      disabled={!amount.canUseUsd && !amount.usdMode}
      onClick={amount.toggle}
      style={{ fontWeight: 700, whiteSpace: "nowrap", opacity: amount.canUseUsd || amount.usdMode ? 1 : 0.4 }}
    >
      {unit} <Icon icon={ArrowLeftRightIcon} />
    </button>
  );
};

export default AmountCurrencyToggle;
