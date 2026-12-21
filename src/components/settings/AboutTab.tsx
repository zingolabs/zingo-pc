import React from "react";
import { BugIcon, DownloadIcon, ExternalLinkIcon, ScaleIcon } from "lucide-react";
import { isSandboxed, shell } from "../../electronBridge";
import { useI18n } from "../../i18n/i18n";
import APP_VERSION from "../../version";
import Button from "../ui/Button";
import { Badge } from "../ui/Badge";
import { DetailList, DetailRow } from "../ui/DetailList";
import { runMenuAction } from "../sideBar/menuBridge";
import { SectionHead, SettingRow } from "./parts";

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
      {!isSandboxed && (
        <SettingRow icon={DownloadIcon} title={t("settings.updates-title")} subtitle={t("settings.updates-desc")}>
          <Button
            variant="secondary"
            size="small"
            icon={ExternalLinkIcon}
            onClick={() => shell.openExternal("https://github.com/zingolabs/zingo-pc/releases")}
          >
            {t("settings.open-github")}
          </Button>
        </SettingRow>
      )}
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
