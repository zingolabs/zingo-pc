import React, { useEffect, useState } from "react";
import { ArrowRightLeftIcon } from "lucide-react";
import { sendArt as art } from "../../theme/sendArt";
import type { TokenEntryType } from "../../swap";
import Icon from "../ui/Icon";
import TokenLogo from "./TokenLogo";
import nymOn from "../../assets/nym-on.svg";
import styles from "./SwapFlight.module.css";

type SwapFlightProps = {
  from: TokenEntryType;
  to: TokenEntryType;
  provider: string;
  /** The first leg goes through the mixnet: selling ZEC. */
  nym: boolean;
  /** The payment is not seen yet: the coin breathes in place, nothing travels. */
  waiting?: boolean;
};

/** One trip of the token from coin to coin, in ms. */
const TRIP_MS = 1900;
const LEG_IN = "M46 150 C 60 90 100 60 150 60";
const LEG_OUT = "M150 60 C 200 60 240 90 254 150";
type Point = [number, number];
const LEGS: [Point, Point, Point, Point][] = [
  [
    [46, 150],
    [60, 90],
    [100, 60],
    [150, 60],
  ],
  [
    [150, 60],
    [200, 60],
    [240, 90],
    [254, 150],
  ],
];
/** Selling ZEC, the first leg crosses two mix nodes before the provider. */
const NODES = [
  { x: 74, y: 92, at: 0.18 },
  { x: 115, y: 66, at: 0.36 },
];

const reducedMotion = (): boolean =>
  typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

const cubic = (a: number, b: number, c: number, d: number, t: number): number => {
  const u = 1 - t;
  return u * u * u * a + 3 * u * u * t * b + 3 * u * t * t * c + t * t * t * d;
};

/** Where the token is a share `p` into the route: the first half is the first leg. */
const routeAt = (p: number): Point => {
  const [p0, p1, p2, p3] = LEGS[p < 0.5 ? 0 : 1];
  const t = p < 0.5 ? p * 2 : (p - 0.5) * 2;
  return [cubic(p0[0], p1[0], p2[0], p3[0], t), cubic(p0[1], p1[1], p2[1], p3[1], t)];
};

/** cubic-bezier(0.45, 0, 0.25, 1), the trip's easing, solved for x by bisection. */
const ease = (x: number): number => {
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 20; i++) {
    const mid = (lo + hi) / 2;
    if (cubic(0, 0.45, 0.25, 1, mid) < x) lo = mid;
    else hi = mid;
  }
  return cubic(0, 0, 1, 1, (lo + hi) / 2);
};

/** Linear interpolation of `x` over the stops `xs` onto `ys`, clamped at both ends. */
const lerp = (x: number, xs: number[], ys: number[]): number => {
  if (x <= xs[0]) return ys[0];
  for (let i = 1; i < xs.length; i++) {
    if (x <= xs[i]) return ys[i - 1] + ((x - xs[i - 1]) / (xs[i] - xs[i - 1])) * (ys[i] - ys[i - 1]);
  }
  return ys[ys.length - 1];
};

/** The share of the trip done, a frame at a time; null when nothing travels. */
const useTripClock = (running: boolean): number | null => {
  const [clock, setClock] = useState<number | null>(null);
  useEffect(() => {
    if (!running || reducedMotion() || typeof requestAnimationFrame === "undefined") {
      setClock(null);
      return;
    }
    const start = performance.now();
    let frame = requestAnimationFrame(function tick(now) {
      setClock(((now - start) % TRIP_MS) / TRIP_MS);
      frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
  }, [running]);
  return clock;
};

/** ZEC travels in the accent green; the other coin in the text colour. */
const coinColor = (token: TokenEntryType): string =>
  token.chain.toUpperCase() === "ZEC" ? "var(--fg-accent)" : "var(--fg-default)";

/**
 * A swap on its way, drawn as mobile's SwapFlight: the coin you send on the
 * left, the one you get on the right, the provider in the middle, and a token
 * that leaves in the colour of one and arrives in the colour of the other.
 * Selling ZEC, the first leg goes through NYM and lights its mix nodes.
 * Waiting for a payment from another wallet, the coin you send breathes and
 * nothing travels.
 */
const SwapFlight: React.FC<SwapFlightProps> = ({ from, to, provider, nym, waiting = false }) => {
  const clock = useTripClock(!waiting);
  const vars = {
    "--flight-dim": art.nodeStroke,
    "--flight-start": coinColor(from),
    "--flight-end": coinColor(to),
  } as React.CSSProperties;

  const coin = (token: TokenEntryType, left: number, breathes: boolean) => (
    <div
      className={`${styles.coin} ${breathes ? styles.breathing : ""}`}
      style={{ left: left - 5 }}
      data-testid={breathes ? "swap-flight-waiting" : undefined}
    >
      <TokenLogo token={token} size={44} surfaceColor="var(--bg-surface)" />
    </div>
  );

  let tokenStyle: React.CSSProperties | undefined;
  let mix = 0;
  if (clock !== null) {
    const p = ease(clock);
    const [x, y] = routeAt(p);
    const scale = lerp(p, [0, 0.12, 1], [0.6, 1, 0.7]);
    mix = lerp(p, [0.45, 0.55], [0, 1]);
    tokenStyle = {
      opacity: lerp(p, [0, 0.12, 0.86, 1], [0, 1, 1, 0]),
      transform: `translate(${(x - 7).toFixed(1)}px, ${(y - 7).toFixed(1)}px) scale(${scale.toFixed(3)})`,
    };
  }

  return (
    <div className={styles.flight} style={vars} aria-hidden="true" data-testid="swap-flight">
      <svg className={styles.svg} width={300} height={200} viewBox="0 0 300 200">
        <path
          d={LEG_IN}
          fill="none"
          stroke={nym ? "var(--fg-nym)" : art.nodeStroke}
          strokeOpacity={nym ? 0.55 : 1}
          strokeWidth={2}
          strokeDasharray="1 7"
          strokeLinecap="round"
        />
        <path
          d={LEG_OUT}
          fill="none"
          stroke={art.nodeStroke}
          strokeWidth={2}
          strokeDasharray="1 7"
          strokeLinecap="round"
        />
        {nym &&
          NODES.map((node) => {
            const on = clock === null ? 0 : lerp((clock + 1 - node.at) % 1, [0, 0.04, 0.2, 1], [1, 1, 0, 0]);
            return (
              <g key={node.at} data-testid="swap-flight-node">
                <circle
                  cx={node.x}
                  cy={node.y}
                  r={5}
                  fill="var(--bg-surface)"
                  stroke={art.nodeStroke}
                  strokeWidth={2}
                />
                <circle
                  cx={node.x}
                  cy={node.y}
                  r={5 * (1 + 0.35 * on)}
                  fill="var(--bg-nym-subtle)"
                  stroke="var(--fg-nym)"
                  strokeWidth={2}
                  opacity={on}
                />
              </g>
            );
          })}
      </svg>
      {coin(from, 24, waiting)}
      {coin(to, 232, false)}
      <div className={styles.provider}>
        <Icon icon={ArrowRightLeftIcon} size="sm" />
      </div>
      <div className={styles.providerName}>{provider}</div>
      {nym && (
        <div className={styles.nym} data-testid="swap-flight-nym">
          <img src={nymOn} width={12} height={12} alt="" />
          NYM
        </div>
      )}
      {!!tokenStyle && (
        <div className={styles.token} style={tokenStyle} data-testid="swap-flight-token">
          <span className={styles.tokenEnd} style={{ opacity: mix }} />
        </div>
      )}
    </div>
  );
};

export default SwapFlight;
