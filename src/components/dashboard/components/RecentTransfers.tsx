import React, { useCallback, useContext, useMemo, useState } from "react";
import { ContextApp } from "../../../context/ContextAppState";
import { useSwapRecords } from "../../../context/ContextSwapService";
import type { SwapAssetType } from "../../../swap/types/SwapAssetType";
import { otherAsset } from "../../swap/swapAssets";
import { addressNames } from "../../addressBook/AddressbookImpl";
import { useValueTransfersWithSwaps } from "../../../context/ContextSwapService";
import { ValueTransferClass, ValueTransferKindEnum } from "../../appstate";
import { useI18n } from "../../../i18n/i18n";
import { useRecipientNames } from "../../../utils/reverseNames";
import { Card } from "../../ui/Card";
import Button from "../../ui/Button";
import Segmented from "../../ui/Segmented";
import TransferRow, { TransferItem, TransferTableHead } from "../../history/components/TransferRow";
import SwapDrawer from "../../history/components/SwapDrawer";
import TransferDrawer from "../../history/components/TransferDrawer";
import SwapDetailModal from "../../swap/SwapDetailModal";
import type { SwapRecordType } from "../../../swap";
import tableStyles from "../../history/components/TransferTable.module.css";
import styles from "../Dashboard.module.css";

/** How many transfers the Dashboard lists; History has the rest. */
const SHOWN = 5;

type Filter = "all" | "received" | "sent" | "swap" | "memo";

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

type RecentTransfersProps = {
  navigateToHistory: () => void;
  resumeSwapDeposit?: (opReturnTxId?: string) => Promise<string[]>;
};

/** The latest transfers, swaps included, with a filter and a way into History. */
const RecentTransfers = ({ navigateToHistory, resumeSwapDeposit }: RecentTransfersProps) => {
  const { t } = useI18n();
  const { valueTransfers, addressBook, currentWallet, removeSwapRecord } = useContext(ContextApp);
  const [filter, setFilter] = useState<Filter>("all");

  // Swaps moved the user's money too, so they belong here as in History.
  const transfers = useValueTransfersWithSwaps(valueTransfers);
  const swapRecords = useSwapRecords();
  const swapAssetOf = useMemo(() => {
    const byId = new Map(swapRecords.map((record) => [record.recordId, record]));
    return (vt: ValueTransferClass): SwapAssetType | undefined => {
      const record = vt.swapRecordId ? byId.get(vt.swapRecordId) : undefined;
      return record ? otherAsset(record) : undefined;
    };
  }, [swapRecords]);
  const contactOf = useMemo(() => addressNames(addressBook), [addressBook]);
  const listed = useMemo(() => transfers.filter((vt) => matches(vt, filter)).slice(0, SHOWN), [transfers, filter]);
  const shown: TransferItem[] = useMemo(
    () => listed.map((vt, index) => ({ key: `${vt.txid}-${index}`, vt })),
    [listed],
  );
  const networkNames = useRecipientNames(listed, contactOf, currentWallet?.chain_name);

  // A row opens the same detail as in History, stepping through these rows.
  const [openKey, setOpenKey] = useState<string | null>(null);
  /** A swap row opens its summary first; this is its full detail, asked for from there. */
  const [swapDetail, setSwapDetail] = useState<boolean>(false);
  const openIndex: number = openKey === null ? -1 : shown.findIndex((i) => i.key === openKey);
  const openItem: TransferItem | undefined = openIndex >= 0 ? shown[openIndex] : undefined;
  const openSwap: SwapRecordType | undefined =
    openItem?.vt.type === ValueTransferKindEnum.swap
      ? swapRecords.find((r) => r.recordId === openItem.vt.swapRecordId)
      : undefined;
  const close = useCallback(() => {
    setOpenKey(null);
    setSwapDetail(false);
  }, []);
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
        console.error(`Dashboard: removing the swap record failed ${error}`);
      }
    },
    [close, removeSwapRecord],
  );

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
        <div className={tableStyles.tableWrap}>
          <table className={tableStyles.table}>
            <TransferTableHead />
            <tbody>
              {shown.length === 0 && (
                <tr>
                  <td colSpan={5} className={tableStyles.emptyRow}>
                    {t("dashboard.no-match")}
                  </td>
                </tr>
              )}
              {shown.map((item) => (
                <TransferRow
                  key={item.key}
                  item={item}
                  contact={
                    item.vt.address ? contactOf.get(item.vt.address) || networkNames.get(item.vt.address) : undefined
                  }
                  swapAsset={swapAssetOf(item.vt)}
                  active={item.key === openKey}
                  onOpen={() => {
                    setSwapDetail(false);
                    setOpenKey(item.key);
                  }}
                />
              ))}
            </tbody>
          </table>
        </div>
      )}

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
    </Card>
  );
};

export default RecentTransfers;
