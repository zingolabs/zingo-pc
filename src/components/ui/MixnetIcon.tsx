import React from "react";
import nymOn from "../../assets/nym-on.svg";
import nymOff from "../../assets/nym-off.svg";
import styles from "./StatusIcons.module.css";

export type MixnetPhase = "ready" | "connecting" | "retrying" | "lost" | "off";

/** The phase the logo draws for a `mixnet.status.*` key: what is not known reads as lost. */
export const mixnetPhase = (statusKey: string): MixnetPhase => {
  switch (statusKey) {
    case "mixnet.status.ready":
      return "ready";
    case "mixnet.status.bootstrapping":
      return "connecting";
    case "mixnet.status.retrying":
      return "retrying";
    case "mixnet.status.off":
      return "off";
    default:
      return "lost";
  }
};

/** Nym's own logo, for places of status and identity; never in a Badge or a Button. */
export const NymLogo = ({ size }: { size: number }) => <img src={nymOn} width={size} height={size} alt="" />;

/** Mobile's MixnetIcon: the logo in an arc that orbits while it connects, a red ring once lost, grey when off. */
const MixnetIcon = ({ phase, size = 20 }: { phase: MixnetPhase; size?: number }) => {
  const logo = Math.round(size * 0.64);
  const orbiting = phase === "connecting" || phase === "retrying";
  return (
    <span className={styles.mixnet} style={{ width: size, height: size }} data-phase={phase} data-testid="mixnet-icon">
      {(orbiting || phase === "lost") && (
        <svg className={styles.halo} viewBox="0 0 22 22" aria-hidden="true">
          <rect x="1" y="1" width="20" height="20" rx="6" ry="6" className={styles[phase]} />
        </svg>
      )}
      <img src={phase === "off" ? nymOff : nymOn} width={logo} height={logo} alt="" />
    </span>
  );
};

export default MixnetIcon;
