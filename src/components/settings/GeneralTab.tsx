import React, { useContext, useEffect, useState } from "react";
import {
  ArrowUpCircleIcon,
  CoinsIcon,
  CheckIcon,
  CopyIcon,
  FolderIcon,
  ImageIcon,
  LanguagesIcon,
  TrendingUpIcon,
} from "lucide-react";
import { ContextApp } from "../../context/ContextAppState";
import { SyncAllContext } from "../../syncAll";
import { useI18n } from "../../i18n/i18n";
import { ipcRenderer, isSandboxed } from "../../electronBridge";
import { FIAT_CODES } from "../../price/fiatCurrencies";
import Utils from "../../utils/utils";
import Button from "../ui/Button";
import { Badge } from "../ui/Badge";
import { Switch } from "../ui/Choice";
import { storeUpdated, useNewRelease } from "../../updates/newRelease";
import { useCopy } from "../common/useCopy";
import { runMenuAction } from "../sideBar/menuBridge";
import WallpaperPicker, { useWallpaperLabel } from "../common/WallpaperPicker";
import { useWallpaper } from "../../wallpaper/WallpaperProvider";
import { PrefRow, SectionHead, SettingRow } from "./parts";
import { CurrencyPicker, LANGUAGE_NAMES, LanguagePicker } from "./Pickers";
import styles from "./Settings.module.css";

/** The Mac App Store build keeps its wallets where the user chose; elsewhere there is nothing to choose. */
const WalletsFolderRow = () => {
  const { t } = useI18n();
  const { phase } = useContext(SyncAllContext);
  const [path, setPath] = useState<string>("");
  const { copied, copy } = useCopy(1500);

  useEffect(() => {
    ipcRenderer.invoke("wallet-dir:path").then((p: string) => setPath(p ?? ""));
  }, []);

  // A sync of every wallet is reading that folder.
  const running = phase === "running";
  return (
    <SettingRow
      icon={FolderIcon}
      title={
        <>
          <span>{t("settings.wallets-folder")}</span>
          <Badge tone="contact">Mac App Store</Badge>
        </>
      }
      subtitle={
        running ? t("settings.wait-sync-all") : <span className={styles.mono}>{path || t("settings.no-folder")}</span>
      }
    >
      {!!path && (
        <Button
          variant="quiet"
          size="small"
          icon={copied ? CheckIcon : CopyIcon}
          onClick={() => copy(path, t("txtcopied"))}
        >
          {t("settings.copy")}
        </Button>
      )}
      <Button
        variant="secondary"
        size="small"
        icon={FolderIcon}
        disabled={running}
        onClick={() => ipcRenderer.invoke("wallet-dir:change")}
      >
        {t("settings.change-folder")}
      </Button>
    </SettingRow>
  );
};

/** GitHub builds only: a store updates the others. */
const UpdatesRow = () => {
  const { t } = useI18n();
  const { loaded, notify, setNotify } = useNewRelease();
  return (
    <SettingRow icon={ArrowUpCircleIcon} title={t("updates.setting-title")} subtitle={t("updates.setting-desc")}>
      <Switch checked={notify} onChange={setNotify} label={t("updates.setting-title")} disabled={!loaded} />
    </SettingRow>
  );
};

const NYM_STATUS_KEYS = ["ready", "bootstrapping", "retrying", "unattached", "died", "off"];

const GeneralTab = () => {
  const { t, language } = useI18n();
  const { fiat, mixnetView } = useContext(ContextApp);
  const [picker, setPicker] = useState<"language" | "currency" | "wallpaper" | null>(null);
  const { isNew } = useWallpaper();
  const wallpaperLabel: string = useWallpaperLabel();

  const nymKey = mixnetView.statusKey.replace("mixnet.status.", "");
  const nymStatus = t(`settings.nym-status.${NYM_STATUS_KEYS.includes(nymKey) ? nymKey : "unknown"}`);

  return (
    <>
      <SectionHead title={t("settings.tabs.general")} subtitle={t("settings.general-sub")} />

      <div className={styles.groupTitle}>{t("settings.preferences")}</div>
      <div className={styles.prefCard}>
        <PrefRow
          icon={LanguagesIcon}
          title={t("settings.language-title")}
          subtitle={t("settings.language-desc")}
          value={LANGUAGE_NAMES[language].native}
          onClick={() => setPicker("language")}
        />
        <PrefRow
          icon={CoinsIcon}
          title={t("settings.currency-title")}
          subtitle={t("settings.currency-desc", { count: FIAT_CODES.length })}
          value={fiat.currency}
          onClick={() => setPicker("currency")}
        />
        <PrefRow
          icon={ImageIcon}
          title={t("settings.wallpaper-title")}
          badge={isNew && <Badge tone="accent">{t("settings.new")}</Badge>}
          subtitle={t("settings.wallpaper-desc")}
          value={wallpaperLabel}
          onClick={() => setPicker("wallpaper")}
        />
      </div>

      <SettingRow
        icon="nym"
        title={t("settings.nym-title")}
        subtitle={
          <>
            {t("settings.nym-current")} <span className={styles.strong}>{nymStatus}</span>.
          </>
        }
      >
        <Button variant="secondary" size="small" onClick={() => runMenuAction("mixnet-settings")}>
          {t("settings.manage-nym")}
        </Button>
      </SettingRow>

      {isSandboxed && <WalletsFolderRow />}

      {!storeUpdated() && <UpdatesRow />}

      <SettingRow
        icon={TrendingUpIcon}
        title={t("settings.rate-title")}
        subtitle={`1 ZEC = ${Utils.getZecToFiatString(fiat, 1)}`}
      />

      <LanguagePicker isOpen={picker === "language"} onClose={() => setPicker(null)} />
      <CurrencyPicker isOpen={picker === "currency"} onClose={() => setPicker(null)} />
      <WallpaperPicker isOpen={picker === "wallpaper"} onClose={() => setPicker(null)} />
    </>
  );
};

export default GeneralTab;
