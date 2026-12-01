import Utils from "../utils/utils";
import { FiatCode, FiatValue } from "./fiatCurrencies";

/** How many units of `currency` one US dollar buys. */
export type UsdRate = { currency: FiatCode; perUsd: number };

const IN_USD: UsdRate = { currency: "USD", perUsd: 1 };

/** The rate a live USD value is shown at: the ratio of the two current ZEC prices, 0 while either is missing. */
export const usdRate = (fiat: FiatValue, zecPriceUsd: number): UsdRate =>
  fiat.currency === "USD"
    ? IN_USD
    : {
        currency: fiat.currency,
        perUsd: fiat.price > 0 && zecPriceUsd > 0 ? fiat.price / zecPriceUsd : 0,
      };

/** A live USD value written in the rate's currency. */
export const formatFromUsd = (usd: number, rate: UsdRate): string =>
  Utils.getZecToFiatString({ currency: rate.currency, price: rate.perUsd }, usd);
