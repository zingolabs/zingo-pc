import React, { useContext, useEffect, useState } from "react";
import { ContextApp } from "../../../context/ContextAppState";
import { useI18n } from "../../../i18n/i18n";
import AlertBanner from "../../ui/AlertBanner";
import Button from "../../ui/Button";
import { Modal } from "../../ui/Modal";
import { TextArea } from "../../ui/TextField";
import styles from "./PayURIModal.module.css";

type PayURIModalProps = {
  isOpen: boolean;
  /** What the field starts with. */
  initialValue?: string;
  onClose: () => void;
  /** Loads the request into Send; answers with what is wrong with it, or "" when it went. */
  onSubmit: (uri: string) => Promise<string>;
};

/** Pay URI (Ctrl+Shift+P): a pasted zcash: request or address, loaded into Send for review. */
const PayURIModal = ({ isOpen, initialValue = "", onClose, onSubmit }: PayURIModalProps) => {
  const { t } = useI18n();
  const { readOnly, currentWallet } = useContext(ContextApp);
  const [value, setValue] = useState<string>(initialValue);
  const [error, setError] = useState<string>("");
  const [busy, setBusy] = useState<boolean>(false);

  useEffect(() => {
    if (isOpen) {
      setValue(initialValue);
      setError("");
    }
  }, [isOpen, initialValue]);

  if (readOnly) {
    return (
      <Modal
        isOpen={isOpen}
        onClose={onClose}
        title={t("payuri.title-short")}
        footer={
          <Button variant="primary" onClick={onClose}>
            {t("payuri.got-it")}
          </Button>
        }
      >
        <AlertBanner tone="danger">{t("payuri.view-only", { name: currentWallet?.alias ?? "" })}</AlertBanner>
      </Modal>
    );
  }

  const submit = async () => {
    const uri = value.trim();
    if (!uri) {
      setError(t("payuri.empty"));
      return;
    }
    setBusy(true);
    try {
      const problem = await onSubmit(uri);
      if (problem) setError(problem);
      else onClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={t("payuri.title")}
      footer={
        <>
          <Button variant="quiet" onClick={onClose}>
            {t("payuri.cancel")}
          </Button>
          <Button variant="primary" busy={busy} onClick={submit}>
            {t("payuri.open")}
          </Button>
        </>
      }
    >
      <p className={styles.text}>
        {t("payuri.text-before")} <code className={styles.code}>zcash:</code> {t("payuri.text-after")}
      </p>
      <TextArea
        label={t("payuri.label")}
        mono
        rows={3}
        autoFocus
        placeholder="zcash:u1…?amount=1.25&memo=…"
        value={value}
        tone={error ? "invalid" : "neutral"}
        onChange={(e) => {
          setValue(e.target.value);
          setError("");
        }}
      />
      {error && <AlertBanner tone="danger">{error}</AlertBanner>}
    </Modal>
  );
};

export default PayURIModal;
