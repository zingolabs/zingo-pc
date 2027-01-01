import React, { useContext, useMemo, useState } from "react";
import { ChevronDownIcon, RotateCwIcon } from "lucide-react";
import { ContextApp } from "../../../context/ContextAppState";
import { SyncStatusScanRangeType } from "../../appstate";
import { useI18n } from "../../../i18n/i18n";
import { MAP_COLS, SCAN_LEGEND, SCAN_STATE_COLOR, ScanStateType, scanCells } from "../scanMap";
import { Card } from "../../ui/Card";
import Button from "../../ui/Button";
import Icon from "../../ui/Icon";
import InfoTip from "../../ui/InfoTip";
import { ProgressRing } from "../../ui/Progress";
import styles from "../Dashboard.module.css";

type SyncCardProps = {
  /** Two decimals, truncated; null before the figure has been fetched. */
  scanPercent: string | null;
  scanIsComplete: boolean;
  /** No server by the user's choice: the figures are the last scan's. */
  offline: boolean;
  expanded: boolean;
  onToggle: () => void;
  doRescan: () => void;
};

/** One line on the scan, with the nonlinear scanning map one click away. */
const SyncCard = ({ scanPercent, scanIsComplete, offline, expanded, onToggle, doRescan }: SyncCardProps) => {
  const { t } = useI18n();
  const { info, syncingStatus, birthday } = useContext(ContextApp);
  const [hover, setHover] = useState<string | null>(null);
  const [lit, setLit] = useState<ScanStateType | null>(null);

  const ranges: SyncStatusScanRangeType[] = useMemo(() => syncingStatus.scan_ranges ?? [], [syncingStatus.scan_ranges]);
  const cells = useMemo(() => scanCells(ranges), [ranges]);
  const hasMap: boolean = birthday >= 0 && !!syncingStatus.scan_ranges && cells.length > 0;

  // A stopped session leaves its last figures behind while the chain goes on,
  // so its percentage says it is the last thing measured, never "synced".
  const stopped: boolean = !!syncingStatus.stopped || offline;
  const done: boolean = scanIsComplete && !stopped;
  const value: number | undefined = scanPercent === null ? undefined : Number(scanPercent) / 100;
  const headline: string = offline
    ? scanPercent === null
      ? t("dashboard.headline-offline-none")
      : t("dashboard.headline-offline", { n: scanPercent })
    : scanPercent === null
      ? t("syncing")
      : stopped
        ? t("dashboard.headline-stopped", { n: scanPercent })
        : done
          ? t("dashboard.headline-synced", { n: scanPercent })
          : t("dashboard.headline-scanning", { n: scanPercent });

  const behind: number = info.latestBlock > 0 ? Math.max(0, info.latestBlock - info.walletHeight) : -1;

  const from: number = cells.length ? cells[0].from : 0;
  const to: number = cells.length ? cells[cells.length - 1].to : 0;

  return (
    <Card className={styles.syncCard}>
      <div className={styles.syncHead}>
        <div className={styles.syncLeft}>
          {scanPercent !== null && (
            <ProgressRing size={24} label={headline} value={value} tone={done ? "accent" : "syncing"} />
          )}
          <span
            className={`${styles.headline} ${done || scanPercent === null ? "" : styles.headlineSyncing}`}
            data-testid="sync-headline"
          >
            {headline}
          </span>
          {scanPercent !== null && (
            <span className={styles.miniTrack} aria-hidden="true">
              <span
                className={`${styles.miniFill} ${done ? "" : styles.miniFillSyncing}`}
                style={{ width: `${Math.min(100, Number(scanPercent))}%` }}
              />
            </span>
          )}
          {info.walletHeight > 0 && (
            <span className={styles.meta}>
              <span>
                {t("sync.wallet")} <strong>#{info.walletHeight.toLocaleString()}</strong>
              </span>
              {behind >= 0 && (
                <>
                  <span>·</span>
                  <span>
                    {t("sync.behind")}{" "}
                    <strong className={behind === 0 ? styles.behindZero : styles.behindSome}>
                      {behind.toLocaleString()}
                    </strong>
                  </span>
                </>
              )}
            </span>
          )}
        </div>

        <div className={styles.syncRight}>
          <Button variant="quiet" size="small" icon={RotateCwIcon} disabled={offline} onClick={doRescan}>
            {t("sync.rescan")}
          </Button>
          <InfoTip label={t("sync.info-acc")}>{t("sync.tip-text")}</InfoTip>
          {hasMap && (
            <Button variant="quiet" size="small" aria-expanded={expanded} onClick={onToggle}>
              {expanded ? t("ironwoodbanner.hide") : t("server.details")}
              <Icon icon={ChevronDownIcon} size="sm" className={styles.chevron} />
            </Button>
          )}
        </div>
      </div>

      {hasMap && expanded && (
        <div className={styles.syncDrawer}>
          <div className={styles.drawerTop}>
            <span>{t("dashboard.map-title", { from: from.toLocaleString(), to: to.toLocaleString() })}</span>
            <span className={styles.hoverInfo}>{hover ?? t("dashboard.map-hover")}</span>
          </div>
          <div className={styles.mapStrip}>
            <div className={styles.cellGrid} data-testid="scan-map" data-cols={MAP_COLS}>
              {cells.map((c, i) => {
                const info: string = `#${c.from.toLocaleString()}–#${c.to.toLocaleString()} · ${t(
                  SCAN_LEGEND.find((l) => l.state === c.state)!.key,
                )}`;
                return (
                  <div
                    key={i}
                    className={`${styles.cell} ${lit && lit !== c.state ? styles.dimmed : ""}`}
                    style={{ background: SCAN_STATE_COLOR[c.state] }}
                    data-state={c.state}
                    title={info}
                    onMouseEnter={() => setHover(info)}
                    onClick={() => setLit((s) => (s === c.state ? null : c.state))}
                  />
                );
              })}
            </div>
          </div>
          <div className={styles.legend}>
            {SCAN_LEGEND.map(({ state, key }) => (
              <button
                key={state}
                type="button"
                className={styles.legendItem}
                aria-pressed={lit === state}
                onClick={() => setLit((s) => (s === state ? null : state))}
              >
                <span className={styles.legendDot} style={{ background: SCAN_STATE_COLOR[state] }} />
                {t(key)}
              </button>
            ))}
          </div>
        </div>
      )}
    </Card>
  );
};

export default SyncCard;
