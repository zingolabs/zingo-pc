import { useEffect, useId, useState } from "react";
import type { LucideIcon } from "lucide-react";
import { sendArt as art } from "../../../theme/sendArt";
import { DIRECT_TRACK, NYM_TRACK, measure, pointAt } from "./sendFlightPath";
import styles from "./SendFlight.module.css";

export type FlightStage = "build" | "nym" | "pool" | "conf" | "done" | "error";

type SendFlightProps = {
  stage: FlightStage;
  nymOn: boolean;
  /** The confirmations counted so far while the stage is conf. */
  confirmations: number;
  /** In place of the Z seal and the count: what moves from where to where (a shield: Transparent to Ironwood). */
  from?: { icon: LucideIcon; label: string };
  to?: { icon: LucideIcon; label: string };
};

const NYM = measure(NYM_TRACK);
const DIRECT = measure(DIRECT_TRACK);
const ORBIT = { cx: 306, cy: 62, r: 31 };
const NODES = [
  { cx: 118, cy: 94, r: 4.5, at: 0.27 },
  { cx: 172, cy: 52, r: 5, at: 0.52 },
  { cx: 236, cy: 55, r: 4.5, at: 0.78 },
];
const ARCS = [
  "M 309.5 42.3 A 20 20 0 0 1 324.1 70.6",
  "M 320.9 75.4 A 20 20 0 0 1 291.1 75.4",
  "M 287.9 70.6 A 20 20 0 0 1 302.5 42.3",
];
const SPARKS = [
  [306, 24, 2.2, art.direct],
  [337, 40, 2, art.nym],
  [339, 80, 2.2, art.direct],
  [306, 100, 2, art.nym],
  [275, 83, 2.2, art.direct],
  [274, 43, 2, art.nym],
] as const;
const FLIGHT_MS = 1050;
const ORBIT_MS = 3200;
// With reduced motion every stage shows its last frame; a whole number of orbits keeps the plane on the left.
const STILL_MS = ORBIT_MS * 30;

const reducedMotion = (): boolean =>
  typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/** The time since the stage began, a frame at a time. */
