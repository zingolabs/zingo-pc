import React, { useContext, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowLeftIcon, ReceiptIcon, UserPlusIcon } from "lucide-react";
import { ContextApp } from "../../context/ContextAppState";
import { ServerChainNameEnum, ZEC_SWAP_CHAIN } from "../appstate";
import { useI18n } from "../../i18n/i18n";
import routes from "../../constants/routes.json";
import Utils from "../../utils/utils";
import { useDiscreet } from "../common/useDiscreet";
import SaveContact from "../common/SaveContact";
import { shorten } from "../history/components/TransferRow";
import Avatar, { type AvatarTone } from "../ui/Avatar";
import Button from "../ui/Button";
import { Card } from "../ui/Card";
import Chip from "../ui/Chip";
import { EmptyState } from "../ui/EmptyState";
import IconButton from "../ui/IconButton";
import { ProgressRing } from "../ui/Progress";
import Screen from "../ui/Screen";
import { Segmented } from "../ui/Segmented";
import ActivityChart from "./components/ActivityChart";
import Donut, { percent } from "./components/Donut";
import {
  buildInsight,
  Cell,
  colorOf,
  feeTotal,
  Group,
  groupTotal,
  Metric,
  metricOf,
  weekEnd,
  weekStart,
} from "./insightModel";
import styles from "./Insight.module.css";

const DEFAULT_WEEKS = 13;

const PRESETS: { weeks: number | "all"; key: string }[] = [
  { weeks: 4, key: "insight.preset-4w" },
  { weeks: 13, key: "insight.preset-3m" },
  { weeks: 26, key: "insight.preset-6m" },
  { weeks: "all", key: "insight.preset-all" },
];

/** A recipient, the rest together, or the network fees, over the range. */
type Row = {
  key: string;
  group?: Group;
  value: number;
  cell: Cell;
  tone: AvatarTone;
  color: string;
};

/**
 * What the wallet sent and to whom: weekly activity, the share per recipient
 * and the ranked recipients, by amount or by number of sends, from the
 * wallet's sent value transfers.
 */
