import React, { useCallback, useEffect, useMemo, useState } from "react";
import { ipcRenderer } from "../electronBridge";
import { I18nContext, Language, Translate, makeI18n, pickLanguage } from "./i18n";

export { LANGUAGES, pickLanguage, useI18n } from "./i18n";
export type { Language, Translate } from "./i18n";

/** The app's language: the saved choice, loaded and saved through the settings file. */
export const I18nProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const i18n = useMemo(makeI18n, []);
  const [language, setLanguageState] = useState<Language>(() => pickLanguage(undefined, navigator.languages ?? []));

  useEffect(() => {
    let alive = true;
    Promise.resolve()
      .then(() => ipcRenderer.invoke("loadSettings"))
      .then((settings: { language?: unknown } | undefined) => {
        if (alive) setLanguageState(pickLanguage(settings?.language, navigator.languages ?? []));
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);

  const setLanguage = useCallback(async (next: Language) => {
    setLanguageState(next);
    await ipcRenderer.invoke("saveSettings", { key: "language", value: next });
  }, []);

  /** A new `t` per language, so memoised children see the switch. */
  const t = useCallback<Translate>((key, options) => i18n.t(key, { ...options, locale: language }), [i18n, language]);

  const value = useMemo(() => ({ language, setLanguage, t }), [language, setLanguage, t]);
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
};
