import React from "react";
import type { LucideIcon } from "lucide-react";
import Icon from "./Icon";
import styles from "./Surface.module.css";

type EmptyStateProps = {
  icon?: LucideIcon;
  title: React.ReactNode;
  children?: React.ReactNode;
  action?: React.ReactNode;
};

/** What a list or a view shows when it has nothing yet. */
export const EmptyState = ({ icon, title, children, action }: EmptyStateProps) => (
  <div className={styles.empty}>
    {icon && <Icon icon={icon} size="token-lg" />}
    <div className={styles.emptyTitle}>{title}</div>
    {children}
    {action}
  </div>
);

type SkeletonProps = {
  width?: string;
  height?: string;
  className?: string;
  testId?: string;
};

/** A placeholder block while content loads; it shimmers unless motion is reduced. */
export const Skeleton = ({ width = "100%", height = "var(--leading-body)", className, testId }: SkeletonProps) => (
  <span
    aria-hidden="true"
    data-testid={testId}
    className={[styles.skeleton, className ?? ""].filter(Boolean).join(" ")}
    style={{ width, height }}
  />
);
