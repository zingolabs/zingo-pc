import React, { useContext, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ContextApp } from "../../context/ContextAppState";
import { addressNames } from "../addressBook/AddressbookImpl";
import { native } from "../../electronBridge";
import { useI18n } from "../../i18n/i18n";
import routes from "../../constants/routes.json";
import Utils from "../../utils/utils";
import { useDiscreet } from "../common/useDiscreet";
import { shorten } from "../history/components/TransferRow";
import Button from "../ui/Button";
import { Card } from "../ui/Card";
import { EmptyState } from "../ui/EmptyState";
import { ProgressRing } from "../ui/Progress";
import Screen from "../ui/Screen";
import { Segmented } from "../ui/Segmented";
import styles from "./Insight.module.css";

type Metric = "sent" | "count" | "memo";

/** What zingolib reports per address, the fee under `fee`. */
type Totals = Record<string, number>;

type Row = { key: string; label: string; sub: string; value: number; color: string; fee: boolean };

/** One colour per recipient, in turn; the fee keeps the warning colour. */
const PALETTE = [
  "var(--fg-ironwood)",
  "var(--fg-sapling)",
  "var(--fg-orchard)",
  "var(--fg-category-1)",
  "var(--fg-category-3)",
];
const FEE_COLOR = "var(--fg-warning)";

/** The donut's geometry, in its own 192-unit box. */
const SIZE = 192;
const RADIUS = 74;
const STROKE = 20;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

const parse = async (call: () => Promise<string>, what: string): Promise<Totals> => {
  try {
    return JSON.parse(await call()) as Totals;
  } catch (error) {
    console.error(`Critical Error insight ${what} ${error}`);
    return {};
  }
};

/**
 * Where the wallet's money went: the amount sent to each recipient (with the
 * network fees), the number of sends, and the memo bytes, from zingolib's
 * per-address totals.
 */
