import React from "react";
import type { ServerHealthLevel } from "../../rpc/components/serverHealth";
import styles from "./StatusIcons.module.css";

const DOT: Record<ServerHealthLevel, string> = {
  unknown: styles.dotUnknown,
  ok: styles.dotOk,
  slow: styles.dotSlow,
  unstable: styles.dotSlow,
  down: styles.dotDown,
  unusable: styles.dotDown,
};

/** Mobile's ServerIcon: a database cylinder with the server's health as a dot cut out of its corner. */
const ServerIcon = ({ level, size = 20 }: { level: ServerHealthLevel; size?: number }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 32 32"
    fill="none"
    className={styles.server}
    data-health={level}
    data-testid="server-health-dot"
    aria-hidden="true"
  >
    <path d="M22.5 9C22.5 10.6569 18.9183 12 14.5 12C10.0817 12 6.5 10.6569 6.5 9C6.5 7.34315 10.0817 6 14.5 6C18.9183 6 22.5 7.34315 22.5 9Z" />
    <path d="M6.5 9V16M6.5 16V23C6.5 24.7 10.1 26 14.5 26C18.9 26 22.5 24.7 22.5 23V16M6.5 16C6.5 17.7 10.1 19 14.5 19C18.9 19 22.5 17.7 22.5 16M22.5 16V9" />
    <circle cx="25.5" cy="25.5" r="5.5" className={DOT[level]} />
  </svg>
);

export default ServerIcon;
