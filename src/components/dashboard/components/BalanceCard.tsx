import React, { useContext, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  ChevronDownIcon,
  ClockIcon,
  EyeIcon,
  EyeOffIcon,
  InfoIcon,
  SproutIcon,
  TreeDeciduousIcon,
  TreesIcon,
  type LucideIcon,
} from "lucide-react";
import { ContextApp } from "../../../context/ContextAppState";
import { TotalBalanceClass } from "../../appstate";
import { useI18n } from "../../../i18n/i18n";
import { useShieldState } from "../../shieldBalance/ShieldBalance";
import routes from "../../../constants/routes.json";
import Utils from "../../../utils/utils";
import { ironwoodReady } from "../../../constants/ironwood";
import { Card } from "../../ui/Card";
import { Badge, StatusPill } from "../../ui/Badge";
import Button from "../../ui/Button";
import Icon from "../../ui/Icon";
import IconButton from "../../ui/IconButton";
import { MASK, useDiscreet } from "../../common/useDiscreet";
import InfoTip from "../../ui/InfoTip";
import styles from "../Dashboard.module.css";

type PoolKey = "ironwood" | "orchard" | "sapling" | "transparent";

type Pool = {
  key: PoolKey;
  name: string;
  total: number;
  confirmed: number;
};

/** Each pool's colours and icon, as mobile's Pools screen draws them. */
const POOL_COLOR: Record<PoolKey, { fg: string; bg: string; icon: LucideIcon }> = {
  ironwood: { fg: "var(--fg-ironwood)", bg: "var(--bg-ironwood)", icon: TreesIcon },
  orchard: { fg: "var(--fg-orchard)", bg: "var(--bg-orchard)", icon: TreeDeciduousIcon },
  sapling: { fg: "var(--fg-sapling)", bg: "var(--bg-sapling)", icon: SproutIcon },
  transparent: { fg: "var(--fg-transparent)", bg: "var(--bg-transparent)", icon: EyeIcon },
};

/** The thinnest segment the distribution bar draws, in percent, so a small pool stays visible. */
const MIN_SEGMENT = 2.2;

export type SyncPill = { tone: "accent" | "warning" | "muted"; label: string };

type BalanceCardProps = {
  syncPill: SyncPill;
  onSyncPill: () => void;
  onFiat: () => void;
  /** An immediate or scheduled migration is running: the migrate offer stands down. */
  migrationBusy: boolean;
  /** The pools drawer starts open: a Customize choice. */
  poolsOpenByDefault: boolean;
  /** At the end of the header: Customize. */
  headerEnd?: React.ReactNode;
};