const Insight = () => {
  const { t } = useI18n();
  const navigate = useNavigate();
  const { addressBook, currentWallet, info } = useContext(ContextApp);
  const { hide } = useDiscreet();
  const [metric, setMetric] = useState<Metric>("sent");
  const [totals, setTotals] = useState<Record<Metric, Totals> | null>(null);
  const [hover, setHover] = useState<number>(-1);
  const walletName = currentWallet?.alias ?? "";

  useEffect(() => {
    let live = true;
    (async () => {
      const [sent, count, memo] = await Promise.all([
        parse(native.get_total_value_to_address, "sent"),
        parse(native.get_total_spends_to_address, "sends"),
        parse(native.get_total_memobytes_to_address, "memo bytes"),
      ]);
      if (live) setTotals({ sent, count, memo });
    })();
    return () => {
      live = false;
    };
  }, []);

  const contactOf = useMemo(() => addressNames(addressBook), [addressBook]);

  const rows: Row[] = useMemo(() => {
    if (!totals) return [];
    const entries = Object.entries(totals[metric]).filter(([, v]) => v > 0);
    const recipients = entries
      .filter(([k]) => k !== "fee")
      .map(([address, raw]) => ({
        address,
        value: metric === "sent" ? raw / 10 ** 8 : raw,
      }))
      .sort((a, b) => b.value - a.value)
      .map(
        ({ address, value }, i): Row => ({
          key: address,
          label: contactOf.get(address) ?? shorten(address),
          sub: contactOf.has(address) ? shorten(address) : "",
          value,
          color: PALETTE[i % PALETTE.length],
          fee: false,
        }),
      );
    const fee = metric === "sent" ? (totals.sent.fee ?? 0) / 10 ** 8 : 0;
    return fee > 0
      ? [
          ...recipients,
          { key: "fee", label: t("insight.fees"), sub: t("insight.fees-sub"), value: fee, color: FEE_COLOR, fee: true },
        ]
      : recipients;
  }, [totals, metric, contactOf, t]);

  const total = rows.reduce((s, r) => s + r.value, 0);
  const max = rows.reduce((m, r) => Math.max(m, r.value), 0);
  const recipients = rows.filter((r) => !r.fee).length;

  const format = (v: number): string =>
    metric === "sent"
      ? hide(`${Utils.maxPrecisionTrimmed(v)} ${info.currencyName}`)
      : metric === "count"
        ? v === 1
          ? t("insight.send-one")
          : t("insight.send-other", { n: v })
        : `${v} B`;
  const share = (v: number): string => {
    const pct = (v / total) * 100;
    return `${pct.toFixed(pct < 1 ? 2 : 1)}%`;
  };

  const hovered = rows[hover];
  const anySent = !!totals && Object.values(totals.sent).some((v) => v > 0);

  let start = 0;
  const segments = rows.map((r, i) => {
    const frac = r.value / total;
    const dash = `${Math.max(4, frac * CIRCUMFERENCE).toFixed(2)} ${CIRCUMFERENCE.toFixed(2)}`;
    const offset = (-start * CIRCUMFERENCE).toFixed(2);
    start += frac;
    return (
      <circle
        key={r.key}
        cx={SIZE / 2}
        cy={SIZE / 2}
        r={RADIUS}
        fill="none"
        stroke={r.color}
        strokeWidth={STROKE}
        strokeDasharray={dash}
        strokeDashoffset={offset}
        transform={`rotate(-90 ${SIZE / 2} ${SIZE / 2})`}
        className={hover !== -1 && hover !== i ? styles.dimmed : undefined}
        onMouseEnter={() => setHover(i)}
        onMouseLeave={() => setHover(-1)}
      >
        <title>{`${r.label}: ${format(r.value)} (${share(r.value)})`}</title>
      </circle>
    );
  });

  const back = (
    <Button variant="quiet" size="small" onClick={() => navigate(routes.SETTINGS, { state: { tab: "tools" } })}>
      ← {t("insight.back")}
    </Button>
  );

  return (
    <Screen title={t("insight.title")}>
      <Card>
        {!totals ? (
          <>
            <div className={styles.head}>
              <h2 className={styles.title}>{t("insight.title")}</h2>
              {back}
            </div>
            <div className={styles.state}>
              <div className={styles.stateTitle}>{t("insight.loading")}</div>
              <div className={styles.stateText}>{t("insight.loading-sub", { name: walletName })}</div>
              <ProgressRing label={t("insight.loading")} size={24} tone="syncing" />
            </div>
          </>
        ) : !anySent ? (
          <>
            <div className={styles.head}>
              <h2 className={styles.title}>{t("insight.title")}</h2>
              {back}
            </div>
            <EmptyState title={t("insight.empty-title")}>
              {t("insight.empty-text", { name: walletName, currency: info.currencyName })}
            </EmptyState>
          </>
        ) : (
          <>
            <div className={styles.head}>
              <Segmented<Metric>
                label={t("insight.metric")}
                value={metric}
                onChange={(m) => {
                  setMetric(m);
                  setHover(-1);
                }}
                options={[
                  { value: "sent", label: t("insight.tab-sent", { currency: info.currencyName }) },
                  { value: "count", label: t("insight.tab-count") },
                  { value: "memo", label: t("insight.tab-memo") },
                ]}
              />
              {back}
            </div>

            <div className={styles.tip} aria-live="polite">
              {hovered ? (
                <>
                  <span className={styles.tipLabel}>{hovered.label}</span>
                  {hovered.sub && <span className={styles.muted}>({hovered.sub})</span>}
                  <span>·</span>
                  <span className={styles.tipValue}>{format(hovered.value)}</span>
                  <span>·</span>
                  <span className={styles.mono}>{share(hovered.value)}</span>
                </>
              ) : (
                <span className={styles.muted}>{t("insight.hover")}</span>
              )}
            </div>

            {rows.length === 0 ? (
              <div className={styles.noData}>{t("insight.no-data")}</div>
            ) : (
              <div className={styles.grid}>
                <div className={styles.donutBox}>
                  <svg
                    width={SIZE}
                    height={SIZE}
                    viewBox={`0 0 ${SIZE} ${SIZE}`}
                    role="img"
                    aria-label={`${format(total)} · ${t("insight.recipients", { n: recipients })}`}
                  >
                    <circle
                      cx={SIZE / 2}
                      cy={SIZE / 2}
                      r={RADIUS}
                      fill="none"
                      className={styles.donutTrack}
                      strokeWidth={STROKE}
                    />
                    {segments}
                    <text x={SIZE / 2} y={SIZE / 2 - 4} textAnchor="middle" className={styles.donutTotal}>
                      {format(total)}
                    </text>
                    <text x={SIZE / 2} y={SIZE / 2 + 16} textAnchor="middle" className={styles.donutSub}>
                      {metric === "sent" && rows.some((r) => r.fee)
                        ? t("insight.recipients-fees", { n: recipients })
                        : t("insight.recipients", { n: recipients })}
                    </text>
                  </svg>
                </div>

                <div className={styles.barsPanel}>
                  <ul className={styles.bars}>
                    {rows.map((r, i) => (
                      <li
                        key={r.key}
                        className={`${styles.bar} ${hover !== -1 && hover !== i ? styles.dimmed : ""}`}
                        onMouseEnter={() => setHover(i)}
                        onMouseLeave={() => setHover(-1)}
                      >
                        <div className={styles.barTop}>
                          <span className={styles.barName}>
                            <span className={styles.swatch} style={{ background: r.color }} />
                            <span>{r.label}</span>
                            {r.sub && <span className={styles.muted}>{r.sub}</span>}
                          </span>
                          <span className={styles.barValue}>
                            {format(r.value)} · {share(r.value)}
                          </span>
                        </div>
                        <div className={styles.track}>
                          <div
                            className={styles.fill}
                            style={{ width: `${Math.max(4, (r.value / max) * 100)}%`, background: r.color }}
                          />
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            )}
          </>
        )}
      </Card>
    </Screen>
  );
};

export default Insight;
