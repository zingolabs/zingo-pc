import React, { useContext } from "react";
import {
  ArrowDownLeftIcon,
  ArrowRightLeftIcon,
  ArrowUpRightIcon,
  Clock3Icon,
  type LucideIcon,
  RepeatIcon,
  ShieldCheckIcon,
} from "lucide-react";
import { ContextApp } from "../../../context/ContextAppState";
import { ValueTransferClass, ValueTransferKindEnum, ValueTransferPoolEnum } from "../../appstate";
import { useI18n } from "../../../i18n/i18n";
import { providerShortLabel, type SwapKitProviderEnum } from "../../../swap";
import Utils from "../../../utils/utils";
import { formatWhen } from "../../../utils/dates";
import { StatusPill } from "../../ui/Badge";
import Icon from "../../ui/Icon";
import ProviderIcon from "../../swap/ProviderIcon";
import TokenLogo from "../../swap/TokenLogo";
import { assetLogoEntry } from "../../swap/swapAssets";
import type { SwapAssetType } from "../../../swap/types/SwapAssetType";
import { TxMigrationIcon } from "../../ui/txIcons";
import { isMemoOnly, transferState, transferStateKey, transferTitleKey } from "../transferText";
import styles from "./TransferTable.module.css";
import { useDiscreet } from "../../common/useDiscreet";

/**
 * One line of the history: a transfer, or a send to several recipients, which
 * zingolib reports as one transfer per recipient of the same transaction.
 */
export type TransferItem = {
  key: string;
  vt: ValueTransferClass;
  /** Every recipient of a send to several, the first being `vt`. */
  recipients?: ValueTransferClass[];
};

export const KIND_ICON: Record<ValueTransferKindEnum, LucideIcon> = {
  [ValueTransferKindEnum.received]: ArrowDownLeftIcon,
  [ValueTransferKindEnum.sent]: ArrowUpRightIcon,
  [ValueTransferKindEnum.shield]: ShieldCheckIcon,
  [ValueTransferKindEnum.swap]: ArrowRightLeftIcon,
  [ValueTransferKindEnum.memoToSelf]: RepeatIcon,
  [ValueTransferKindEnum.sendToSelf]: RepeatIcon,
  [ValueTransferKindEnum.texDeshield]: RepeatIcon,
  [ValueTransferKindEnum.rejection]: ArrowUpRightIcon,
  [ValueTransferKindEnum.migration]: TxMigrationIcon,
};

export const POOL_FG: Record<ValueTransferPoolEnum, string> = {
  [ValueTransferPoolEnum.ironwood]: "var(--fg-ironwood)",
  [ValueTransferPoolEnum.orchard]: "var(--fg-orchard)",
  [ValueTransferPoolEnum.sapling]: "var(--fg-sapling)",
  [ValueTransferPoolEnum.transparent]: "var(--fg-transparent)",
};

export const POOL_KEY: Record<ValueTransferPoolEnum, string> = {
  [ValueTransferPoolEnum.ironwood]: "pools.ironwood-title",
  [ValueTransferPoolEnum.orchard]: "pools.orchard-title",
  [ValueTransferPoolEnum.sapling]: "pools.sapling-title",
  [ValueTransferPoolEnum.transparent]: "pools.transparent-title",
};

export const shorten = (s: string): string => (s.length > 20 ? `${s.slice(0, 8)}…${s.slice(-8)}` : s);

/** What the item moved: a send to several adds up its recipients. */
export const itemAmount = (item: TransferItem): number =>
  item.recipients ? item.recipients.reduce((sum, r) => sum + r.amount, 0) : item.vt.amount;

/** The sign the amount is read with: in, out, or a move inside the wallet. */
export const amountSign = (vt: ValueTransferClass): string =>
  vt.type === ValueTransferKindEnum.received
    ? "+"
    : vt.type === ValueTransferKindEnum.sent || vt.type === ValueTransferKindEnum.rejection
      ? "−"
      : "";

/** The column headings both lists share. */
export const TransferTableHead = () => {
  const { t } = useI18n();
  return (
    <thead>
      <tr>
        <th>{t("history.transaction")}</th>
        <th>{t("history.pool")}</th>
        <th>{t("history.tx-date")}</th>
        <th>{t("swap.detail-status")}</th>
        <th className={styles.right}>{t("history.amount")}</th>
      </tr>
    </thead>
  );
};

type TransferRowProps = {
  item: TransferItem;
  /** The contact the address is saved as. */
  contact?: string;
  /** Opens the transfer's detail; without it the row is only read. */
  onOpen?: () => void;
  /** The row whose detail is open. */
  active?: boolean;
  /** A swap's other asset, the one that is not ZEC, when its record is at hand. */
  swapAsset?: SwapAssetType;
  /** Received since History was last open: lit for a moment. */
  fresh?: boolean;
};

