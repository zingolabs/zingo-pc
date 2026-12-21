import React, { useContext, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ClockIcon, EyeIcon, InfoIcon, TreeDeciduousIcon, type LucideIcon } from "lucide-react";
import { ContextApp } from "../../../context/ContextAppState";
import { useI18n } from "../../../i18n/i18n";
import type { useShieldState } from "../../shieldBalance/ShieldBalance";
import routes from "../../../constants/routes.json";
import Utils from "../../../utils/utils";
import { ironwoodReady } from "../../../constants/ironwood";
import Button from "../../ui/Button";
import Icon from "../../ui/Icon";
import { Modal } from "../../ui/Modal";
import { LogIcon, SaplingIcon } from "../../ui/PoolIcons";
import { useDiscreet } from "../../common/useDiscreet";
import styles from "./PoolsModal.module.css";

export type PoolKey = "ironwood" | "orchard" | "sapling" | "transparent";

export type Pool = {
  key: PoolKey;
  name: string;
  total: number;
  /** Spendable in a shielded pool, confirmed in the transparent one. */
  confirmed: number;
};

/** Each pool's colours and icon, as mobile's Pools screen draws them. */
export const POOL_COLOR: Record<PoolKey, { fg: string; bg: string; icon: LucideIcon }> = {
  ironwood: { fg: "var(--fg-ironwood)", bg: "var(--bg-ironwood)", icon: LogIcon },
  orchard: { fg: "var(--fg-orchard)", bg: "var(--bg-orchard)", icon: TreeDeciduousIcon },
  sapling: { fg: "var(--fg-sapling)", bg: "var(--bg-sapling)", icon: SaplingIcon },
  transparent: { fg: "var(--fg-transparent)", bg: "var(--bg-transparent)", icon: EyeIcon },
};

/** The thinnest segment the share bar draws, in percent, so a small pool stays visible. */
const MIN_SEGMENT = 4;

type PoolsProps = {
  pools: Pool[];
  total: number;
  shield: ReturnType<typeof useShieldState>;
  /** An immediate or scheduled migration is running: the migrate offer stands down. */
  migrationBusy: boolean;
  onClose: () => void;
};

