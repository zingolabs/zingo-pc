import React, { useContext, useMemo, useState } from "react";
import {
  ArrowDownLeftIcon,
  ArrowRightLeftIcon,
  ArrowUpRightIcon,
  Clock3Icon,
  LayersIcon,
  LucideIcon,
  RepeatIcon,
  ShieldCheckIcon,
} from "lucide-react";
import { ContextApp } from "../../../context/ContextAppState";
import { useValueTransfersWithSwaps } from "../../../context/ContextSwapService";
import {
  ValueTransferClass,
  ValueTransferKindEnum,
  ValueTransferPoolEnum,
  ValueTransferStatusEnum,
} from "../../appstate";
import { useI18n } from "../../../i18n/i18n";
import { swapRowLabel } from "../../../swap";
import Utils from "../../../utils/utils";
import { Card } from "../../ui/Card";
import { StatusPill } from "../../ui/Badge";
import Button from "../../ui/Button";
import Icon from "../../ui/Icon";
import Segmented from "../../ui/Segmented";
import styles from "../Dashboard.module.css";

/** How many transfers the Dashboard lists; History has the rest. */
const SHOWN = 5;

type Filter = "all" | "received" | "sent" | "swap" | "memo";

const KIND_ICON: Record<ValueTransferKindEnum, LucideIcon> = {
  [ValueTransferKindEnum.received]: ArrowDownLeftIcon,
  [ValueTransferKindEnum.sent]: ArrowUpRightIcon,
  [ValueTransferKindEnum.shield]: ShieldCheckIcon,
  [ValueTransferKindEnum.swap]: ArrowRightLeftIcon,
  [ValueTransferKindEnum.memoToSelf]: RepeatIcon,
  [ValueTransferKindEnum.sendToSelf]: RepeatIcon,
  [ValueTransferKindEnum.rejection]: ArrowUpRightIcon,
  [ValueTransferKindEnum.migration]: LayersIcon,
};

const POOL_FG: Record<ValueTransferPoolEnum, string> = {
  [ValueTransferPoolEnum.ironwood]: "var(--fg-ironwood)",
  [ValueTransferPoolEnum.orchard]: "var(--fg-orchard)",
  [ValueTransferPoolEnum.sapling]: "var(--fg-sapling)",
  [ValueTransferPoolEnum.transparent]: "var(--fg-transparent)",
};

const matches = (vt: ValueTransferClass, filter: Filter): boolean => {
  switch (filter) {
    case "received":
      return vt.type === ValueTransferKindEnum.received;
    case "sent":
      return vt.type === ValueTransferKindEnum.sent;
    case "swap":
      return vt.type === ValueTransferKindEnum.swap;
    case "memo":
      return !!vt.memos?.some((m) => !!m);
    default:
      return true;
  }
};

const shorten = (s: string): string => (s.length > 20 ? `${s.slice(0, 8)}…${s.slice(-8)}` : s);

type RecentTransfersProps = {
  navigateToHistory: () => void;
};

