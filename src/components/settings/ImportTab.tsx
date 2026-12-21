import React, { useContext, useEffect, useRef, useState } from "react";
import { ArrowRightLeftIcon, BookUserIcon, FolderIcon, FolderInputIcon, WalletIcon } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { SyncAllContext } from "../../syncAll";
import { ipcRenderer } from "../../electronBridge";
import { useI18n } from "../../i18n/i18n";
import Button from "../ui/Button";
import { Segmented } from "../ui/Segmented";
import AlertBanner from "../ui/AlertBanner";
import { SectionHead, SettingRow } from "./parts";
import styles from "./Settings.module.css";

export type ImportScanResult = {
  sourceDir: string;
  present: string[];
};

type FileChoice = "replace" | "merge" | "skip";
type FileKey = "wallets" | "addressBook" | "swaps";

/** What the scan reports for each file it found, in the order shown. */
const FILES: { key: FileKey; icon: LucideIcon; present: string; desc: string }[] = [
  { key: "wallets", icon: WalletIcon, present: "wallets.json", desc: "settings.import-wallets" },
  { key: "addressBook", icon: BookUserIcon, present: "AddressBook.json", desc: "settings.import-addressbook" },
  { key: "swaps", icon: ArrowRightLeftIcon, present: "swap-storage", desc: "settings.import-swaps" },
];

type ImportFlowProps = {
  /** Opened from the application menu: the folder picker comes up at once. */
  pickFolder: boolean;
  /** Cancel once a folder was read; without it the folder is let go. */
  onCancel?: () => void;
};

/**
 * Data from another installation of the app, on the sandboxed builds (Mac App
 * Store, Flatpak) that cannot read it in place. settings.json is never offered:
 * replacing it would clobber MAS-only fields (walletDirBookmark,
 * requireDeviceAuth), and the migrated currentwalletid would point at a wallet
 * this install does not have. It is migrated on first launch only.
 */
export const ImportFlow = ({ pickFolder, onCancel }: ImportFlowProps) => {
  const { t } = useI18n();
  const { phase } = useContext(SyncAllContext);
  const [scan, setScan] = useState<ImportScanResult | null>(null);
  const [choices, setChoices] = useState<Record<FileKey, FileChoice>>({
    wallets: "merge",
    addressBook: "merge",
    swaps: "merge",
  });
  const [applying, setApplying] = useState<boolean>(false);
  // A sync of every wallet is reading the wallets folder.
  const running = phase === "running";

  const chooseFolder = async () => {
    const result = await ipcRenderer.invoke("import:scan");
    // Cancelling, no data and the same folder are told by the main process's own dialogs.
    if (result?.ok) setScan(result as ImportScanResult);
  };

  const picked = useRef<boolean>(false);
  useEffect(() => {
    if (pickFolder && !running && !picked.current) {
      picked.current = true;
      chooseFolder();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pickFolder]);

  const found = FILES.filter((f) => scan?.present.includes(f.present));
  const nothingSelected = found.every((f) => choices[f.key] === "skip");

  const apply = async () => {
    if (!scan) return;
    setApplying(true);
    // The main process restarts the app on success: this call does not normally return.
    await ipcRenderer.invoke("import:apply", {
      sourceDir: scan.sourceDir,
      choices: {
        settings: "skip",
        wallets: found.some((f) => f.key === "wallets") ? choices.wallets : "skip",
        addressBook: found.some((f) => f.key === "addressBook") ? choices.addressBook : "skip",
        swaps: found.some((f) => f.key === "swaps") ? choices.swaps : "skip",
      },
    });
    setApplying(false);
  };

  const options = [
    { value: "replace" as const, label: t("settings.import-replace") },
    { value: "merge" as const, label: t("settings.import-merge") },
    { value: "skip" as const, label: t("settings.import-skip") },
  ];

  return (
    <>
      {running && <AlertBanner tone="info">{t("settings.wait-sync-all")}</AlertBanner>}
      <SettingRow
        icon={FolderInputIcon}
        title={t("settings.import-source")}
        subtitle={<span className={styles.mono}>{scan?.sourceDir ?? t("settings.no-folder")}</span>}
      >
        <Button
          variant="secondary"
          size="small"
          icon={FolderIcon}
          disabled={running || applying}
          onClick={chooseFolder}
        >
          {t("settings.choose-folder")}
        </Button>
      </SettingRow>

      {scan ? (
        <>
          {found.map((f) => (
            <SettingRow
              key={f.key}
              icon={f.icon}
              title={
                // Swaps are a folder, one encrypted file per wallet: named as what it
                // holds rather than as what it is called on disk.
                f.key === "swaps" ? t("settings.import-swaps-name") : <span className={styles.mono}>{f.present}</span>
              }
              subtitle={t(f.desc)}
            >
              <Segmented
                label={f.present}
                options={options}
                value={choices[f.key]}
                onChange={(v: FileChoice) => setChoices({ ...choices, [f.key]: v })}
              />
            </SettingRow>
          ))}
          {found.some((f) => f.key === "swaps") && (
            <div className={styles.rowSub}>{t("settings.import-swaps-note")}</div>
          )}
          <div className={styles.rowSub}>{t("settings.import-restart")}</div>
          <div className={styles.foot}>
            <Button variant="quiet" disabled={applying} onClick={onCancel ?? (() => setScan(null))}>
              {t("cancel")}
            </Button>
            <Button variant="primary" busy={applying} disabled={applying || running || nothingSelected} onClick={apply}>
              {applying ? t("settings.importing") : t("settings.apply-restart")}
            </Button>
          </div>
        </>
      ) : (
        <div className={styles.placeholder}>{t("settings.import-placeholder")}</div>
      )}
    </>
  );
};

const ImportTab = ({ pickFolder }: { pickFolder: boolean }) => {
  const { t } = useI18n();
  return (
    <>
      <SectionHead title={t("settings.tabs.import")} subtitle={t("settings.import-sub")} />
      <ImportFlow pickFolder={pickFolder} />
    </>
  );
};

export default ImportTab;