/** A transfer in the Dashboard's list and in History, swaps included. */
const TransferRow = ({ item, contact, onOpen, active = false, swapAsset, fresh = false }: TransferRowProps) => {
  const { t, language } = useI18n();
  const { hide } = useDiscreet();
  const { info, fiat } = useContext(ContextApp);
  const { vt } = item;
  const state = transferState(vt);
  const isSwap: boolean = vt.type === ValueTransferKindEnum.swap;
  // A swap row carries the counterparty asset: its own unit and its own
  // quote-time price. Pricing it at the ZEC rate would be a wrong number.
  const unit: string = isSwap ? (vt.swapAssetTicker ?? "") : info.currencyName;
  const price: number = isSwap ? (vt.swapUsdUnitPrice ?? 0) : vt.zec_price || 0;
  // The value at the time of the transfer, which is in USD: only shown while
  // the user reads amounts in USD, and only where there is a ZEC price.
  const pastFiat: boolean = info.currencyName === "ZEC" && fiat.currency === "USD";
  const amount: number = itemAmount(item);
  const pools: ValueTransferPoolEnum[] =
    (vt.type === ValueTransferKindEnum.received ? vt.poolsReceived : vt.poolsSentFrom) ?? [];
  const icon: LucideIcon = state === "pending" ? Clock3Icon : (KIND_ICON[vt.type] ?? ArrowUpRightIcon);
  const hasMemo: boolean = !!vt.memos?.some((m) => !!m);
  const sub: string = isSwap
    ? vt.swapProvider
      ? providerShortLabel(vt.swapProvider as SwapKitProviderEnum)
      : ""
    : item.recipients
      ? t("history.recipients", { n: item.recipients.length })
      : (contact ??
        (vt.address
          ? shorten(vt.address)
          : vt.type === ValueTransferKindEnum.shield || vt.type === ValueTransferKindEnum.migration
            ? t("history.internal-move")
            : shorten(vt.txid)));

  return (
    <tr
      className={`${onOpen ? styles.clickable : ""} ${active ? styles.active : ""} ${fresh ? styles.fresh : ""}`}
      onClick={onOpen}
    >
      <td>
        <div className={styles.typeCell}>
          <span className={`${styles.txIcon} ${state === "failed" ? styles.txIconDanger : ""}`}>
            <Icon icon={icon} size="md" />
            {/* The other asset of the swap; its provider is named under the title.
                Without its record, the provider's mark stands in. */}
            {isSwap && (
              <span className={styles.txIconBadge}>
                {swapAsset ? (
                  <TokenLogo token={assetLogoEntry(swapAsset)} size={14} surfaceColor="var(--bg-surface)" />
                ) : (
                  <ProviderIcon provider={vt.swapProvider} size={14} decorative />
                )}
              </span>
            )}
          </span>
          <div className={styles.txText}>
            {onOpen ? (
              <button
                type="button"
                className={styles.txName}
                aria-current={active || undefined}
                onClick={(e) => {
                  e.stopPropagation();
                  onOpen();
                }}
              >
                {t(transferTitleKey(vt))}
                {hasMemo && <span className={styles.txMemo}> · {t("history.tx-memo")}</span>}
              </button>
            ) : (
              <div className={styles.txName}>
                {t(transferTitleKey(vt))}
                {hasMemo && <span className={styles.txMemo}> · {t("history.tx-memo")}</span>}
              </div>
            )}
            <div className={styles.txSub}>{sub}</div>
          </div>
        </div>
      </td>
      <td>
        {pools.map((p, i) => (
          <React.Fragment key={p}>
            {i > 0 && <span className={styles.muted}> · </span>}
            <span className={styles.poolLabel} style={{ color: POOL_FG[p] }}>
              {t(POOL_KEY[p])}
            </span>
          </React.Fragment>
        ))}
      </td>
      <td className={styles.date}>{vt.time ? formatWhen(vt.time, language, t) : ""}</td>
      <td>
        <StatusPill tone={state === "failed" ? "danger" : state === "confirmed" ? "accent" : "warning"}>
          ● {t(transferStateKey(vt))}
        </StatusPill>
      </td>
      <td>
        {/* The amount is never red, not even for a failed transfer: the pill
            says it failed, the struck figure says it did not move. */}
        {isMemoOnly(vt) ? (
          <div className={`${styles.txAmount} ${styles.txNoFunds}`}>{t("history.no-funds")}</div>
        ) : (
          <>
            <div
              className={`${styles.txAmount} ${
                state === "failed" ? styles.txStruck : vt.type === ValueTransferKindEnum.received ? styles.txIn : ""
              }`}
            >
              {hide(`${amountSign(vt)}${Utils.maxPrecisionTrimmed(amount)} ${unit}`)}
            </div>
            {pastFiat && (
              <div className={styles.txUsd} title={t("history.usd-at-time")}>
                {hide(Utils.getZecToUsdString(price, amount))}
              </div>
            )}
          </>
        )}
      </td>
    </tr>
  );
};

export default React.memo(TransferRow);
