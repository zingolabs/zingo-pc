import React from "react";
import { ArrowRightIcon } from "lucide-react";
import Icon from "../ui/Icon";
import styles from "./Migration.module.css";

/** Ironwood's mark: growth rings. */
export const IronwoodRings = () => (
  <svg className={styles.mark} viewBox="0 0 64 64" aria-hidden="true">
    <circle cx="32" cy="32" r="30" className={styles.ringsWood} />
    <circle cx="32" cy="32" r="23" className={styles.ringsLine} />
    <circle cx="30" cy="34" r="15" className={styles.ringsLine} />
    <circle cx="28" cy="36" r="8" className={styles.ringsLine} />
    <circle cx="27" cy="37" r="3" className={styles.ringsCore} />
  </svg>
);

/** Orchard's mark: three fruit. */
const OrchardDots = () => (
  <svg className={styles.mark} viewBox="0 0 48 48" aria-hidden="true">
    <circle cx="8.5" cy="12.5" r="8.5" className={styles.orchardFruit} />
    <circle cx="39.5" cy="8.5" r="8.5" className={styles.orchardFruit} />
    <circle cx="19.5" cy="39.5" r="8.5" className={styles.orchardFruit} />
  </svg>
);

type Pool = "orchard" | "ironwood";

/** A pool as a tile with its mark. */
export const PoolCard = ({ pool, size = "large" }: { pool: Pool; size?: "large" | "small" }) => (
  <div
    className={`${styles.poolCard} ${pool === "orchard" ? styles.poolOrchard : styles.poolIronwood} ${
      size === "small" ? styles.poolSmall : ""
    }`}
  >
    {pool === "orchard" ? <OrchardDots /> : <IronwoodRings />}
  </div>
);

/** Orchard on the left, Ironwood on the right: the move the wizard is about. */
export const HeroStage = ({ orchard, ironwood }: { orchard: string; ironwood: string }) => (
  <div className={styles.hero}>
    <div className={styles.poolCol}>
      <span className={`${styles.poolLabel} ${styles.orchardText}`}>{orchard}</span>
      <PoolCard pool="orchard" />
    </div>
    <span className={styles.heroArrow}>
      <Icon icon={ArrowRightIcon} size="lg" />
    </span>
    <div className={styles.poolCol}>
      <span className={`${styles.poolLabel} ${styles.ironwoodText}`}>{ironwood}</span>
      <PoolCard pool="ironwood" />
    </div>
  </div>
);

/** One note, or a grid of six smaller ones. */
const Notes = ({ many, tone }: { many: boolean; tone: "orchard" | "ironwood" | "outline" }) => {
  const cls = tone === "orchard" ? styles.noteOrchard : tone === "ironwood" ? styles.noteIronwood : styles.noteOutline;
  return many ? (
    <svg className={styles.noteGrid} viewBox="0 0 76 49" aria-hidden="true">
      {[0, 1, 2, 3, 4, 5].map((i) => (
        <rect
          key={i}
          x={1 + (i % 3) * 27}
          y={1 + Math.floor(i / 3) * 27}
          width="20"
          height="20"
          rx="4"
          className={cls}
        />
      ))}
    </svg>
  ) : (
    <svg className={styles.noteLarge} viewBox="0 0 52 52" aria-hidden="true">
      <rect x="1" y="1" width="50" height="50" rx="12" className={cls} />
    </svg>
  );
};

/** Phase 1 splits one note into many; phase 2 moves the many into Ironwood. */
export const PhaseGraphic = ({ phase }: { phase: 1 | 2 }) => (
  <div className={styles.phaseGraphic}>
    {phase === 1 ? <Notes many={false} tone="orchard" /> : <Notes many tone="orchard" />}
    <Icon icon={ArrowRightIcon} size="md" />
    {phase === 1 ? <Notes many tone="outline" /> : <Notes many={false} tone="ironwood" />}
  </div>
);

/** Where the user is in the first three steps. */
export const PagerDots = ({ index }: { index: number }) => (
  <div className={styles.pager} aria-hidden="true">
    {[0, 1, 2].map((i) => (
      <span key={i} className={`${styles.pagerDot} ${i === index ? styles.pagerDotOn : ""}`} />
    ))}
  </div>
);

type StrategyCardProps = {
  selected: boolean;
  onSelect: () => void;
  title: string;
  tag?: React.ReactNode;
  children: React.ReactNode;
};

/** One way to migrate, picked like a radio. */
export const StrategyCard = ({ selected, onSelect, title, tag, children }: StrategyCardProps) => (
  <button
    type="button"
    role="radio"
    aria-checked={selected}
    className={`${styles.strategy} ${selected ? styles.strategyOn : ""}`}
    onClick={onSelect}
  >
    <span className={styles.strategyHead}>
      <span className={styles.strategyTitle}>
        <strong>{title}</strong>
        {tag}
      </span>
      <span className={styles.radioDot} />
    </span>
    <span className={styles.strategyText}>{children}</span>
  </button>
);

/** Before NU6.3 the wizard only shows what would happen. */
export const SimulationBand = ({ children }: { children: React.ReactNode }) => (
  <div className={styles.simBand} role="status">
    {children}
  </div>
);

/** A step's state in the middle of the dialog: working, failed or done. */
export const StateCenter = ({
  mark,
  tone,
  title,
  children,
}: {
  mark: React.ReactNode;
  tone: "working" | "danger" | "done" | "bare";
  title: React.ReactNode;
  children?: React.ReactNode;
}) => (
  <div className={styles.stateCenter}>
    <div
      className={`${styles.stateMark} ${
        tone === "danger"
          ? styles.stateDanger
          : tone === "done"
            ? styles.stateDone
            : tone === "bare"
              ? styles.stateBare
              : styles.stateWorking
      }`}
    >
      {mark}
    </div>
    <div className={styles.stateTitle}>{title}</div>
    {children && <div className={styles.stateText}>{children}</div>}
  </div>
);
