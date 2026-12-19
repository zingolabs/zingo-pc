import React, { useContext, useEffect, useMemo, useState } from "react";
import { ArrowDownIcon, ArrowUpIcon, ChevronRightIcon } from "lucide-react";

import { ContextApp } from "../../../context/ContextAppState";
import { useI18n } from "../../../i18n/i18n";
import { providerLongLabel, swapTxidIndex } from "../../../swap";
import type { SwapRecordType } from "../../../swap";
import { formatDateTime, formatWhen } from "../../../utils/dates";
import Utils from "../../../utils/utils";
import { ValueTransferKindEnum } from "../../appstate";
import type ValueTransferClass from "../../appstate/classes/ValueTransferClass";
import { useDiscreet } from "../../common/useDiscreet";
import SwapRecordHero from "../../swap/SwapRecordHero";
import { StatusPill } from "../../ui/Badge";
import Button from "../../ui/Button";
import { DetailList, DetailRow } from "../../ui/DetailList";
import Icon from "../../ui/Icon";
import IconButton from "../../ui/IconButton";
import { Drawer } from "../../ui/Modal";
import { transferState, transferStateKey, transferTitleKey } from "../transferText";
import TransferDrawer from "./TransferDrawer";
import { amountSign } from "./TransferRow";
import styles from "../History.module.css";

type SwapDrawerProps = {
  /** The swap's row in the list. */
  vt: ValueTransferClass;
  record: SwapRecordType;
  /** Where the row sits in the list on screen, and how long that list is. */
  index: number;
  length: number;
  move: (delta: number) => void;
  onClose: () => void;
  /** Opens the swap's full detail. */
  onViewDetails: () => void;
  /** Addresses saved as contacts, by address. */
  contactOf: ReadonlyMap<string, string>;
  networkNames?: ReadonlyMap<string, string>;
};

/** A grouped swap's row opened: the swap, and the transactions it made in this wallet. */
const SwapDrawer: React.FC<SwapDrawerProps> = ({
  vt,
  record,
  index,
  length,
  move,
  onClose,
  onViewDetails,
  contactOf,
  networkNames,
}) => {
  const { t, language } = useI18n();
  const { hide } = useDiscreet();
  const { valueTransfers, info } = useContext(ContextApp);
  /** The wallet transaction opened from the list below, which the arrows then step through. */
  const [legIndex, setLegIndex] = useState<number | null>(null);

  // The arrow keys step the list while a detail is open, as the buttons do.
  useEffect(() => {
    if (legIndex !== null) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "ArrowUp") move(-1);
      else if (event.key === "ArrowDown") move(1);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [move, legIndex]);

  /** Oldest first, the order the swap happened in. */
  const legs: ValueTransferClass[] = useMemo(() => {
    const txids = swapTxidIndex([record]);
    return valueTransfers
      .filter((leg) => leg.type !== ValueTransferKindEnum.swap && txids.has(leg.txid))
      .sort((a, b) => (a.time ?? 0) - (b.time ?? 0));
  }, [valueTransfers, record]);

  const leg: ValueTransferClass | undefined = legIndex === null ? undefined : legs[legIndex];
  if (leg && legIndex !== null) {
    return (
      <TransferDrawer
        item={{ key: `${leg.txid}-${legIndex}`, vt: leg }}
        index={legIndex}
        length={legs.length}
        move={(delta) => setLegIndex(Math.min(legs.length - 1, Math.max(0, legIndex + delta)))}
        onClose={() => setLegIndex(null)}
        contactOf={contactOf}
        networkNames={networkNames}
      />
    );
  }

  const state = transferState(vt);
  const sellSymbol = record.sellAsset.ticker ?? record.sellAsset.chain ?? record.sellAsset.symbol;
  const receiveSymbol = record.receiveAsset.ticker ?? record.receiveAsset.chain ?? record.receiveAsset.symbol;

  return (
    <Drawer
      isOpen
      onClose={onClose}
      label={t("history.details")}
      headStart={
        <div className={styles.nav}>
          <IconButton icon={ArrowUpIcon} label={t("history.previous")} disabled={index <= 0} onClick={() => move(-1)} />
          <IconButton
            icon={ArrowDownIcon}
            label={t("history.next")}
            disabled={index >= length - 1}
            onClick={() => move(1)}
          />
          <span className={styles.navCount}>{`${index + 1} / ${length}`}</span>
        </div>
      }
      footer={
        <div className={styles.drawerFoot}>
          <Button variant="secondary" size="small" onClick={onViewDetails}>
            {t("history.view-swap-details")}
          </Button>
        </div>
      }
    >
      <SwapRecordHero
        record={record}
        badge={
          <StatusPill tone={state === "failed" ? "danger" : state === "confirmed" ? "accent" : "warning"}>
            ● {t(transferStateKey(vt))}
          </StatusPill>
        }
      />

      <div className={styles.section}>
        <div className={styles.sectionTitle}>{t("history.kind-swap")}</div>
        <DetailList>
          <DetailRow label={t("swap.provider")} value={providerLongLabel(record.provider)} />
          <DetailRow label={t("swap.route")} value={`${sellSymbol} → ${receiveSymbol}`} />
          <DetailRow label={t("history.swap-result")} value={t(transferTitleKey(vt))} />
          <DetailRow label={t("history.time")} value={vt.time ? formatDateTime(vt.time, language) : ""} />
        </DetailList>
      </div>

      {legs.length > 0 && (
        <div className={styles.section}>
          <div className={styles.sectionTitle}>{t("history.wallet-transactions")}</div>
          <DetailList>
            {legs.map((one, i) => (
              <DetailRow
                key={`${one.txid}-${i}`}
                label={
                  <button type="button" className={styles.copyInline} onClick={() => setLegIndex(i)}>
                    {`${t(transferTitleKey(one))}${one.time ? ` · ${formatWhen(one.time, language, t)}` : ""}`}
                    <Icon icon={ChevronRightIcon} size="sm" />
                  </button>
                }
                value={hide(`${amountSign(one)}${Utils.maxPrecisionTrimmed(one.amount)} ${info.currencyName}`)}
              />
            ))}
          </DetailList>
        </div>
      )}
    </Drawer>
  );
};

export default SwapDrawer;