const useStageClock = (stage: FlightStage): number => {
  const [elapsed, setElapsed] = useState<number>(0);
  useEffect(() => {
    if (reducedMotion() || typeof requestAnimationFrame === "undefined") {
      setElapsed(STILL_MS);
      return;
    }
    const start = performance.now();
    let frame = requestAnimationFrame(function tick(now) {
      setElapsed(now - start);
      frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
  }, [stage]);
  return elapsed;
};

/** The send's route: the Z seal, the three mix nodes or the direct curve, and the confirmation ring the plane orbits. */
const SendFlight = ({ stage, nymOn, confirmations, from, to }: SendFlightProps) => {
  // useId gives :r0:, and a colon breaks url(#…).
  const id = useId().replace(/:/g, "");
  const edge = `${id}-edge`;
  const wing = `${id}-wing`;
  const el = useStageClock(stage);
  const track = nymOn ? NYM : DIRECT;
  const fail = stage === "error";
  const done = stage === "done";
  const near = stage === "pool" || stage === "conf";
  const filled = done ? 3 : stage === "conf" ? Math.min(3, Math.max(1, confirmations)) : 0;

  let share = 0;
  let plane = { x: 0, y: 0, scale: 0.95, opacity: 1, rotate: 24 };
  if (stage === "build") {
    share = 0.03;
    const at = pointAt(track, share);
    plane = { x: at.x, y: at.y, scale: 0.95, opacity: 1, rotate: 24 };
  } else if (stage === "nym") {
    const f = Math.min(1, el / FLIGHT_MS);
    const eased = f < 0.5 ? 2 * f * f : 1 - Math.pow(-2 * f + 2, 2) / 2;
    share = 0.04 + eased * 0.96;
    const at = pointAt(track, share);
    const ahead = pointAt(track, Math.min(1, share + 0.02));
    const deg = (Math.atan2(ahead.y - at.y, ahead.x - at.x) * 180) / Math.PI + 34;
    plane = { x: at.x, y: at.y, scale: 0.95, opacity: 1, rotate: deg };
  } else if (near) {
    share = 1;
    const angle = Math.PI + ((el % ORBIT_MS) / ORBIT_MS) * Math.PI * 2;
    plane = {
      x: ORBIT.cx + ORBIT.r * Math.cos(angle),
      y: ORBIT.cy + ORBIT.r * Math.sin(angle),
      scale: 0.76,
      opacity: 0.95,
      rotate: (angle * 180) / Math.PI + 122,
    };
  } else if (done) {
    share = 1;
    const f = Math.min(1, el / 900);
    plane = {
      x: ORBIT.cx + 26 + f * 28,
      y: ORBIT.cy - 22 - f * 18,
      scale: 0.72 - f * 0.18,
      opacity: 1 - f,
      rotate: 6,
    };
  } else {
    share = 0.5;
    const at = pointAt(track, share);
    plane = { x: at.x + 12, y: at.y + 18, scale: 0.85, opacity: 0.6, rotate: 115 };
  }

  const lit = fail ? art.failed : nymOn ? art.nym : art.direct;
  const litLength = share * track.total;

  return (
    <div className={styles.stage} aria-hidden="true" data-testid="send-flight">
      <svg className={styles.svg} width={356} height={142} viewBox="0 0 368 150">
        <defs>
          <linearGradient id={edge} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor={art.planeLight} />
            <stop offset="0.55" stopColor={art.planeMid} />
            <stop offset="1" stopColor={art.planeDeep} />
          </linearGradient>
          <linearGradient id={wing} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor={nymOn ? art.nym : art.wingDirect} />
            <stop offset="1" stopColor={art.accent} />
          </linearGradient>
        </defs>

        <path
          d={(nymOn ? NYM_TRACK : DIRECT_TRACK).d}
          fill="none"
          stroke={art.track}
          strokeWidth={2}
          strokeDasharray="3 7"
          strokeLinecap="round"
        />
        <path
          d={(nymOn ? NYM_TRACK : DIRECT_TRACK).d}
          fill="none"
          stroke={lit}
          strokeWidth={2.2}
          strokeLinecap="round"
          strokeDasharray={`${litLength.toFixed(1)} ${(track.total + 10).toFixed(1)}`}
        />

        <circle
          className={styles.spin}
          cx={44}
          cy={94}
          r={22}
          fill={art.nodeFill}
          stroke={art.rim}
          strokeWidth={1.5}
          strokeDasharray="3 4"
        />
        <circle cx={44} cy={94} r={15} fill={art.originFill} stroke={fail ? art.failed : art.accent} strokeWidth={2} />
        {from ? (
          <>
            <from.icon x={36} y={86} width={16} height={16} color={art.text} strokeWidth={2} />
            <text x={44} y={132} fill={art.label} fontSize={11} fontWeight={600} textAnchor="middle">
              {from.label}
            </text>
          </>
        ) : (
          <text
            x={44}
            y={95}
            fill={art.text}
            fontSize={13}
            fontWeight={800}
            textAnchor="middle"
            dominantBaseline="central"
          >
            Z
          </text>
        )}

        {nymOn &&
          NODES.map((node, i) => {
            const failed = fail && i === 1;
            const on = !fail && share >= node.at - 0.04;
            return (
              <circle
                key={i}
                data-testid="send-flight-node"
                cx={node.cx}
                cy={node.cy}
                r={node.r}
                fill={failed ? art.failedFill : on ? art.nodeLitFill : art.nodeFill}
                stroke={failed ? art.failed : on ? art.nym : art.nodeStroke}
                strokeWidth={2}
              />
            );
          })}

        <circle
          className={styles.spin}
          cx={ORBIT.cx}
          cy={ORBIT.cy}
          r={30}
          fill="none"
          stroke={near ? art.rimLit : art.rim}
          strokeWidth={1.5}
          strokeDasharray="4 5"
        />
        {ARCS.map((d, i) => (
          <path
            key={i}
            d={d}
            fill="none"
            stroke={i < filled ? art.direct : art.nodeStroke}
            strokeWidth={2.8}
            strokeLinecap="round"
          />
        ))}
        <circle
          cx={ORBIT.cx}
          cy={ORBIT.cy}
          r={14}
          fill={art.destFill}
          stroke={done ? art.direct : stage === "conf" ? art.destConfirming : art.destStroke}
          strokeWidth={1.6}
        />
        {to && (
          <>
            <to.icon x={ORBIT.cx - 8} y={ORBIT.cy - 8} width={16} height={16} color={art.text} strokeWidth={2} />
            <text
              x={ORBIT.cx}
              y={112}
              fill={done ? art.text : art.label}
              fontSize={11}
              fontWeight={600}
              textAnchor="middle"
            >
              {to.label}
            </text>
          </>
        )}
        {!done && !to && (
          <text
            x={ORBIT.cx}
            y={62.5}
            fill={art.text}
            fontSize={11}
            fontWeight={700}
            textAnchor="middle"
            dominantBaseline="central"
          >
            {filled}/3
          </text>
        )}
        {done && to && (
          <g data-testid="send-flight-check">
            <circle
              cx={ORBIT.cx + 13}
              cy={ORBIT.cy + 13}
              r={7.5}
              fill={art.accent}
              stroke={art.destFill}
              strokeWidth={2}
            />
            <path
              d={`M ${ORBIT.cx + 9.8} ${ORBIT.cy + 13.2} L ${ORBIT.cx + 12.2} ${ORBIT.cy + 15.6} L ${ORBIT.cx + 16.6} ${ORBIT.cy + 10.8}`}
              fill="none"
              stroke={art.planeBody}
              strokeWidth={1.8}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </g>
        )}
        {done && (
          <>
            {!to && (
              <path
                d="M 300 62.5 L 304.2 66.7 L 312.5 57.5"
                fill="none"
                stroke={art.direct}
                strokeWidth={2.8}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            )}
            {SPARKS.map(([cx, cy, r, color], i) => (
              <circle key={i} cx={cx} cy={cy} r={r} fill={color} />
            ))}
          </>
        )}

        {fail && (
          <g data-testid="send-flight-failed">
            <path
              d="M 172 52 C 186 72, 196 90, 204 112"
              fill="none"
              stroke={art.failed}
              strokeWidth={2}
              strokeDasharray="3 5"
              strokeLinecap="round"
            />
            <circle cx={206} cy={120} r={11} fill={art.failedFill} stroke={art.failed} strokeWidth={1.8} />
            <path
              d="M 202 116 L 210 124 M 210 116 L 202 124"
              stroke={art.failedMark}
              strokeWidth={2.2}
              strokeLinecap="round"
            />
          </g>
        )}

        <g
          transform={`translate(${plane.x.toFixed(1)}, ${plane.y.toFixed(1)}) scale(${plane.scale.toFixed(2)})`}
          opacity={plane.opacity.toFixed(2)}
        >
          <g className={styles.float}>
            <g transform={`rotate(${plane.rotate.toFixed(1)})`}>
              <g transform="translate(-14, -13)">
                <path
                  d="M 2 13 L 26 3 L 19 24 L 13 17 L 2 13 Z"
                  fill={art.planeBody}
                  stroke={`url(#${edge})`}
                  strokeWidth={2.1}
                  strokeLinejoin="round"
                />
                <path d="M 13 17 L 25 4 L 19 23 Z" fill={`url(#${wing})`} opacity={0.94} />
                <path
                  d="M 2 13 L 13 17 L 25 4"
                  fill="none"
                  stroke={art.planeMid}
                  strokeWidth={1.5}
                  strokeLinejoin="round"
                />
              </g>
            </g>
          </g>
        </g>
      </svg>
    </div>
  );
};

export default SendFlight;
