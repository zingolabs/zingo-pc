import React, { useContext, useMemo, useState } from "react";
import { ContextApp } from "../../../context/ContextAppState";
import { useSwapRecords } from "../../../context/ContextSwapService";
import type { SwapAssetType } from "../../../swap/types/SwapAssetType";
import { otherAsset } from "../../swap/swapAssets";
import { addressNames } from "../../addressBook/AddressbookImpl";
import { useValueTransfersWithSwaps } from "../../../context/ContextSwapService";
import { ValueTransferClass, ValueTransferKindEnum } from "../../appstate";
import { useI18n } from "../../../i18n/i18n";
import { Card } from "../../ui/Card";
import Button from "../../ui/Button";
import Segmented from "../../ui/Segmented";
import TransferRow, { TransferTableHead } from "../../history/components/TransferRow";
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
};

/** The latest transfers, swaps included, with a filter and a way into History. */
const RecentTransfers = ({ navigateToHistory }: RecentTransfersProps) => {
  const { t } = useI18n();
  const { valueTransfers, addressBook } = useContext(ContextApp);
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
  const shown = useMemo(() => transfers.filter((vt) => matches(vt, filter)).slice(0, SHOWN), [transfers, filter]);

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
              {shown.map((vt: ValueTransferClass, index: number) => (
                <TransferRow
                  key={`${vt.txid}-${index}`}
                  item={{ key: `${vt.txid}-${index}`, vt }}
                  contact={vt.address ? contactOf.get(vt.address) : undefined}
                  swapAsset={swapAssetOf(vt)}
                />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
};

export default RecentTransfers;
