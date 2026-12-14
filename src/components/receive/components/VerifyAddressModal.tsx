import React, { useState } from "react";
import { CircleCheckIcon, CircleXIcon } from "lucide-react";
import { native } from "../../../electronBridge";
import { useI18n } from "../../../i18n/i18n";
import Button from "../../ui/Button";
import Icon from "../../ui/Icon";
import { Modal } from "../../ui/Modal";
import TextField from "../../ui/TextField";
import styles from "../Receive.module.css";

type VerifyAddressModalProps = {
  onClose: () => void;
};

/** A pasted payment URI checks the address it pays. */
const addressOf = (input: string): string => {
  const trimmed: string = input.replace(/\s+/g, "");
  return trimmed.toLowerCase().startsWith("zcash:") ? trimmed.slice("zcash:".length).split("?")[0] : trimmed;
};

/** Asks zingolib whether an address was derived by the open wallet's keys. */
const VerifyAddressModal = ({ onClose }: VerifyAddressModalProps) => {
  const { t } = useI18n();
  const [input, setInput] = useState<string>("");
  const [mine, setMine] = useState<boolean | null>(null);
  const [error, setError] = useState<string>("");
  const [busy, setBusy] = useState<boolean>(false);
  const address: string = addressOf(input);

  const verify = async () => {
    setBusy(true);
    setError("");
    setMine(null);
    try {
      const answer: { is_wallet_address?: boolean } = JSON.parse(await native.check_my_address(address));
      setMine(answer.is_wallet_address === true);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      isOpen
      onClose={onClose}
      title={t("receive.verify-title")}
      footer={
        <>
          <Button variant="quiet" onClick={onClose}>
            {t("cancel")}
          </Button>
          <Button variant="primary" busy={busy} disabled={!address} onClick={verify}>
            {t("verify")}
          </Button>
        </>
      }
    >
      <p className={styles.verifySub}>{t("receive.verify-sub")}</p>
      <TextField
        mono
        aria-label={t("receive.address")}
        value={input}
        tone={error ? "invalid" : "neutral"}
        help={error || undefined}
        onChange={(e) => {
          setInput(e.target.value);
          setMine(null);
          setError("");
        }}
        onKeyDown={(e) => e.key === "Enter" && !!address && !busy && verify()}
      />
      {mine !== null && (
        <div className={`${styles.verifyResult} ${mine ? styles.verifyMine : styles.verifyNotMine}`} role="status">
          <Icon icon={mine ? CircleCheckIcon : CircleXIcon} size="sm" />
          <span>{mine ? t("receive.verification-success") : t("receive.verification-failure")}</span>
        </div>
      )}
    </Modal>
  );
};

export default VerifyAddressModal;
