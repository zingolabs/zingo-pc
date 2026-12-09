import React, { useContext } from "react";
import { BarChart3Icon, KeyRoundIcon, LayersIcon, LinkIcon, ShieldIcon } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { ContextApp } from "../../context/ContextAppState";
import routes from "../../constants/routes.json";
import { ironwoodReady } from "../../constants/ironwood";
import { useI18n } from "../../i18n/i18n";
import Button from "../ui/Button";
import InfoTip from "../ui/InfoTip";
import { runMenuAction } from "../sideBar/menuBridge";
import { SectionHead, SettingRow } from "./parts";

/** The wallet's utilities, the same the application menu opens. */
const ToolsTab = () => {
  const { t } = useI18n();
  const navigate = useNavigate();
  const { readOnly, info } = useContext(ContextApp);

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
      <SettingRow
        title={readOnly ? t("settings.ufvk-title") : t("settings.seed-title")}
        subtitle={readOnly ? t("settings.ufvk-desc") : t("settings.seed-desc")}
      >
        <Button variant="secondary" size="small" icon={KeyRoundIcon} onClick={() => runMenuAction("seed")}>
          {readOnly ? t("settings.ufvk-open") : t("settings.seed-open")}
        </Button>
      </SettingRow>
      {/* Writing the seed down and typing three of its words back. */}
      {!readOnly && (
        <SettingRow title={t("settings.backup-title")} subtitle={t("settings.backup-desc")}>
          <Button variant="secondary" size="small" icon={KeyRoundIcon} onClick={() => navigate(routes.SEEDBACKUP)}>
            {t("settings.backup-open")}
          </Button>
        </SettingRow>
      )}
      <SettingRow title={t("settings.insight-title")} subtitle={t("settings.insight-desc")}>
        <Button variant="secondary" size="small" icon={BarChart3Icon} onClick={() => runMenuAction("insight")}>
          {t("settings.insight-open")}
        </Button>
      </SettingRow>
      {/* A viewing-key wallet cannot spend, so it cannot migrate. Before NU6.3 the wizard only simulates. */}
      {!readOnly && (
        <SettingRow title={t("settings.migration-title")} subtitle={t("settings.migration-desc")}>
          <Button
            variant="secondary"
            size="small"
            icon={LayersIcon}
            onClick={() =>
              navigate(routes.MIGRATION, {
                state: ironwoodReady(info.nu63ActivationHeight, info.walletHeight) ? {} : { simulation: true },
              })
            }
          >
            {t("settings.migration-open")}
          </Button>
        </SettingRow>
      )}
      <SettingRow title={t("settings.doctor-title")} subtitle={t("settings.doctor-desc")}>
        <Button variant="secondary" size="small" icon={ShieldIcon} onClick={() => runMenuAction("mixnet-settings")}>
          {t("settings.doctor-open")}
        </Button>
      </SettingRow>
    </>
  );
};

export default ToolsTab;
