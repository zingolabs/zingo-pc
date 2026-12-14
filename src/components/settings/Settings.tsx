import React, { useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import {
  BarChart3Icon,
  CircleHelpIcon,
  FolderIcon,
  GlobeIcon,
  LockIcon,
  RefreshCwIcon,
  SlidersHorizontalIcon,
  WalletIcon,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { isFlatpak, isSandboxed } from "../../electronBridge";
import { useI18n } from "../../i18n/i18n";
import Screen from "../ui/Screen";
import { Card } from "../ui/Card";
import Icon from "../ui/Icon";
import GeneralTab from "./GeneralTab";
import ExplorersTab from "./ExplorersTab";
import SecurityTab from "./SecurityTab";
import SyncTab from "./SyncTab";
import ImportTab from "./ImportTab";
import ToolsTab from "./ToolsTab";
import WalletTab from "./WalletTab";
import AboutTab from "./AboutTab";
import styles from "./Settings.module.css";

export type SettingsTab = "general" | "wallet" | "explorers" | "security" | "sync" | "import" | "tools" | "about";

/** What the application menu hands over when it opens a tab. */
type SettingsState = { tab?: SettingsTab; pickFolder?: boolean } | null;

const TABS: { id: SettingsTab; icon: LucideIcon }[] = [
  { id: "general", icon: SlidersHorizontalIcon },
  { id: "wallet", icon: WalletIcon },
  { id: "explorers", icon: GlobeIcon },
  { id: "security", icon: LockIcon },
  { id: "sync", icon: RefreshCwIcon },
  { id: "import", icon: FolderIcon },
  { id: "tools", icon: BarChart3Icon },
  { id: "about", icon: CircleHelpIcon },
];

const Settings = () => {
  const { t } = useI18n();
  const location = useLocation();
  // Import Data only where the sandbox keeps the old installation out of reach.
  const offersImport = isSandboxed || isFlatpak;
  const state = location.state as SettingsState;
  const wanted = (tab?: SettingsTab): SettingsTab => (tab && (tab !== "import" || offersImport) ? tab : "general");
  const [tab, setTab] = useState<SettingsTab>(() => wanted(state?.tab));

  // The menu can open another tab while the screen is already up.
  useEffect(() => {
    if (state?.tab) setTab(wanted(state.tab));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.key]);

  const tabs = TABS.filter((x) => x.id !== "import" || offersImport);

  return (
    <Screen title={t("settings.title")}>
      <div className={styles.layout}>
        <Card
          as="div"
          className={styles.nav}
          role="tablist"
          aria-orientation="vertical"
          aria-label={t("settings.title")}
        >
          {tabs.map((x) => (
            <button
              key={x.id}
              type="button"
              role="tab"
              id={`settings-tab-${x.id}`}
              aria-selected={tab === x.id}
              aria-controls="settings-panel"
              className={[styles.navButton, tab === x.id ? styles.navActive : ""].filter(Boolean).join(" ")}
              onClick={() => setTab(x.id)}
            >
              <Icon icon={x.icon} size="sm" />
              <span>{t(`settings.tabs.${x.id}`)}</span>
            </button>
          ))}
        </Card>
        <Card
          as="div"
          className={styles.body}
          role="tabpanel"
          id="settings-panel"
          aria-labelledby={`settings-tab-${tab}`}
        >
          {tab === "general" && <GeneralTab />}
          {tab === "wallet" && <WalletTab />}
          {tab === "explorers" && <ExplorersTab />}
          {tab === "security" && <SecurityTab />}
          {tab === "sync" && <SyncTab />}
          {tab === "import" && <ImportTab key={location.key} pickFolder={!!state?.pickFolder} />}
          {tab === "tools" && <ToolsTab />}
          {tab === "about" && <AboutTab />}
        </Card>
      </div>
    </Screen>
  );
};

export default Settings;
