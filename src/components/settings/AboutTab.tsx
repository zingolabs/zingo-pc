import React, { useContext, useEffect } from "react";
import { BugIcon, DownloadIcon, ExternalLinkIcon, ScaleIcon } from "lucide-react";
import { isSandboxed, shell } from "../../electronBridge";
import { useI18n } from "../../i18n/i18n";
import APP_VERSION from "../../version";
import Button from "../ui/Button";
import { Badge } from "../ui/Badge";
import { DetailList, DetailRow } from "../ui/DetailList";
import { runMenuAction } from "../sideBar/menuBridge";
import { ContextApp } from "../../context/ContextAppState";
import { checkForRelease, useNewRelease } from "../../updates/newRelease";
import { formatWhen } from "../../utils/dates";
import { SectionHead, SettingRow } from "./parts";

const RELEASES_URL = "https://github.com/zingolabs/zingo-pc/releases";

/**
 * Check for updates, with what this session learned: a newer release and its
 * page, or the latest as of the last check. Opened before the background
 * check ran, it asks at once: the user came here for it.
 */
const UpdatesRow = () => {
  const { t, language } = useI18n();
  const { mixnetView } = useContext(ContextApp);
  const { known, loaded, notify } = useNewRelease();
  const ready: boolean = mixnetView.statusKey === "mixnet.status.ready";
  const unasked: boolean = loaded && notify && ready && known === null;

  useEffect(() => {
    if (unasked) checkForRelease();
  }, [unasked]);

  if (known?.newer) {
    return (
      <SettingRow
        icon={DownloadIcon}
        title={
          <>
            <span>{t("updates.notice-title", { version: known.release.version, build: known.release.build })}</span>
            <Badge tone="accent">{t("settings.new")}</Badge>
          </>
        }
        subtitle={t("updates.notice-text")}
      >
        <Button
          variant="primary"
          size="small"
          icon={ExternalLinkIcon}
          onClick={() => shell.openExternal(known.release.url)}
        >
          {t("updates.view-release")}
        </Button>
      </SettingRow>
    );
  }
  return (
    <SettingRow
      icon={DownloadIcon}
      title={t("settings.updates-title")}
      subtitle={
        known
          ? t("updates.about-latest", { when: formatWhen(known.checkedAt / 1000, language, t) })
          : t("settings.updates-desc")
      }
    >
      <Button variant="secondary" size="small" icon={ExternalLinkIcon} onClick={() => shell.openExternal(RELEASES_URL)}>
        {t("settings.open-github")}
      </Button>
    </SettingRow>
  );
};

const AboutTab = () => {
  const { t } = useI18n();
  return (
    <>
      <SectionHead
        title={t("settings.about-title")}
        subtitle={t("settings.about-sub")}
        aside={<Badge tone="contact">{APP_VERSION}</Badge>}
      />
      <DetailList>
        <DetailRow label="Zingo PC" value={APP_VERSION} mono />
        <DetailRow label={t("settings.license")} value="MIT License" />
      </DetailList>
      <SettingRow icon={ScaleIcon} title={t("settings.license-title")} subtitle={t("settings.license-desc")}>
        <Button variant="secondary" size="small" icon={ScaleIcon} onClick={() => runMenuAction("about")}>
          {t("settings.license-open")}
        </Button>
      </SettingRow>
      {/* The App Store build updates through the App Store, and pointing at
          another channel is what guideline 2.4.5(vii) forbids. */}
      {!isSandboxed && <UpdatesRow />}
      <SettingRow icon={BugIcon} title={t("settings.bug-title")} subtitle={t("settings.bug-desc")}>
        <Button
          variant="secondary"
          size="small"
          icon={ExternalLinkIcon}
          onClick={() => shell.openExternal("https://github.com/zingolabs/zingo-pc/issues")}
        >
          {t("settings.github-issues")}
        </Button>
      </SettingRow>
    </>
  );
};

export default AboutTab;
