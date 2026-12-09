import React from "react";
import { Link } from "react-router-dom";
import styles from "../Sidebar.module.css";
import routes from "../../../constants/routes.json";
import type { LucideIcon } from "lucide-react";
import Icon from "../../ui/Icon";

type SidebarMenuItemProps = {
  name: string;
  routeName: string;
  currentRoute: string;
  iconname: LucideIcon;
  /** A word under the name, smaller than it, so the longest labels still fit the column. */
  qualifier?: string;
  /** The collapsed rail: the icon alone, the name moves to the tooltip and the accessible name. */
  compact?: boolean;
  /** A count at the end of the line, hidden in the rail: how many memos Messages holds. */
  badge?: number;
};

const SidebarMenuItem = ({
  name,
  routeName,
  currentRoute,
  iconname,
  qualifier,
  compact,
  badge,
}: SidebarMenuItemProps) => {
  const isActive: boolean =
    (currentRoute.endsWith("app.html") && routeName === routes.HOME) || currentRoute === routeName;

  const classes = [styles.item, isActive ? styles.itemActive : "", compact ? styles.itemCompact : ""]
    .filter(Boolean)
    .join(" ");

  return (
    <Link
      to={routeName}
      className={classes}
      aria-current={isActive ? "page" : undefined}
      aria-label={compact ? name : undefined}
      title={compact ? name : undefined}
    >
      <Icon icon={iconname} size="md" className={styles.itemIcon} />
      {!compact && (
        <span className={styles.itemLabel}>
          <span>{name}</span>
          {!!qualifier && <span className={styles.qualifier}>{qualifier}</span>}
        </span>
      )}
      {!compact && !!badge && <span className={styles.badge}>{badge}</span>}
    </Link>
  );
};

export default SidebarMenuItem;
