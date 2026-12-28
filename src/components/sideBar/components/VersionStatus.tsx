import React from "react";
import { useNavigate } from "react-router-dom";
import { CheckIcon } from "lucide-react";
import { useI18n } from "../../../i18n/i18n";
import routes from "../../../constants/routes.json";
import { useNewRelease } from "../../../updates/newRelease";
import Icon from "../../ui/Icon";
import styles from "../Sidebar.module.css";

/**
 * After the version under the logo: a check once a check confirmed it is the
 * latest, or the newer version, which opens the Dashboard with its notice
 * brought back and lit.
 */
export const VersionStatus = () => {
  const { t } = useI18n();
  const navigate = useNavigate();
  const { known, reveal } = useNewRelease();
  if (!known) return null;
  if (!known.newer) {
    return (
      <span className={styles.versionLatest} title={t("updates.pill-latest")} aria-label={t("updates.pill-latest")}>
        <Icon icon={CheckIcon} size="sm" />
      </span>
    );
  }
  return (
    <button
      type="button"
      className={styles.versionNewer}
      aria-label={t("updates.pill-show")}
      onClick={() => {
        reveal();
        navigate(routes.DASHBOARD);
      }}
    >
      · {t("updates.pill-available", { version: known.release.version })}
    </button>
  );
};

/** Folded sidebar: a dot on the logo when a newer version is out. */
export const VersionDot = () => {
  const { t } = useI18n();
  const { known } = useNewRelease();
  if (!known?.newer) return null;
  const label: string = t("updates.pill-available", { version: known.release.version });
  return <span className={styles.versionDot} role="img" aria-label={label} title={label} />;
};
