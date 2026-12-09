import React from "react";
import { ChevronRightIcon } from "lucide-react";

import styles from "./SwapExecute.module.css";
import Icon from "../ui/Icon";
import TokenLogo from "./TokenLogo";
import type { TokenEntryType } from "../../swap";

export type PairHeroLeg = {
  token: TokenEntryType;
  label: string;
  amount: string;
  symbol: string;
  fiat?: string;
  /** "pos" for what arrived, "struck" for what never did. */
  tone?: "default" | "pos" | "struck";
};

type PairHeroProps = {
  title: string;
  sent: PairHeroLeg;
  received: PairHeroLeg;
  /** Under the pair: a status. */
  badge?: React.ReactNode;
};

const Leg = ({ leg }: { leg: PairHeroLeg }) => (
  <div className={styles.heroLeg}>
    <TokenLogo token={leg.token} size={36} surfaceColor="var(--bg-surface)" forceBadge />
    <span className={styles.heroLabel}>{leg.label}</span>
    <span
      className={`${styles.heroAmount} ${leg.tone === "pos" ? styles.heroPos : ""} ${
        leg.tone === "struck" ? styles.heroStruck : ""
      }`}
    >
      {leg.amount}
      <small>{leg.symbol}</small>
    </span>
    {!!leg.fiat && <span className={styles.heroFiat}>{leg.fiat}</span>}
  </div>
);

/** A swap at a glance: what is sent on one side, what is received on the other. */
const PairHero: React.FC<PairHeroProps> = ({ title, sent, received, badge }) => (
  <div className={styles.hero}>
    <div className={styles.heroTitle}>{title}</div>
    <div className={styles.heroRow}>
      <Leg leg={sent} />
      <span className={styles.heroChevron}>
        <Icon icon={ChevronRightIcon} size="md" />
      </span>
      <Leg leg={received} />
    </div>
    {badge && <div className={styles.heroBadge}>{badge}</div>}
  </div>
);

export default PairHero;
