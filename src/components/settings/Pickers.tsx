import React, { useContext, useEffect, useState } from "react";
import { ContextApp } from "../../context/ContextAppState";
import { useI18n, LANGUAGES, Language } from "../../i18n/i18n";
import { FIAT_NAMES, FiatCode, fiatsFor, regionFiats } from "../../price/fiatCurrencies";
import { Badge } from "../ui/Badge";
import { Modal } from "../ui/Modal";
import SearchField from "../ui/SearchField";
import { PickerRow } from "./parts";
import styles from "./Settings.module.css";

/** Each language by its own name, and in English under it. */
export const LANGUAGE_NAMES: Record<Language, { native: string; english: string }> = {
  en: { native: "English", english: "English" },
  es: { native: "Español", english: "Spanish" },
  pt: { native: "Português", english: "Portuguese" },
  ru: { native: "Русский", english: "Russian" },
  tr: { native: "Türkçe", english: "Turkish" },
};

const fiatLabel = (code: FiatCode) => `${code} — ${FIAT_NAMES[code]}`;

export const LanguagePicker = ({ isOpen, onClose }: { isOpen: boolean; onClose: () => void }) => {
  const { t, language, setLanguage } = useI18n();
  return (
    <Modal isOpen={isOpen} onClose={onClose} title={t("settings.select-language")}>
      <div className={styles.pickerList}>
        {LANGUAGES.map((code) => (
          <PickerRow
            key={code}
            selected={code === language}
            onClick={() => {
              setLanguage(code);
              onClose();
            }}
          >
            <span>{LANGUAGE_NAMES[code].native}</span>
            {LANGUAGE_NAMES[code].native !== LANGUAGE_NAMES[code].english && (
              <span className={styles.pickerSub}>{LANGUAGE_NAMES[code].english}</span>
            )}
          </PickerRow>
        ))}
      </div>
    </Modal>
  );
};

/** The currencies of the system's regions first, tagged, then the rest. */
export const CurrencyPicker = ({ isOpen, onClose }: { isOpen: boolean; onClose: () => void }) => {
  const { t } = useI18n();
  const { fiat, setFiatCurrency } = useContext(ContextApp);
  const [query, setQuery] = useState<string>("");
  const { recommended, rest } = fiatsFor(regionFiats(navigator.languages));

  useEffect(() => {
    if (isOpen) setQuery("");
  }, [isOpen]);

  const q = query.trim().toLowerCase();
  const shown = [...recommended, ...rest].filter(
    (code) => !q || code.toLowerCase().includes(q) || FIAT_NAMES[code].toLowerCase().includes(q),
  );

  return (
    <Modal isOpen={isOpen} onClose={onClose} title={t("settings.select-currency")}>
      <SearchField label={t("settings.search-currency")} value={query} onChange={(e) => setQuery(e.target.value)} />
      <div className={styles.pickerList}>
        {shown.map((code) => (
          <PickerRow
            key={code}
            selected={code === fiat.currency}
            onClick={() => {
              setFiatCurrency(code);
              onClose();
            }}
          >
            <span>{fiatLabel(code)}</span>
            {recommended.includes(code) && <Badge tone="accent">{t("settings.recommended")}</Badge>}
          </PickerRow>
        ))}
        {shown.length === 0 && <div className={styles.pickerEmpty}>{t("settings.no-currency")}</div>}
      </div>
    </Modal>
  );
};