const Insight = () => {
  const { t, language } = useI18n();
  const navigate = useNavigate();
  const { valueTransfers, addressBook, currentWallet, info, fiat, syncingStatus, addAddressBookEntry } =
    useContext(ContextApp);
  const { discreet, hide, hideName, hideAddress } = useDiscreet();
  const insight = useMemo(() => buildInsight(valueTransfers, addressBook, new Date()), [valueTransfers, addressBook]);
  const last = insight.weeks - 1;

  const [metric, setMetric] = useState<Metric>("amount");
  /** The range counts weeks back from the newest, so it keeps its place as sends arrive. */
  const [fromBack, setFromBack] = useState(DEFAULT_WEEKS - 1);
  const [toBack, setToBack] = useState(0);
  const from = Math.max(0, last - fromBack);
  const to = Math.max(from, last - toBack);
  const [selected, setSelected] = useState<string | null>(null);
  const [week, setWeek] = useState(-1);
  const [saveFor, setSaveFor] = useState<string | null>(null);

  const walletName = currentWallet?.alias ?? "";
  const currency = info.currencyName;
  const priced = currency === "ZEC" && fiat.price > 0;
  const fiatOf = (zec: number): string => hide(Utils.getZecToFiatString(fiat, zec));
  const zecText = (zec: number): string => `${hide(Utils.maxPrecisionTrimmed(zec))} ${currency}`;
  const sendsText = (n: number): string => (n === 1 ? t("insight.send-one") : t("insight.send-other", { n }));
  const value = (v: number): string => (metric === "amount" ? zecText(v) : sendsText(v));
  const day = (date: Date): string =>
    new Intl.DateTimeFormat(language, { month: "short", day: "numeric" }).format(date);
  const dayYear = (date: Date): string =>
    new Intl.DateTimeFormat(language, { month: "short", day: "numeric", year: "numeric" }).format(date);
  const rangeLabel = `${day(weekStart(insight, from))} – ${dayYear(weekEnd(insight, to))}`;
  const name = (group: Group): string =>
    group.kind === "others"
      ? t("insight.others")
      : group.name
        ? hideName(group.name)
        : hideAddress(group.address, shorten(group.address));

  const goTo = (a: number, b: number) => {
    setFromBack(last - a);
    setToBack(last - b);
    setWeek(-1);
  };

  const recipients: Row[] = insight.groups
    .map((group, g) => {
      const cell = groupTotal(insight, g, from, to);
      return {
        key: group.kind === "others" ? "others" : group.address,
        group,
        value: metricOf(cell, metric),
        cell,
        tone: group.tone,
        color: colorOf(group.tone),
      };
    })
    .filter((r) => r.value > 0)
    .sort((a, b) => b.value - a.value);
  const fees = feeTotal(insight, from, to);
  const rows: Row[] =
    metric === "amount" && fees.amount > 0
      ? [
          ...recipients,
          {
            key: "fees",
            value: fees.amount,
            cell: { amount: fees.amount, sends: fees.txs, bytes: 0 },
            tone: "warning",
            color: "var(--fg-warning)",
          },
        ]
      : recipients;
  const total = rows.reduce((s, r) => s + r.value, 0);
  const max = rows.reduce((m, r) => Math.max(m, r.value), 0);
  const focus = rows.find((r) => r.key === selected);
  const focusKey = focus?.key ?? null;
  const rowName = (r: Row): string => (r.group ? name(r.group) : t("insight.fees"));
  const select = (key: string) => setSelected(focusKey === key ? null : key);

  const anySent = insight.groups.length > 0;
  const caughtUp =
    (syncingStatus.percentage_total_outputs_scanned ?? 0) >= 100 &&
    (syncingStatus.percentage_total_blocks_scanned ?? 0) >= 100;
  const loading = !anySent && !caughtUp && !syncingStatus.stopped;

  const back = (
    <Button
      variant="quiet"
      size="small"
      icon={ArrowLeftIcon}
      onClick={() => navigate(routes.SETTINGS, { state: { tab: "tools" } })}
    >
      {t("insight.back")}
    </Button>
  );

  if (loading || !anySent) {
    return (
      <Screen title={t("insight.title")} aside={back}>
        <Card>
          {loading ? (
            <div className={styles.state}>
              <div className={styles.stateTitle}>{t("insight.loading")}</div>
              <div className={styles.muted}>{t("insight.loading-sub", { name: walletName })}</div>
              <ProgressRing label={t("insight.loading")} size={24} tone="syncing" />
            </div>
          ) : (
            <EmptyState title={t("insight.empty-title")}>
              {t("insight.empty-text", { name: walletName, currency })}
            </EmptyState>
          )}
        </Card>
      </Screen>
    );
  }

  const center =
    rows.length === 0
      ? { value: t("insight.nothing"), unit: "", line1: t("insight.in-range"), line2: "" }
      : metric === "amount"
        ? {
            value: hide(Utils.maxPrecisionTrimmed(focus ? focus.value : total)),
            unit: currency,
            line1: priced ? fiatOf(focus ? focus.value : total) : "",
            line2: focus ? `${rowName(focus)} · ${percent(focus.value / total)}` : t("insight.total-sent"),
          }
        : {
            value: String(focus ? focus.value : total),
            unit: t((focus ? focus.value : total) === 1 ? "insight.send" : "insight.sends-unit"),
            line1: focus
              ? zecText(focus.cell.amount)
              : rows.length === 1
                ? t("insight.recipients-one")
                : t("insight.recipients-other", { n: rows.length }),
            line2: focus ? `${rowName(focus)} · ${percent(focus.value / total)}` : t("insight.total-sends"),
          };

  return (
    <Screen title={t("insight.title")} aside={back}>
      <div className={styles.metric}>
        <Segmented<Metric>
          label={t("insight.metric")}
          value={metric}
          onChange={(m) => {
            setMetric(m);
            setSelected(null);
            setWeek(-1);
          }}
          options={[
            { value: "amount", label: t("insight.metric-amount") },
            { value: "sends", label: t("insight.metric-sends") },
          ]}
        />
      </div>

      <Card>
        <div className={styles.cardHead}>
          <div>
            <h2 className={styles.cardTitle}>{t("insight.activity")}</h2>
            <div className={styles.cardSub}>{rangeLabel}</div>
          </div>
          {(from > 0 || to < last) && (
            <Button variant="quiet" size="small" icon={ArrowLeftIcon} onClick={() => goTo(0, last)}>
              {t("insight.zoom-out")}
            </Button>
          )}
        </div>
        <ActivityChart
          insight={insight}
          metric={metric}
          from={from}
          to={to}
          week={week}
          onWeek={setWeek}
          dimmed={(g) => {
            const group = insight.groups[g];
            return !!focusKey && focusKey !== (group.kind === "others" ? "others" : group.address);
          }}
          name={name}
          dayLabel={(w) => day(weekStart(insight, w))}
          rangeLabel={(w) => `${day(weekStart(insight, w))} – ${day(weekEnd(insight, w))}`}
          value={value}
          totalLabel={t("insight.total")}
          noneLabel={t("insight.no-sends-week")}
          masked={discreet}
          label={`${t("insight.activity")} · ${rangeLabel}`}
        />
        <div className={styles.presets} role="group" aria-label={t("insight.range")}>
          {PRESETS.map((p) => {
            const n = p.weeks === "all" ? insight.weeks : Math.min(p.weeks, insight.weeks);
            /** A preset as long as the history or longer is All: only All lights. */
            const covered = p.weeks !== "all" && p.weeks >= insight.weeks;
            const on = to === last && to - from + 1 === n && !covered;
            return (
              <Chip key={p.key} selected={on} onClick={() => !on && goTo(insight.weeks - n, last)}>
                {t(p.key)}
              </Chip>
            );
          })}
        </div>
      </Card>

      <div className={styles.lower}>
        <Card className={styles.donutCard}>
          <div className={styles.cardHead}>
            <div>
              <h2 className={styles.cardTitle}>{t("insight.where")}</h2>
              <div className={styles.cardSub}>{t("insight.where-hint")}</div>
            </div>
            {focus && (
              <Button variant="quiet" size="small" onClick={() => setSelected(null)}>
                {t("insight.clear")}
              </Button>
            )}
          </div>
          <div className={styles.donutBox}>
            <Donut
              slices={rows.map((r) => ({ key: r.key, value: r.value, color: r.color, label: rowName(r) }))}
              selected={focusKey}
              onSelect={select}
              value={center.value}
              unit={center.unit}
              line1={center.line1}
              line2={center.line2}
              line2Color={focus?.color}
              label={`${t("insight.where")} · ${center.value} ${center.unit}`}
            />
          </div>
        </Card>

        <Card>
          <div className={styles.cardHead}>
            <div>
              <h2 className={styles.cardTitle}>{t("insight.recipients")}</h2>
              <div className={styles.cardSub}>
                {rows.length === 1
                  ? t("insight.entry-one", { range: rangeLabel })
                  : t("insight.entry-other", { n: rows.length, range: rangeLabel })}
              </div>
            </div>
          </div>
          {rows.length === 0 ? (
            <div className={styles.empty}>{t("insight.empty")}</div>
          ) : (
            <ul className={styles.list}>
              {rows.map((r) => {
                const on = focusKey === r.key;
                const share = r.value / total;
                const group = r.group;
                const unsaved = group?.kind === "recipient" && !group.contact;
                return (
                  <li
                    key={r.key}
                    className={[styles.row, on ? styles.rowOn : "", focusKey && !on ? styles.rowDimmed : ""]
                      .filter(Boolean)
                      .join(" ")}
                  >
                    <div className={styles.rowMain}>
                      <button
                        type="button"
                        className={styles.rowButton}
                        aria-expanded={on}
                        onClick={() => select(r.key)}
                      >
                        {group ? (
                          <Avatar
                            tone={r.tone}
                            size="medium"
                            name={group.kind === "recipient" ? group.name : undefined}
                            text={group.kind === "others" ? `+${group.count}` : unsaved ? "#" : undefined}
                          />
                        ) : (
                          <Avatar tone="warning" size="medium" icon={ReceiptIcon} />
                        )}
                        <span className={styles.rowMid}>
                          <span className={styles.rowTop}>
                            <span className={styles.rowName}>{rowName(r)}</span>
                            <span className={styles.rowValue}>{value(r.value)}</span>
                          </span>
                          <span className={styles.rowBar}>
                            <span className={styles.track}>
                              <span
                                className={styles.fill}
                                style={{ width: `${Math.max(4, (r.value / max) * 100)}%`, background: r.color }}
                              />
                            </span>
                            <span className={styles.rowSub}>
                              {metric === "amount"
                                ? priced
                                  ? `${percent(share)} · ${fiatOf(r.cell.amount)}`
                                  : percent(share)
                                : `${percent(share)} · ${zecText(r.cell.amount)}`}
                            </span>
                          </span>
                        </span>
                      </button>
                      {unsaved && group?.kind === "recipient" && (
                        <IconButton
                          icon={UserPlusIcon}
                          label={t("insight.save-contact")}
                          className={styles.save}
                          onClick={() => setSaveFor(group.address)}
                        />
                      )}
                    </div>
                    {on && (
                      <div className={styles.detail}>
                        <span>
                          <span className={styles.strong}>{sendsText(r.cell.sends)}</span>
                          {" · "}
                          <span className={styles.strong}>{zecText(r.cell.amount)}</span>
                          {group && (
                            <>
                              {" · "}
                              <span className={styles.strong}>{t("insight.memo-bytes", { n: r.cell.bytes })}</span>
                            </>
                          )}
                        </span>
                        {group?.kind === "recipient" && (
                          <span className={styles.address}>{hideAddress(group.address, shorten(group.address))}</span>
                        )}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      </div>

      {saveFor && (
        <SaveContact
          address={saveFor}
          chainLabel={currency === "TAZ" ? "Testnet Zcash" : "Zcash"}
          modalIsOpen
          closeModal={() => setSaveFor(null)}
          onSave={(label) =>
            addAddressBookEntry(
              label,
              saveFor,
              currentWallet?.chain_name || ServerChainNameEnum.mainChainName,
              ZEC_SWAP_CHAIN,
            )
          }
        />
      )}
    </Screen>
  );
};

export default Insight;
