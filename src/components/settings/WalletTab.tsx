import React, { useContext } from "react";
import { KeyRoundIcon, LayersIcon, RotateCwIcon, SlidersHorizontalIcon, Trash2Icon } from "lucide-react";
import { ContextApp } from "../../context/ContextAppState";
import { useI18n } from "../../i18n/i18n";
import Button from "../ui/Button";
import { runMenuAction } from "../sideBar/menuBridge";
import { SectionHead, SettingRow } from "./parts";

/** What acts on the open wallet, the same the application menu's Wallet menu opens. */
const WalletTab = () => {
  const { t } = useI18n();
  const { readOnly, currentWallet, info } = useContext(ContextApp);
  const migratable: boolean = info.orchardMigratable > 0 || info.migrationInProgress;

  return (
    <>
      <SectionHead
        title={t("settings.wallet-title")}
        subtitle={t("settings.wallet-sub", { name: currentWallet?.alias ?? "" })}
      />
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
          <Button variant="secondary" size="small" icon={KeyRoundIcon} onClick={() => runMenuAction("backupseed")}>
            {t("settings.backup-open")}
          </Button>
        </SettingRow>
      )}
      <SettingRow title={t("settings.wallet-settings-title")} subtitle={t("settings.wallet-settings-desc")}>
        <Button
          variant="secondary"
          size="small"
          icon={SlidersHorizontalIcon}
          onClick={() => runMenuAction("settingswallet")}
        >
          {t("settings.wallet-settings-open")}
        </Button>
      </SettingRow>
      <SettingRow title={t("settings.rescan-title")} subtitle={t("settings.rescan-desc")}>
        <Button variant="secondary" size="small" icon={RotateCwIcon} onClick={() => runMenuAction("rescan")}>
          {t("settings.rescan-open")}
        </Button>
      </SettingRow>
      {/* A viewing-key wallet cannot spend, so it cannot migrate; offered, like
          the Dashboard banner, only with legacy Orchard to move or a migration running. */}
      {!readOnly && migratable && (
        <SettingRow title={t("settings.migration-title")} subtitle={t("settings.migration-desc")}>
          <Button variant="secondary" size="small" icon={LayersIcon} onClick={() => runMenuAction("migration")}>
            {t("settings.migration-open")}
          </Button>
        </SettingRow>
      )}
      <SettingRow title={t("settings.delete-title")} subtitle={t("settings.delete-desc")}>
        <Button variant="danger" size="small" icon={Trash2Icon} onClick={() => runMenuAction("deletewallet")}>
          {t("settings.delete-open")}
        </Button>
      </SettingRow>
    </>
  );
};

export default WalletTab;
