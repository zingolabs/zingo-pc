import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { I18n, TranslateOptions } from "i18n-js";
import { ipcRenderer } from "../electronBridge";
import en from "./translations/en.json";
import es from "./translations/es.json";
import pt from "./translations/pt.json";
import ru from "./translations/ru.json";
import tr from "./translations/tr.json";

export const LANGUAGES = ["en", "es", "pt", "ru", "tr"] as const;
export type Language = (typeof LANGUAGES)[number];

const isLanguage = (value: unknown): value is Language => LANGUAGES.includes(value as Language);

/** The saved choice, else the first system language the app speaks, else English. */
export const pickLanguage = (saved: unknown, preferred: readonly string[]): Language => {
  if (isLanguage(saved)) return saved;
  const match = preferred.map((tag) => tag.toLowerCase().split("-")[0]).find(isLanguage);
  return match ?? "en";
};

export type Translate = (key: string, options?: TranslateOptions) => string;

type I18nContextValue = {
  language: Language;
  setLanguage: (language: Language) => Promise<void>;
  t: Translate;
};

const makeI18n = (): I18n => {
  const i18n = new I18n({ en, es, pt, ru, tr });
  /** A key missing in a language shows the English text, never `[missing … translation]`. */
  i18n.enableFallback = true;
  i18n.defaultLocale = "en";
  return i18n;
};

const I18nContext = createContext<I18nContextValue | null>(null);

export const I18nProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const i18n = useMemo(makeI18n, []);
  const [language, setLanguageState] = useState<Language>(() => pickLanguage(undefined, navigator.languages ?? []));

  useEffect(() => {
    let alive = true;
    ipcRenderer
      .invoke("loadSettings")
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

export const useI18n = (): I18nContextValue => {
  const value = useContext(I18nContext);
  if (!value) throw new Error("useI18n must be used inside I18nProvider");
  return value;
};
