import React, { useContext } from "react";
import { BarChart3Icon, LinkIcon, ShieldIcon } from "lucide-react";
import { ContextApp } from "../../context/ContextAppState";
import { useI18n } from "../../i18n/i18n";
import Button from "../ui/Button";
import InfoTip from "../ui/InfoTip";
import { runMenuAction } from "../sideBar/menuBridge";
import { SectionHead, SettingRow } from "./parts";

/** The utilities that are not about one wallet, the same the application menu opens. */
const ToolsTab = () => {
  const { t } = useI18n();
  const { readOnly } = useContext(ContextApp);

  return (
    <>
      <SectionHead title={t("settings.tools-title")} subtitle={t("settings.tools-sub")} />
      {/* A viewing-key wallet cannot pay. */}
      {!readOnly && (
        <SettingRow
          title={
            <>
              <span>{t("settings.payuri-title")}</span>
              <InfoTip label={t("settings.payuri-title")}>{t("settings.payuri-tip")}</InfoTip>
            </>
          }
          subtitle={t("settings.payuri-desc")}
        >
          <Button variant="secondary" size="small" icon={LinkIcon} onClick={() => runMenuAction("payuri")}>
            {t("settings.payuri-open")}
          </Button>
        </SettingRow>
      )}
      <SettingRow title={t("settings.insight-title")} subtitle={t("settings.insight-desc")}>
        <Button variant="secondary" size="small" icon={BarChart3Icon} onClick={() => runMenuAction("insight")}>
          {t("settings.insight-open")}
        </Button>
      </SettingRow>
      <SettingRow title={t("settings.doctor-title")} subtitle={t("settings.doctor-desc")}>
        <Button variant="secondary" size="small" icon={ShieldIcon} onClick={() => runMenuAction("mixnet-settings")}>
          {t("settings.doctor-open")}
        </Button>
      </SettingRow>
    </>
  );
};

export default ToolsTab;
