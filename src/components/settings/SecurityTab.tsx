import React, { useEffect, useState } from "react";
import { ipcRenderer } from "../../electronBridge";
import { useI18n } from "../../i18n/i18n";
import AlertBanner from "../ui/AlertBanner";
import InfoTip from "../ui/InfoTip";
import { Switch } from "../ui/Choice";
import { useDiscreet } from "../common/useDiscreet";
import { useNameProfiles } from "../../utils/useNameProfiles";
import { SectionHead, SettingRow } from "./parts";

type Availability = "checking" | "available" | "not_configured" | "not_installed_linux" | "not_supported";

/**
 * Whether opening the app and sending ask for the system's own authentication.
 * Saved on the switch; turning it off is confirmed by the main process, and
 * declined, nothing changes. Without system authentication the main process
 * still asks before sending, with its own dialog, so the switch stays usable.
 */
const SecurityTab = () => {
  const { t } = useI18n();
  const [requireAuth, setRequireAuth] = useState<boolean>(false);
  const [availability, setAvailability] = useState<Availability>("checking");
  const [saving, setSaving] = useState<boolean>(false);
  const { discreet, setDiscreet } = useDiscreet();
  const nameProfiles = useNameProfiles();

  useEffect(() => {
    let live = true;
    (async () => {
      const [allSettings, avail] = await Promise.all([
        ipcRenderer.invoke("loadSettings"),
        ipcRenderer.invoke("auth:check"),
      ]);
      if (!live) return;
      setRequireAuth(allSettings?.requireDeviceAuth ?? true);
      setAvailability(avail as Availability);
    })();
    return () => {
      live = false;
    };
  }, []);

  const change = async (value: boolean) => {
    setSaving(true);
    setRequireAuth(value);
    const result: { saved?: boolean } | undefined = await ipcRenderer.invoke("saveSettings", {
      key: "requireDeviceAuth",
      value,
    });
    if (result?.saved === false) setRequireAuth(!value);
    setSaving(false);
  };

  const available = availability === "available";
  const unavailable =
    availability === "not_configured"
      ? t("settings.auth-not-configured")
      : availability === "not_installed_linux"
        ? t("settings.auth-not-installed")
        : availability === "not_supported"
          ? t("settings.auth-not-supported")
          : null;

  return (
    <>
      <SectionHead title={t("settings.tabs.security")} subtitle={t("settings.security-sub")} />
      {unavailable && (
        <AlertBanner tone="warning" title={t("settings.auth-unavailable")}>
          {unavailable}
        </AlertBanner>
      )}
      <SettingRow
        title={
          <>
            <span>{t("settings.require-auth")}</span>
            <InfoTip label={t("settings.require-auth")}>{t("settings.require-auth-tip")}</InfoTip>
          </>
        }
        subtitle={
          availability === "checking"
            ? t("settings.auth-checking")
            : available
              ? t("settings.require-auth-desc")
              : t("settings.require-auth-desc-dialog")
        }
      >
        <Switch
          checked={requireAuth}
          onChange={change}
          label={t("settings.require-auth")}
          disabled={availability === "checking" || saving}
        />
      </SettingRow>
      <SettingRow title={t("settings.discreet")} subtitle={t("settings.discreet-desc")}>
        <Switch checked={discreet} onChange={setDiscreet} label={t("settings.discreet")} />
      </SettingRow>
      <SettingRow title={t("settings.name-profiles")} subtitle={t("settings.name-profiles-desc")}>
        <Switch checked={nameProfiles.enabled} onChange={nameProfiles.setEnabled} label={t("settings.name-profiles")} />
      </SettingRow>
    </>
  );
};

export default SecurityTab;
