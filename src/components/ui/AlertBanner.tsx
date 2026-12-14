import React from "react";
import { CircleAlertIcon, InfoIcon, TriangleAlertIcon, type LucideIcon } from "lucide-react";
import Icon from "./Icon";
import styles from "./Surface.module.css";

export type BannerTone = "info" | "warning" | "danger";

const look: Record<BannerTone, { className: string; icon: LucideIcon; role: "status" | "alert" }> = {
  info: { className: styles.bannerInfo, icon: InfoIcon, role: "status" },
  warning: { className: styles.bannerWarning, icon: TriangleAlertIcon, role: "status" },
  danger: { className: styles.bannerDanger, icon: CircleAlertIcon, role: "alert" },
};

type AlertBannerProps = {
  tone: BannerTone;
  title?: React.ReactNode;
  children: React.ReactNode;
  /** A small button or link on the right. */
  action?: React.ReactNode;
  className?: string;
};

/** A notice inside a view: pending funds, a failed broadcast, a waiting mixnet. */
const AlertBanner = ({ tone, title, children, action, className }: AlertBannerProps) => {
  const { className: toneClass, icon, role } = look[tone];
  return (
    <div role={role} className={[styles.banner, toneClass, className ?? ""].filter(Boolean).join(" ")}>
      <Icon icon={icon} size="md" />
      <div className={styles.bannerBody}>
        {title && <div className={styles.bannerTitle}>{title}</div>}
        {children}
      </div>
      {action}
    </div>
  );
};

export default AlertBanner;
