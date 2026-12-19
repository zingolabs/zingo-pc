import React, { useCallback, useContext, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { HistoryIcon, SearchXIcon } from "lucide-react";
import styles from "./History.module.css";
import tableStyles from "./components/TransferTable.module.css";
import { ValueTransferClass, ValueTransferKindEnum } from "../appstate";
import { useFreshTxids } from "../sideBar/freshRows";
import TransferRow, { TransferTableHead, type TransferItem } from "./components/TransferRow";
import SwapDrawer from "./components/SwapDrawer";
import TransferDrawer from "./components/TransferDrawer";
import { matchesAllWords } from "../../utils/textSearch";
import { formatMonth } from "../../utils/dates";
import { useRecipientNames } from "../../utils/reverseNames";
import { swapRecordSearchText, valueTransferSearchText } from "./historySearchText";
import { ContextApp } from "../../context/ContextAppState";
import { addressNames } from "../addressBook/AddressbookImpl";
import { useSwapRecords, useValueTransfersWithSwaps } from "../../context/ContextSwapService";
import { swapGroupOf, swapTxidIndex } from "../../swap";
import SwapDetailModal from "../swap/SwapDetailModal";
import type { SwapRecordType } from "../../swap";
import type { SwapAssetType } from "../../swap/types/SwapAssetType";
import { otherAsset } from "../swap/swapAssets";
import routes from "../../constants/routes.json";
import { useI18n } from "../../i18n/i18n";
import Screen from "../ui/Screen";
import { Card } from "../ui/Card";
import Segmented from "../ui/Segmented";
import SearchField from "../ui/SearchField";
import { Switch } from "../ui/Choice";
import Button from "../ui/Button";
import AlertBanner from "../ui/AlertBanner";
import { EmptyState } from "../ui/EmptyState";

/** How many rows a page of history holds; Load more adds another. */
const PAGE = 100;

type Filter = "all" | "received" | "sent" | "swap" | "shield" | "memo";

type HistoryProps = {
  /** Finishes a sale's deposit that stopped after its deshield. */
  resumeSwapDeposit?: (opReturnTxId?: string) => Promise<string[]>;
};

/**
 * One item per line. zingolib reports a send to several recipients as one
 * transfer per recipient of the same transaction; they read as one send, with
 * its recipients in the detail. Keyed by what a line is, not where it sits, so
 * an arriving transfer does not remount every row below it.
 */
function toItems(vts: ValueTransferClass[]): TransferItem[] {
  const items: TransferItem[] = [];
  const sendOf = new Map<string, TransferItem>();
  const seen = new Map<string, number>();
  for (const vt of vts) {
    if (vt.type === ValueTransferKindEnum.sent && vt.txid) {
      const send = sendOf.get(vt.txid);
      if (send) {
        send.recipients = [...(send.recipients ?? [send.vt]), vt];
        continue;
      }
    }
    const base = `${vt.type}-${vt.txid}-${vt.address ?? ""}-${vt.swapRecordId ?? ""}`;
    const repeat = seen.get(base) ?? 0;
    seen.set(base, repeat + 1);
    const item: TransferItem = { key: repeat === 0 ? base : `${base}-${repeat}`, vt };
    if (vt.type === ValueTransferKindEnum.sent && vt.txid) sendOf.set(vt.txid, item);
    items.push(item);
  }
  return items;
}

const History: React.FC<HistoryProps> = ({ resumeSwapDeposit }) => {
  const { t, language } = useI18n();
  const navigate = useNavigate();
  const { valueTransfers, info, addressBook, fetchError, removeSwapRecord, currentWallet } = useContext(ContextApp);

  const [query, setQuery] = useState<string>("");
  const [filter, setFilter] = useState<Filter>("all");
  // Grouped by default: a swap reads as one line, its deposit, hop, refund or
  // delivery inside its detail. Only offered while the wallet has swaps.
  const [groupBySwap, setGroupBySwap] = useState<boolean>(true);
  const [shownCount, setShownCount] = useState<number>(PAGE);
  const [openKey, setOpenKey] = useState<string | null>(null);
  /** A swap row opens its summary first; this is its full detail, asked for from there. */
  const [swapDetail, setSwapDetail] = useState<boolean>(false);

  const swapRecords = useSwapRecords();
  const freshTxids = useFreshTxids("history");
  const mergedValueTransfers = useValueTransfersWithSwaps(valueTransfers);
  const contactOf = useMemo(() => addressNames(addressBook), [addressBook]);
  const networkNames = useRecipientNames(valueTransfers, contactOf, currentWallet?.chain_name);
  const nameOf = useCallback(
    (address: string | undefined): string | undefined =>
      address ? contactOf.get(address) || networkNames.get(address) : undefined,
    [contactOf, networkNames],
  );

  const hasSwaps = swapRecords.length > 0;
  const grouping = hasSwaps && groupBySwap;
  const swapIndex = useMemo(() => swapTxidIndex(swapRecords), [swapRecords]);

  const swapsById = useMemo(() => new Map(swapRecords.map((record) => [record.recordId, record])), [swapRecords]);
  const swapAssetOf = (vt: ValueTransferClass): SwapAssetType | undefined => {
    const record = vt.swapRecordId ? swapsById.get(vt.swapRecordId) : undefined;
    return record ? otherAsset(record) : undefined;
  };

  // Built once per list rather than once per keystroke: the text a row can be
  // matched on does not change while the user types.
  const searchTexts = useMemo(() => {
    return mergedValueTransfers.map((vt: ValueTransferClass) => {
      const record = vt.swapRecordId ? swapsById.get(vt.swapRecordId) : undefined;
      const own = valueTransferSearchText(vt, nameOf(vt.address));
      return record ? `${own} ${swapRecordSearchText(record)}` : own;
    });
  }, [mergedValueTransfers, nameOf, swapsById]);

  // Searched and filtered before the page is cut, so both reach the whole
  // history rather than the rows already loaded.
  const items: TransferItem[] = useMemo(() => {
    const searching = query.trim() !== "";
    const kept = mergedValueTransfers.filter((vt: ValueTransferClass, index: number) => {
      const isSwap = vt.type === ValueTransferKindEnum.swap;
      const swapLeg = !isSwap && !!swapGroupOf(vt, swapIndex);
      if (grouping && swapLeg) return false;
      if (searching && !matchesAllWords(searchTexts[index], query)) return false;
      switch (filter) {
        case "received":
          return vt.type === ValueTransferKindEnum.received;
        case "sent":
          // A TEX send's first step is part of that send.
          return vt.type === ValueTransferKindEnum.sent || vt.type === ValueTransferKindEnum.texDeshield;
        case "swap":
          return isSwap || swapLeg;
        case "shield":
          return vt.type === ValueTransferKindEnum.shield;
        case "memo":
          return !!vt.memos?.some((m) => !!m);
        default:
          return true;
      }
    });
    return toItems(kept);
  }, [mergedValueTransfers, searchTexts, query, filter, grouping, swapIndex]);

  const shown: TransferItem[] = useMemo(() => items.slice(0, shownCount), [items, shownCount]);
  const remaining: number = items.length - shown.length;

  const openIndex: number = openKey === null ? -1 : shown.findIndex((i) => i.key === openKey);
  const openItem: TransferItem | undefined = openIndex >= 0 ? shown[openIndex] : undefined;
  // A swap row opens its own detail: its fields are the record's, not zingolib's.
  // Read from `swapRecords` on every render so a poller tick reaches it.
  const openSwap: SwapRecordType | undefined =
    openItem?.vt.type === ValueTransferKindEnum.swap
      ? swapRecords.find((r) => r.recordId === openItem.vt.swapRecordId)
      : undefined;

  const close = useCallback(() => {
    setOpenKey(null);
    setSwapDetail(false);
  }, []);

  /** Steps the open detail to its neighbour in the list on screen, swap or transfer. */
  const move = useCallback(
    (delta: number) => {
      const next = openIndex + delta;
      if (openIndex < 0 || next < 0 || next >= shown.length) return;
      setOpenKey(shown[next].key);
    },
    [openIndex, shown],
  );

  const removeSwap = useCallback(
    async (record: SwapRecordType) => {
      close();
      try {
        await removeSwapRecord(record);
      } catch (error) {
        console.error(`History: removing the swap record failed ${error}`);
      }
    },
    [close, removeSwapRecord],
  );

  const clearSearch = () => {
    setQuery("");
    setFilter("all");
  };

  const rows: React.ReactNode[] = [];
  let lastMonth = "";
  for (const item of shown) {
    const month = item.vt.time ? formatMonth(item.vt.time, language) : "";
    if (month !== lastMonth) {
      rows.push(
        <tr key={`month-${month}-${item.key}`} className={tableStyles.month}>
          <td colSpan={5}>{month}</td>
        </tr>,
      );
      lastMonth = month;
    }
    rows.push(
      <TransferRow
        key={item.key}
        item={item}
        contact={nameOf(item.vt.address)}
        active={item.key === openKey}
        onOpen={() => {
          setSwapDetail(false);
          setOpenKey(item.key);
        }}
        swapAsset={swapAssetOf(item.vt)}
        fresh={freshTxids.has(item.vt.txid)}
      />,
    );
  }

  return (
    <Screen title={t("history.title")}>
      {!!fetchError?.error && <AlertBanner tone="danger">{`${fetchError.command}: ${fetchError.error}`}</AlertBanner>}
      <div className={styles.toolbar}>
        <SearchField
          className={styles.search}
          label={t("history.search")}
          placeholder={t("history.search-placeholder")}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setShownCount(PAGE);
          }}
        />
        <Segmented<Filter>
          label={t("dashboard.filters")}
          value={filter}
          onChange={(next) => {
            setFilter(next);
            setShownCount(PAGE);
          }}
          options={[
            { value: "all", label: t("history.filter-all") },
            { value: "received", label: t("dashboard.filter-received") },
            { value: "sent", label: t("dashboard.filter-sent") },
            { value: "swap", label: t("history.filter-swaps") },
            { value: "shield", label: t("history.filter-shield") },
            { value: "memo", label: t("dashboard.filter-memos") },
          ]}
        />
        {hasSwaps && (
          <label className={styles.groupSwitch} title={t("history.group-hint")}>
            <span>{t("history.group-swaps")}</span>
            <Switch checked={groupBySwap} onChange={setGroupBySwap} label={t("history.group-swaps")} />
          </label>
        )}
      </div>

      <Card className={styles.listCard}>
        {mergedValueTransfers.length === 0 ? (
          <EmptyState
            icon={HistoryIcon}
            title={t("history.empty-title")}
            action={
              <Button variant="secondary" size="small" onClick={() => navigate(routes.RECEIVE)}>
                {t("history.empty-receive", { currency: info.currencyName })}
              </Button>
            }
          >
            {t("history.empty-text", { currency: info.currencyName })}
          </EmptyState>
        ) : items.length === 0 ? (
          <EmptyState
            icon={SearchXIcon}
            title={t("history.no-match-title")}
            action={
              <Button variant="secondary" size="small" onClick={clearSearch}>
                {t("history.clear-search")}
              </Button>
            }
          >
            {t("history.no-match-text")}
          </EmptyState>
        ) : (
          <>
            <div className={tableStyles.tableWrap}>
              <table className={tableStyles.table}>
                <TransferTableHead />
                <tbody>{rows}</tbody>
              </table>
            </div>
            {remaining > 0 && (
              <div className={styles.loadMore}>
                <Button variant="secondary" size="small" onClick={() => setShownCount((n) => n + PAGE)}>
                  {t("history.load-more", { n: remaining })}
                </Button>
              </div>
            )}
          </>
        )}
      </Card>

      {!!openItem && !!openSwap && !swapDetail && (
        <SwapDrawer
          vt={openItem.vt}
          record={openSwap}
          index={openIndex}
          length={shown.length}
          move={move}
          onClose={close}
          onViewDetails={() => setSwapDetail(true)}
          contactOf={contactOf}
          networkNames={networkNames}
        />
      )}

      {!!openItem && !!openSwap && swapDetail && (
        <SwapDetailModal
          record={openSwap}
          index={openIndex}
          length={shown.length}
          moveDetail={move}
          modalIsOpen
          closeModal={close}
          onRemove={removeSwap}
          resumeSwapDeposit={resumeSwapDeposit}
        />
      )}

      {!!openItem && openItem.vt.type !== ValueTransferKindEnum.swap && (
        <TransferDrawer
          item={openItem}
          index={openIndex}
          length={shown.length}
          move={move}
          onClose={close}
          contactOf={contactOf}
          networkNames={networkNames}
        />
      )}
    </Screen>
  );
};

export default History;