const Pools = ({ pools, total, shield, migrationBusy, onClose }: PoolsProps) => {
  const { t } = useI18n();
  const navigate = useNavigate();
  const { info, fiat, readOnly } = useContext(ContextApp);
  const { discreet, hide } = useDiscreet();
  /** The pool picked in the bar, the legend or the list. */
  const [lit, setLit] = useState<PoolKey | null>(null);

  const currency: string = info.currencyName;
  const zec = (n: number): string => hide(`${Utils.maxPrecisionTrimmed(n)} ${currency}`);
  const figure = (n: number): React.ReactNode => (
    <>
      {hide(Utils.maxPrecisionTrimmed(n))} <span className={styles.unit}>{currency}</span>
    </>
  );
  const fiatOf = (n: number): string => hide(Utils.getZecToFiatString(fiat, n));
  const share = (p: Pool): string => `${total > 0 ? Math.round((p.total / total) * 100) : 0}%`;
  const toggleLit = (key: PoolKey) => setLit((k) => (k === key ? null : key));
  const dimmed = (key: PoolKey): string => (lit && lit !== key ? styles.dimmed : "");

  // The Orchard balance is all dust when the drain plan can migrate nothing yet
  // has stranded value. -1 migratable means not checked yet, which is not dust.
  const orchardIsDust: boolean = info.orchardMigratable === 0 && info.orchardDust > 0;

  // The migrate offer: info-only signals from one fetchInfo commit, so it
  // never flashes while a wallet loads. orchardMigratable > 0 means there is
  // migratable Orchard above dust.
  const nu63: number = info.nu63ActivationHeight;
  const showMigrate: boolean = !readOnly && !migrationBusy && nu63 > 0 && info.orchardMigratable > 0;
  const ready: boolean = ironwoodReady(nu63, info.walletHeight);

  /** The strip under a pool: what to know about it, and the action that goes with it. */
  const poolNote = (p: Pool): React.ReactNode => {
    const note = (icon: LucideIcon, text: string, tone: "muted" | "warning", action?: React.ReactNode) => (
      <div className={styles.note}>
        <span className={`${styles.noteText} ${tone === "warning" ? styles.noteWarn : ""}`}>
          <Icon icon={icon} size="sm" />
          <span>{text}</span>
        </span>
        {action}
      </div>
    );
    if (p.key === "transparent") {
      if (shield.worthQuoting) {
        return note(
          EyeIcon,
          t("pools.transparent-shield"),
          "muted",
          <Button
            variant="primary"
            size="small"
            disabled={!shield.canShield}
            onClick={() => {
              onClose();
              shield.handleShieldButton();
            }}
          >
            {t("pools.shield")}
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
      return note(ClockIcon, t("pools.confirming-short", { amount: zec(p.total - p.confirmed) }), "warning");
    }
    return null;
  };

  /** The colour of what is ready in a pool: mobile's rules. */
  const readyClass = (p: Pool): string => {
    if (p.total === 0) return "";
    if (p.key === "transparent") return styles.transparent;
    return p.total > p.confirmed ? styles.confirming : styles.spendable;
  };

  return (
    <div className={styles.stack}>
      <div className={styles.summary}>
        <div className={styles.summaryTop}>
          <span className={styles.summaryLabel}>{t("header.total-balance")}</span>
          <span className={styles.summaryFigure}>
            <span className={styles.summaryTotal}>{figure(total)}</span>
            {currency === "ZEC" && <span className={styles.fiat}>{fiatOf(total)}</span>}
          </span>
        </div>
        {/* The shares give the amounts away: only the track while hidden. */}
        <div className={styles.bar} data-testid="pools-bar">
          {!discreet &&
            pools
              .filter((p) => p.total > 0)
              .map((p) => (
                <button
                  key={p.key}
                  type="button"
                  aria-label={p.name}
                  title={`${p.name} (${share(p)})`}
                  className={`${styles.segment} ${dimmed(p.key)}`}
                  style={{
                    width: `${Math.max((p.total / total) * 100, MIN_SEGMENT)}%`,
                    background: POOL_COLOR[p.key].fg,
                  }}
                  onClick={() => toggleLit(p.key)}
                />
              ))}
        </div>
        <div className={styles.legend}>
          {pools.map((p) => (
            <button
              key={p.key}
              type="button"
              className={`${styles.legendItem} ${dimmed(p.key)}`}
              disabled={p.total === 0}
              onClick={() => toggleLit(p.key)}
            >
              <span className={styles.dot} style={{ background: POOL_COLOR[p.key].fg }} />
              {discreet ? p.name : `${p.name} ${share(p)}`}
            </button>
          ))}
        </div>
      </div>

      <div className={styles.pools}>
        {pools.map((p) => {
          const transparent: boolean = p.key === "transparent";
          return (
            <div
              key={p.key}
              className={`${styles.pool} ${lit === p.key ? styles.lit : dimmed(p.key)}`}
              style={lit === p.key ? { borderColor: POOL_COLOR[p.key].fg } : undefined}
              data-testid={`pool-${p.key}`}
            >
              <button
                type="button"
                className={styles.row}
                aria-pressed={lit === p.key}
                disabled={p.total === 0}
                onClick={() => toggleLit(p.key)}
              >
                <span className={styles.tile} style={{ background: POOL_COLOR[p.key].bg, color: POOL_COLOR[p.key].fg }}>
                  <Icon icon={POOL_COLOR[p.key].icon} size="md" />
                </span>
                <span className={styles.middle}>
                  <span className={styles.name}>
                    {p.name}
                    {!discreet && <span className={styles.share}>{share(p)}</span>}
                  </span>
                  <span className={styles.sub}>
                    {transparent ? t("pools.confirmed") : t("pools.spendable")}{" "}
                    <span className={`${styles.figure} ${readyClass(p)}`} data-testid={`pool-${p.key}-ready`}>
                      {zec(p.confirmed)}
                    </span>
                  </span>
                </span>
                <span className={styles.right}>
                  <span className={`${styles.total} ${transparent && p.total > 0 ? styles.transparent : ""}`}>
                    {figure(p.total)}
                  </span>
                  {currency === "ZEC" && p.total > 0 && <span className={styles.fiat}>{fiatOf(p.total)}</span>}
                </span>
              </button>
              {poolNote(p)}
            </div>
          );
        })}
      </div>
    </div>
  );
};

/** Each pool's balance, its share of the total and the action it asks for: mobile's Pools screen, in a dialog. */
const PoolsModal = ({ isOpen, ...props }: PoolsProps & { isOpen: boolean }) => {
  const { t } = useI18n();
  return (
    <Modal isOpen={isOpen} onClose={props.onClose} title={t("pools.title")}>
      <Pools {...props} />
    </Modal>
  );
};

export default PoolsModal;