/** The latest transfers, swaps included, with a filter and a way into History. */
const RecentTransfers = ({ navigateToHistory }: RecentTransfersProps) => {
  const { t, language } = useI18n();
  const { valueTransfers, info, fiat } = useContext(ContextApp);
  const [filter, setFilter] = useState<Filter>("all");

  // Swaps moved the user's money too, so they belong here as in History.
  const transfers = useValueTransfersWithSwaps(valueTransfers);
  const shown = useMemo(() => transfers.filter((vt) => matches(vt, filter)).slice(0, SHOWN), [transfers, filter]);

  // Fiat only where there is a ZEC/USD price to read it from.
  const pastFiat: boolean = info.currencyName === "ZEC" && fiat.currency === "USD";

  const poolName: Record<ValueTransferPoolEnum, string> = {
    [ValueTransferPoolEnum.ironwood]: t("pools.ironwood-title"),
    [ValueTransferPoolEnum.orchard]: t("pools.orchard-title"),
    [ValueTransferPoolEnum.sapling]: t("pools.sapling-title"),
    [ValueTransferPoolEnum.transparent]: t("pools.transparent-title"),
  };

  const when = (seconds: number): string => {
    const date = new Date(seconds * 1000);
    const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    const diff = Math.round((day(new Date()) - day(date)) / 86_400_000);
    const time = date.toLocaleTimeString(language, { hour: "2-digit", minute: "2-digit" });
    if (diff === 0) return t("dashboard.today", { time });
    if (diff === 1) return t("dashboard.yesterday", { time });
    return date.toLocaleDateString(language, { day: "numeric", month: "short" });
  };

  return (
    <Card>
      <div className={styles.cardHead}>
        <div className={styles.cardTitleRow}>
          <h2 className={styles.cardTitle}>{t("dashboard.last-transactions")}</h2>
          {transfers.length > 0 && (
            <Button variant="text" size="small" onClick={navigateToHistory}>
              {t("dashboard.see-more")} →
            </Button>
          )}
        </div>
        {transfers.length > 0 && (
          <Segmented<Filter>
            label={t("dashboard.filters")}
            value={filter}
            onChange={setFilter}
            options={[
              { value: "all", label: t("history.filter-all") },
              { value: "received", label: t("dashboard.filter-received") },
              { value: "sent", label: t("dashboard.filter-sent") },
              { value: "swap", label: t("history.filter-swaps") },
              { value: "memo", label: t("dashboard.filter-memos") },
            ]}
          />
        )}
      </div>

      {transfers.length === 0 ? (
        <div className={styles.emptyRow}>{t("dashboard.no-transactions")}</div>
      ) : (
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th>{t("history.transaction")}</th>
                <th>{t("history.pool")}</th>
                <th>{t("history.tx-date")}</th>
                <th>{t("swap.detail-status")}</th>
                <th className={styles.right}>{t("history.amount")}</th>
              </tr>
            </thead>
            <tbody>
              {shown.length === 0 && (
                <tr>
                  <td colSpan={5} className={styles.emptyRow}>
                    {t("dashboard.no-match")}
                  </td>
                </tr>
              )}
              {shown.map((vt, index) => {
                const failed: boolean = vt.status === ValueTransferStatusEnum.failed;
                const confirmed: boolean = vt.status === ValueTransferStatusEnum.confirmed;
                const isSwap: boolean = vt.type === ValueTransferKindEnum.swap;
                // A swap row carries the counterparty asset: its own unit and
                // its own quote-time price.
                const unit: string = isSwap ? (vt.swapAssetTicker ?? "") : info.currencyName;
                const price: number = isSwap ? (vt.swapUsdUnitPrice ?? 0) : vt.zec_price || 0;
                const pools: ValueTransferPoolEnum[] =
                  (vt.type === ValueTransferKindEnum.received ? vt.poolsReceived : vt.poolsSentFrom) ?? [];
                const icon: LucideIcon =
                  !failed && !confirmed && !isSwap ? Clock3Icon : (KIND_ICON[vt.type] ?? ArrowUpRightIcon);
                const sub: string = vt.address ? shorten(vt.address) : shorten(vt.txid);
                return (
                  <tr key={`${vt.txid}-${index}`}>
                    <td>
                      <div className={styles.typeCell}>
                        <span className={`${styles.txIcon} ${failed ? styles.txIconDanger : ""}`}>
                          <Icon icon={icon} size="md" />
                        </span>
                        <div>
                          <div className={styles.txName}>
                            {/* A swap's state is its own; the same call History makes. */}
                            {isSwap
                              ? swapRowLabel(vt.swapStatus, {
                                  refunding: vt.swapRefunding,
                                  depositSent: vt.swapDepositSent,
                                })
                              : Utils.VTTypeWithConfirmations(vt.type, vt.status, vt.confirmations)}
                            {!!vt.memos?.some((m) => !!m) && (
                              <span className={styles.txMemo}> · {t("history.tx-memo")}</span>
                            )}
                          </div>
                          <div className={styles.txSub}>{sub}</div>
                        </div>
                      </div>
                    </td>
                    <td>
                      {pools.map((p, i) => (
                        <React.Fragment key={p}>
                          {i > 0 && <span className={styles.muted}> · </span>}
                          <span className={styles.poolLabel} style={{ color: POOL_FG[p] }}>
                            {poolName[p]}
                          </span>
                        </React.Fragment>
                      ))}
                    </td>
                    <td className={styles.date}>{vt.time ? when(vt.time) : ""}</td>
                    <td>
                      <StatusPill tone={failed ? "danger" : confirmed ? "accent" : "warning"}>
                        ●{" "}
                        {failed
                          ? t("history.state-failed")
                          : confirmed
                            ? t("history.confirmed")
                            : t("dashboard.pending")}
                      </StatusPill>
                    </td>
                    <td>
                      {/* The amount is never red, not even for a failed transfer:
                          the pill says it failed, the struck figure says it did
                          not move. */}
                      <div
                        className={`${styles.txAmount} ${
                          failed ? styles.txStruck : vt.type === ValueTransferKindEnum.received ? styles.txIn : ""
                        }`}
                      >
                        {Utils.maxPrecisionTrimmed(vt.amount)} {unit}
                      </div>
                      {pastFiat && <div className={styles.txUsd}>{Utils.getZecToUsdString(price, vt.amount)}</div>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
};

export default RecentTransfers;
