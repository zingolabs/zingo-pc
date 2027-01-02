import React, { useContext, useState } from "react";
import { ChevronDownIcon, EyeIcon, EyeOffIcon } from "lucide-react";
import { ContextApp } from "../../../context/ContextAppState";
import { TotalBalanceClass } from "../../appstate";
import { useI18n } from "../../../i18n/i18n";
import { useShieldState } from "../../shieldBalance/ShieldBalance";
import Utils from "../../../utils/utils";
import { isOffline } from "../../../utils/isOffline";
import { Card } from "../../ui/Card";
import { Badge, StatusPill } from "../../ui/Badge";
import Button from "../../ui/Button";
import Icon from "../../ui/Icon";
import IconButton from "../../ui/IconButton";
import { MASK, useDiscreet } from "../../common/useDiscreet";
import InfoTip from "../../ui/InfoTip";
import fundsPools from "../../../assets/funds-pools.svg";
import PoolsModal, { POOL_COLOR, type Pool } from "./PoolsModal";
import styles from "../Dashboard.module.css";

export type SyncPill = { tone: "accent" | "warning" | "muted"; label: string };

type BalanceCardProps = {
  syncPill: SyncPill;
  onSyncPill: () => void;
  onFiat: () => void;
  /** An immediate or scheduled migration is running: the migrate offer stands down. */
  migrationBusy: boolean;
  /** At the end of the header: Customize. */
  headerEnd?: React.ReactNode;
};

/** Total balance, fiat, shield, and the button that opens the pools. */
const BalanceCard = ({ syncPill, onSyncPill, onFiat, migrationBusy, headerEnd }: BalanceCardProps) => {
  const { t } = useI18n();
  const { totalBalance, info, fiat, readOnly, orchardPool, saplingPool, transparentPool, mixnetView, currentWallet } =
    useContext(ContextApp);
  const shield = useShieldState();
  const [open, setOpen] = useState<boolean>(false);
  const { discreet, setDiscreet, hide } = useDiscreet();

  const currency: string = info.currencyName;
  const zec = (n: number): string => hide(`${Utils.maxPrecisionTrimmed(n)} ${currency}`);
  const total: number = TotalBalanceClass.total(totalBalance);

  const candidates: (Pool | false)[] = [
    orchardPool && {
      key: "ironwood" as const,
      name: t("pools.ironwood-title"),
      total: totalBalance.totalIronwoodBalance,
      confirmed: totalBalance.confirmedIronwoodBalance,
    },
    orchardPool &&
      totalBalance.totalOrchardBalance > 0 && {
        key: "orchard" as const,
        name: t("dashboard.orchard-legacy"),
        total: totalBalance.totalOrchardBalance,
        confirmed: totalBalance.confirmedOrchardBalance,
      },
    saplingPool &&
      totalBalance.totalSaplingBalance > 0 && {
        key: "sapling" as const,
        name: t("pools.sapling-title"),
        total: totalBalance.totalSaplingBalance,
        confirmed: totalBalance.confirmedSaplingBalance,
      },
    transparentPool && {
      key: "transparent" as const,
      name: t("pools.transparent-title"),
      total: totalBalance.totalTransparentBalance,
      confirmed: totalBalance.confirmedTransparentBalance,
    },
  ];
  const pools: Pool[] = candidates.filter((p): p is Pool => !!p);

  // A dot on the Pools button when a pool wants attention:
  // Orchard waiting to migrate, or transparent funds with no shield button.
  const attention: string | null =
    totalBalance.totalOrchardBalance > 0
      ? POOL_COLOR.orchard.fg
      : totalBalance.totalTransparentBalance > 0 && !shield.worthQuoting
        ? POOL_COLOR.transparent.fg
        : null;

  // The ZEC price comes over the mixnet only. Only once the transport has
  // settled: bootstrapping and unknown are not an answer yet.
  const priceNeedsMixnet: boolean =
    mixnetView.statusKey === "mixnet.status.unattached" || mixnetView.statusKey === "mixnet.status.died";
  const offline: boolean = isOffline(currentWallet);

  return (
    <Card>
      <div className={styles.headerRow}>
        <div className={styles.kicker}>
          <span>{t("header.total-balance")}</span>
          <IconButton
            icon={discreet ? EyeOffIcon : EyeIcon}
            label={discreet ? t("dashboard.show-amounts") : t("dashboard.hide-amounts")}
            aria-pressed={discreet}
            onClick={() => setDiscreet(!discreet)}
          />
          <button
            type="button"
            className={styles.pillButton}
            onClick={onSyncPill}
            title={t("dashboard.sync-details")}
            aria-label={`${syncPill.label} — ${t("dashboard.sync-details")}`}
          >
            <StatusPill tone={syncPill.tone}>● {syncPill.label}</StatusPill>
          </button>
          {readOnly && <Badge tone="viewOnly">{t("dashboard.view-only")}</Badge>}
        </div>
        {headerEnd}
      </div>

      <div className={styles.mainRow}>
        <div>
          <div className={styles.amount} data-testid="total-balance">
            {discreet ? `${MASK}${MASK.slice(0, 2)}` : Utils.maxPrecisionTrimmed(total)}
            <span className={styles.unit}>{currency}</span>
          </div>
          {/* TAZ and regtest coins have no price. */}
          {currency === "ZEC" && (
            <button type="button" className={styles.fiat} onClick={onFiat} title={t("dashboard.change-fiat")}>
              {discreet ? `${MASK} ${fiat.currency}` : Utils.getZecToFiatString(fiat, total)}
              <Icon icon={ChevronDownIcon} size="sm" />
            </button>
          )}
        </div>

        <div className={styles.actions}>
          {shield.worthQuoting && (
            <>
              <Button variant="primary" size="small" disabled={!shield.canShield} onClick={shield.handleShieldButton}>
                {t("dashboard.shield-amount", { amount: zec(shield.confirmedTransparent) })}
              </Button>
              <InfoTip label={t("dashboard.shield-info")}>
                {t("dashboard.shield-why")}
                {shield.priced && ` ${t("dashboard.shield-fee", { fee: zec(shield.shieldFee) })}.`} {shield.heldBack}
              </InfoTip>
            </>
          )}
          <Button
            variant="secondary"
            size="small"
            aria-haspopup="dialog"
            title={t("dashboard.pools-open")}
            onClick={() => setOpen(true)}
          >
            {attention && (
              <span className={styles.attentionDot} style={{ background: attention }} data-testid="pools-attention" />
            )}
            <img src={fundsPools} alt="" className={styles.poolsIcon} />
            {t("pools.title")}
            <span className={styles.poolsCount}>{pools.length}</span>
          </Button>
        </div>
      </div>

      {shield.worthQuoting && !shield.canShield && <div className={styles.caption}>{shield.heldBack}</div>}
      {shield.anyPending && <div className={styles.caption}>{t("dashboard.pending-warning")}</div>}

      {priceNeedsMixnet && <div className={styles.priceNotice}>{t("dashboard.price-mixnet")}</div>}
      {offline && currency === "ZEC" && <div className={styles.priceNotice}>{t("dashboard.price-offline")}</div>}

      <PoolsModal
        isOpen={open}
        onClose={() => setOpen(false)}
        pools={pools}
        total={total}
        shield={shield}
        migrationBusy={migrationBusy}
      />
    </Card>
  );
};

export default BalanceCard;