/** Total balance, fiat, shield, and the pools drawer with the four balance figures. */
const BalanceCard = ({
  syncPill,
  onSyncPill,
  onFiat,
  migrationBusy,
  poolsOpenByDefault,
  headerEnd,
}: BalanceCardProps) => {
  const { t } = useI18n();
  const navigate = useNavigate();
  const { totalBalance, info, fiat, readOnly, orchardPool, saplingPool, transparentPool, mixnetView } =
    useContext(ContextApp);
  const shield = useShieldState();
  const [open, setOpen] = useState<boolean>(poolsOpenByDefault);
  const { discreet, setDiscreet, hide } = useDiscreet();
  // The saved layout arrives after the first render, and Customize can change it.
  useEffect(() => setOpen(poolsOpenByDefault), [poolsOpenByDefault]);
  const [lit, setLit] = useState<PoolKey | null>(null);

  const currency: string = info.currencyName;
  const zec = (n: number): string => hide(`${Utils.maxPrecisionTrimmed(n)} ${currency}`);
  const fiatOf = (n: number): string => hide(Utils.getZecToFiatString(fiat, n));
  const total: number = TotalBalanceClass.total(totalBalance);

  // The Orchard balance is all dust when the drain plan can migrate nothing yet
  // has stranded value. -1 migratable means not checked yet, which is not dust.
  const orchardIsDust: boolean = info.orchardMigratable === 0 && info.orchardDust > 0;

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

  // A dot on the Pools button when something in the drawer wants attention:
  // Orchard waiting to migrate, or transparent funds with no shield button.
  const attention: string | null =
    totalBalance.totalOrchardBalance > 0
      ? POOL_COLOR.orchard.fg
      : totalBalance.totalTransparentBalance > 0 && !shield.worthQuoting
        ? POOL_COLOR.transparent.fg
        : null;

  // The migrate offer: info-only signals from one fetchInfo commit, so it
  // never flashes while a wallet loads. orchardMigratable > 0 means there is
  // migratable Orchard above dust.
  const nu63: number = info.nu63ActivationHeight;
  const showMigrate: boolean = !readOnly && !migrationBusy && nu63 > 0 && info.orchardMigratable > 0;
  const ready: boolean = ironwoodReady(nu63, info.walletHeight);

  // The ZEC price comes over the mixnet only. Only once the transport has
  // settled: bootstrapping and unknown are not an answer yet.
  const priceNeedsMixnet: boolean =
    mixnetView.statusKey === "mixnet.status.off" ||
    mixnetView.statusKey === "mixnet.status.unattached" ||
    mixnetView.statusKey === "mixnet.status.died";

  const toggleLit = (key: PoolKey) => setLit((k) => (k === key ? null : key));
  const litClass = (key: PoolKey): string => (lit === null ? "" : lit === key ? styles.lit : styles.dimmed);

  /** What a pool card says under its figures, and the action that goes with it. */
  const poolNote = (p: Pool): React.ReactNode => {
    const note = (icon: LucideIcon, text: string, tone: "muted" | "warning", action?: React.ReactNode) => (
      <span className={styles.poolNote}>
        <span className={`${styles.poolNoteText} ${tone === "warning" ? styles.poolNoteWarn : ""}`}>
          <Icon icon={icon} size="sm" />
          <span>{text}</span>
        </span>
        {action}
      </span>
    );
    if (p.key === "transparent") {
      if (shield.worthQuoting) {
        return note(
          EyeIcon,
          t("pools.transparent-shield"),
          "muted",
          <Button variant="primary" size="small" disabled={!shield.canShield} onClick={shield.handleShieldButton}>
            {t("dashboard.shield-amount", { amount: zec(shield.confirmedTransparent) })}
          </Button>,
        );
      }
      if (p.confirmed > 0 && !shield.anyPending) return note(InfoIcon, t("pools.dust"), "muted");
    }
    if (p.key === "orchard") {
      if (showMigrate) {
        return note(
          InfoIcon,
          ready
            ? t("dashboard.migrate-ready", { amount: zec(info.orchardMigratable) })
            : t("dashboard.migrate-soon", {
                block: nu63.toLocaleString(),
                left: (nu63 - info.walletHeight).toLocaleString(),
                amount: zec(info.orchardMigratable),
              }),
          "muted",
          // Before activation the migration cannot run, but its plan can be previewed.
          <Button
            variant="primary"
            size="small"
            onClick={() => navigate(routes.MIGRATION, { replace: true, state: ready ? {} : { simulation: true } })}
          >
            {ready ? t("dashboard.migrate") : t("dashboard.simulate")}
          </Button>,
        );
      }
      if (orchardIsDust) return note(InfoIcon, t("pools.orchard-leftover"), "muted");
    }
    if (p.key !== "transparent" && p.total > p.confirmed) {
      return note(
        ClockIcon,
        t("pools.confirming-short", { amount: zec(Math.max(0, p.total - p.confirmed)) }),
        "warning",
      );
    }
    return null;
  };

  /** A pool's share of the total, rounded for the legend. */
  const share = (p: Pool): string => `${total > 0 ? Math.round((p.total / total) * 100) : 0}%`;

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
          <button
            type="button"
            className={styles.poolsToggle}
            aria-expanded={open}
            onClick={() => setOpen((o) => !o)}
            title={t("dashboard.pools-toggle")}
          >
            {attention && (
              <span className={styles.attentionDot} style={{ background: attention }} data-testid="pools-attention" />
            )}
            <span>{t("pools.title")}</span>
            <span className={styles.poolsCount}>{pools.length}</span>
            <Icon icon={ChevronDownIcon} size="sm" className={styles.chevron} />
          </button>
        </div>
      </div>

      {shield.worthQuoting && !shield.canShield && <div className={styles.caption}>{shield.heldBack}</div>}
      {shield.anyPending && <div className={styles.caption}>{t("dashboard.pending-warning")}</div>}

      {open && (
        <div className={styles.drawer}>
          <div className={styles.distBar}>
            {pools.map((p) => (
              <button
                key={p.key}
                type="button"
                aria-label={p.name}
                className={`${styles.distSegment} ${lit && lit !== p.key ? styles.dimmed : ""}`}
                style={{
                  width: `${total > 0 ? Math.max((p.total / total) * 100, MIN_SEGMENT) : 0}%`,
                  background: POOL_COLOR[p.key].fg,
                }}
                onClick={() => toggleLit(p.key)}
              />
            ))}
          </div>

          <div className={styles.distLegend}>
            {pools.map((p) => (
              <span key={p.key} className={styles.distLegendItem}>
                <span className={styles.dot} style={{ background: POOL_COLOR[p.key].fg }} />
                {p.name} {hide(share(p))}
              </span>
            ))}
          </div>

          {/* One row of cards; four fall to two by two where the drawer is narrow. */}
          <div className={`${styles.poolCards} ${pools.length === 4 ? styles.poolCards4 : ""}`}>
            {pools.map((p) => {
              const shielded: boolean = p.key !== "transparent";
              const settled: boolean = !(p.total > p.confirmed);
              return (
                <div
                  key={p.key}
                  className={`${styles.poolCard} ${p.total === 0 ? styles.poolCardEmpty : ""} ${litClass(p.key)}`}
                >
                  <button
                    type="button"
                    className={styles.poolCardHead}
                    aria-pressed={lit === p.key}
                    onClick={() => toggleLit(p.key)}
                  >
                    <span
                      className={styles.poolTile}
                      style={{ background: POOL_COLOR[p.key].bg, color: POOL_COLOR[p.key].fg }}
                    >
                      <Icon icon={POOL_COLOR[p.key].icon} size="md" />
                    </span>
                    <span className={styles.poolCardText}>
                      <span className={styles.poolName}>{p.name}</span>
                      <span className={styles.poolValue}>{zec(p.total)}</span>
                      {currency === "ZEC" && p.total > 0 && <span className={styles.muted}>{fiatOf(p.total)}</span>}
                      <span className={styles.muted}>
                        {shielded ? t("pools.spendable") : t("pools.confirmed")}{" "}
                        <span
                          className={
                            shielded ? (settled ? styles.poolReady : styles.poolConfirming) : styles.poolFigure
                          }
                          data-testid={`pool-${p.key}-ready`}
                        >
                          {zec(p.confirmed)}
                        </span>
                      </span>
                    </span>
                  </button>
                  {poolNote(p)}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {priceNeedsMixnet && <div className={styles.priceNotice}>{t("dashboard.price-mixnet")}</div>}
    </Card>
  );
};

export default BalanceCard;
