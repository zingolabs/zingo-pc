import React from "react";
import { ShieldCheckIcon, TriangleAlertIcon } from "lucide-react";

import styles from "./Swap.module.css";
import Icon from "../ui/Icon";
import { Badge } from "../ui/Badge";
import { useI18n } from "../../i18n/i18n";
import type { Translate } from "../../i18n/i18n";
import { formatAmountForDisplay, providerCustody, providerRequiresMemo, providerShortLabel } from "../../swap";
import type { RouteOptionType, SwapKitProviderEnum, UnavailableProviderType } from "../../swap";

/** Under half a basis point a route is at market, as `describeCostVsMarket` has it. */
const AT_MARKET_BPS = 0.5;

/** A route's price against the market, fees included, in the user's language. */
export function costVsMarketText(bps: number | undefined, t: Translate): string {
  if (typeof bps !== "number" || !Number.isFinite(bps)) return "";
  if (Math.abs(bps) < AT_MARKET_BPS) return t("swap.msg-at-market");
  const percent = (Math.abs(bps) / 100).toFixed(2);
  return t(bps < 0 ? "swap.msg-below-market" : "swap.msg-above-market", { percent });
}

/** Who holds the deposit, as a short word and the sentence that explains it. */
export function custodyText(provider: SwapKitProviderEnum, t: Translate): { label: string; title: string } | null {
  const custody = providerCustody(provider);
  if (!custody) return null;
  return custody.label === "vault"
    ? { label: t("swap.custody-vault"), title: t("swap.custody-vault-title") }
    : { label: t("swap.custody-operator"), title: t("swap.custody-operator-title") };
}

type SwapRoutesProps = {
  routes: readonly RouteOptionType[];
  /** Supported providers that returned no route, and what they said about why. */
  unavailable: readonly UnavailableProviderType[];
  selectedRouteId: string;
  onSelect: (routeId: string) => void;
  isOutbound: boolean;
  /** The symbol the routes are denominated in, from the quote they came in. */
  receiveSymbol: string;
  /** The symbol fees are read in on a sale: the asset being parted with. */
  sellSymbol: string;
  /** Whether a route through this provider lands the ZEC shielded. */
  isShielded: (provider: SwapKitProviderEnum) => boolean;
};

/**
 * The routes a quote returned, side by side, and the providers that returned
 * none with their reasons.
 *
 * Providers differ on more than the headline figure: what arrives, what is
 * guaranteed to arrive, how long it takes, and what it costs. Each row shows
 * all four so the largest number is not mistaken for the best route. The fee
 * is read in the asset the user is parting with on a sale and in the one
 * arriving on a purchase, the side they are counting in each case.
 *
 * The providers that returned nothing come after a rule, inert: a quote that
 * offers one route looks the same whether the others do not trade the pair or
 * merely want a larger amount, and only one of those is something the user can
 * act on.
 */
const SwapRoutes: React.FC<SwapRoutesProps> = ({
  routes,
  unavailable,
  selectedRouteId,
  onSelect,
  isOutbound,
  receiveSymbol,
  sellSymbol,
  isShielded,
}) => {
  const { t } = useI18n();

  return (
    <div className={styles.quotes}>
      {routes.map((route) => {
        const selected = route.routeId === selectedRouteId;
        const fee = isOutbound ? route.totalFeesInSellAsset : route.totalFeesInReceiveAsset;
        const feeSymbol = isOutbound ? sellSymbol : receiveSymbol;
        const custody = custodyText(route.provider, t);
        const cost = costVsMarketText(route.costVsMarketBps, t);
        // Buying ZEC, the other wallet pays: to an address alone, or with a
        // memo that exchanges cannot add.
        const needsMemo = !isOutbound && providerRequiresMemo(route.provider);
        const sub = [
          t("swap.at-least", { amount: `${formatAmountForDisplay(route.minReceiveAmount)} ${receiveSymbol}` }),
          route.estimatedTimeText ?? "",
          fee ? t("swap.fee-short", { fee: `${formatAmountForDisplay(fee)} ${feeSymbol}` }) : "",
        ].filter(Boolean);

        return (
          <button
            key={route.routeId}
            type="button"
            className={`${styles.quote} ${selected ? styles.quoteSelected : ""}`}
            aria-pressed={selected}
            onClick={() => onSelect(route.routeId)}
          >
            <span className={styles.quoteTop}>
              <span className={styles.quoteProvider}>
                <span>{providerShortLabel(route.provider)}</span>
                {!!custody && (
                  <span className={styles.custody} title={custody.title}>
                    {custody.label}
                  </span>
                )}
                {route.tags?.includes("RECOMMENDED") && <Badge tone="accent">{t("swap.optimal")}</Badge>}
                {isShielded(route.provider) && (
                  <Badge tone="accent" icon={ShieldCheckIcon}>
                    {t("swap.routes-shielded")}
                  </Badge>
                )}
                {!isOutbound && !needsMemo && <Badge tone="contact">{t("swap.pay-address-only")}</Badge>}
              </span>
              <span className={styles.quoteOut}>
                {formatAmountForDisplay(route.expectedReceiveAmount)} {receiveSymbol}
              </span>
            </span>
            <span className={styles.quoteSub}>{sub.join(" · ")}</span>
            {!!cost && <span className={styles.quoteSub}>{cost}</span>}
            {/* The provider's own warning, usually about volatile conditions
                on the route. Shown rather than summarised: it is the
                provider's statement about its own risk. */}
            {!!route.warningsText && <span className={styles.quoteWarn}>{route.warningsText}</span>}
            {needsMemo && (
              <span className={styles.quoteWarn}>
                <Icon icon={TriangleAlertIcon} size="sm" />
                {t("swap.routes-needs-memo")}
              </span>
            )}
          </button>
        );
      })}

      {unavailable.length > 0 && (
        <>
          {routes.length > 0 && <hr className={styles.quoteDivider} />}
          {unavailable.map((entry) => (
            <div key={entry.provider} className={styles.quoteUnavailable}>
              <span className={styles.quoteTop}>
                <span>{providerShortLabel(entry.provider)}</span>
                <span className={styles.quoteUnavailableTag}>{t("swap.routes-unavailable")}</span>
              </span>
              <span className={styles.quoteSub}>{entry.reason}</span>
            </div>
          ))}
        </>
      )}
    </div>
  );
};

export default SwapRoutes;
