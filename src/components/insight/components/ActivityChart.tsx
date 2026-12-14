import React, { useLayoutEffect, useRef, useState } from "react";
import { colorOf, Group, Insight, Metric, metricOf, niceTop } from "../insightModel";
import { MASK } from "../../common/useDiscreet";
import styles from "../Insight.module.css";

/** The chart's box in pixels: the width follows the card, the rest is fixed. */
const FALLBACK_W = 820;
const H = 190;
const PAD_L = 42;
const PAD_R = 12;
const PAD_T = 14;
const PAD_B = 26;
const GAP = 1.5;

type ActivityChartProps = {
  insight: Insight;
  metric: Metric;
  from: number;
  to: number;
  week: number;
  onWeek: (week: number) => void;
  /** Whether a group's segments step back for the selected recipient. */
  dimmed: (g: number) => boolean;
  name: (group: Group) => string;
  dayLabel: (w: number) => string;
  rangeLabel: (w: number) => string;
  value: (v: number) => string;
  totalLabel: string;
  noneLabel: string;
  /** Discreet mode hides the axis, which gives the amounts' scale away. */
  masked: boolean;
  label: string;
};

/** Stacked weekly bars, one colour per recipient, with the week under the pointer broken down. */
const ActivityChart = ({
  insight,
  metric,
  from,
  to,
  week,
  onWeek,
  dimmed,
  name,
  dayLabel,
  rangeLabel,
  value,
  totalLabel,
  noneLabel,
  masked,
  label,
}: ActivityChartProps) => {
  const stage = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(FALLBACK_W);
  useLayoutEffect(() => {
    const measure = () => setWidth(stage.current?.clientWidth || FALLBACK_W);
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, []);

  const n = to - from + 1;
  const plotW = width - PAD_L - PAD_R;
  const plotH = H - PAD_T - PAD_B;
  const slot = plotW / Math.max(1, n);
  const barW = Math.max(3, Math.min(34, slot * 0.62));
  const columns = Array.from({ length: n }, (_, i) =>
    insight.groups.map((_g, g) => metricOf(insight.cells[g][from + i], metric)),
  );
  const top = niceTop(Math.max(0, ...columns.map((c) => c.reduce((s, v) => s + v, 0))), metric);
  const tick = (v: number): string =>
    metric === "amount" ? (masked && v > 0 ? MASK : String(Number(v.toPrecision(4)))) : String(Number(v.toFixed(1)));
  let step = n <= 6 ? 1 : n <= 14 ? 2 : 4;
  while (n / step > plotW / 64) step *= 2;

  const shown = week >= from && week <= to ? week : -1;
  const tipRows =
    shown < 0
      ? []
      : columns[shown - from]
          .map((v, g) => ({ v, g }))
          .filter((r) => r.v > 0)
          .sort((a, b) => b.v - a.v);
  const tipTotal = tipRows.reduce((s, r) => s + r.v, 0);

  return (
    <div ref={stage} className={styles.chartStage}>
      {shown >= 0 && (
        <div className={styles.tip} data-testid="insight-tip">
          <div className={styles.tipHead}>{rangeLabel(shown)}</div>
          {tipRows.length === 0 && <div className={styles.muted}>{noneLabel}</div>}
          {tipRows.map((r) => (
            <div key={r.g} className={styles.tipRow}>
              <span className={styles.tipName}>
                <span className={styles.dot} style={{ background: colorOf(insight.groups[r.g].tone) }} />
                <span className={styles.ellipsis}>{name(insight.groups[r.g])}</span>
              </span>
              <span className={styles.semibold}>{value(r.v)}</span>
            </div>
          ))}
          {tipRows.length > 0 && (
            <div className={styles.tipTotal}>
              <span>{totalLabel}</span>
              <span>{value(tipTotal)}</span>
            </div>
          )}
        </div>
      )}
      <svg width={width} height={H} role="img" aria-label={label} className={styles.chart}>
        {[0, 0.5, 1].map((f) => {
          const y = PAD_T + plotH * (1 - f);
          return (
            <React.Fragment key={f}>
              <line
                x1={PAD_L}
                x2={width - PAD_R}
                y1={y}
                y2={y}
                className={styles.grid}
                strokeDasharray={f === 0 ? undefined : "3 4"}
              />
              <text x={PAD_L - 8} y={y + 4} textAnchor="end" className={styles.tick}>
                {tick(top * f)}
              </text>
            </React.Fragment>
          );
        })}
        {columns.map((column, i) => {
          const w = from + i;
          const cx = PAD_L + i * slot + slot / 2;
          let y0 = PAD_T + plotH;
          const segments = column.flatMap((v, g) => {
            if (v <= 0) return [];
            const h = Math.max(3, (v / top) * plotH);
            const y = y0 - h;
            y0 = y - GAP;
            return [{ g, y, h }];
          });
          const labelled = w === to || (i % step === 0 && n - 1 - i >= Math.ceil(step / 2));
          return (
            <g
              key={w}
              data-testid={`insight-week-${w}`}
              className={`${styles.week} ${shown >= 0 && shown !== w ? styles.weekFaded : ""}`}
              onMouseEnter={() => onWeek(w)}
              onMouseLeave={() => onWeek(-1)}
              onClick={() => onWeek(w)}
            >
              <rect x={PAD_L + i * slot} y={PAD_T} width={slot} height={plotH} className={styles.hit} />
              <g key={`${from}-${to}-${metric}`} className={styles.bar}>
                {segments.map((s, k) => (
                  <rect
                    key={s.g}
                    x={cx - barW / 2}
                    y={s.y}
                    width={barW}
                    height={Math.max(2, s.h - 1)}
                    rx={k === segments.length - 1 ? 4 : 1}
                    fill={colorOf(insight.groups[s.g].tone)}
                    className={dimmed(s.g) ? styles.segmentDimmed : undefined}
                  />
                ))}
              </g>
              {labelled && (
                <text x={cx} y={H - 6} textAnchor="middle" className={styles.tick}>
                  {dayLabel(w)}
                </text>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
};

export default ActivityChart;
