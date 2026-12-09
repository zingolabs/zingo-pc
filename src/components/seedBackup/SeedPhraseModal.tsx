import React from "react";
import { CheckIcon } from "lucide-react";
import { useI18n } from "../../i18n/i18n";
import AlertBanner from "../ui/AlertBanner";
import Button from "../ui/Button";
import CopyInline from "../ui/CopyInline";
import { Modal } from "../ui/Modal";
import { IconTile, SeedWordGrid } from "./SeedParts";
import { seedWords, useReveal } from "./useReveal";
import styles from "./SeedBackup.module.css";

type SeedPhraseModalProps = {
  onClose: () => void;
  /** False for a view-only wallet: it has no seed, only the viewing key. */
  withSeed: boolean;
  birthday: number | undefined;
  /** The wallet passed the three-word check: it offers to check again. */
  backedUp: boolean;
  onVerifyAgain: () => void;
};

/**
 * The seed phrase, the viewing key and the birthday. Opens with nothing on
 * screen; mounted only while open, so closing it drops what was revealed.
 */
const SeedPhraseModal = ({ onClose, withSeed, birthday, backedUp, onVerifyAgain }: SeedPhraseModalProps) => {
  const { t } = useI18n();
  const { secrets, busy, error, osAuth, reveal } = useReveal(withSeed);
  const birthdayText: string = birthday ? birthday.toLocaleString() : "";

  return (
    <Modal
      isOpen
      onClose={onClose}
      size="large"
      title={withSeed ? t("seedphrase.title") : t("seedphrase.title-ufvk")}
      footer={
        secrets ? (
          <Button variant="primary" onClick={onClose}>
            {t("seedbackup.done")}
          </Button>
        ) : (
          <>
            <Button variant="quiet" onClick={onClose}>
              {t("cancel")}
            </Button>
            <Button variant="primary" busy={busy} onClick={reveal}>
              {busy
                ? osAuth
                  ? t("seedbackup.authenticating")
                  : t("seedbackup.confirming")
                : withSeed
                  ? t("seedphrase.show")
                  : t("seedphrase.show-ufvk")}
            </Button>
          </>
        )
      }
    >
      {withSeed && backedUp && (
        <div className={styles.backedUp}>
          <span className={styles.backedUpWho}>
            <IconTile icon={CheckIcon} accent />
            <span>
              <span className={styles.backedUpTitle}>{t("seedphrase.backed-up")}</span>
              <span className={styles.small}>{t("seedphrase.backed-up-sub")}</span>
            </span>
          </span>
          <Button variant="secondary" size="small" onClick={onVerifyAgain}>
            {t("seedphrase.verify-again")}
          </Button>
        </div>
      )}

      {!secrets ? (
        <>
          <p className={`${styles.text} ${styles.centered}`}>
            {withSeed ? t("seedphrase.warning") : t("seedphrase.warning-ufvk")}
          </p>
          {!!error && <p className={styles.error}>{error}</p>}
        </>
      ) : (
        <>
          {!!secrets.seed && (
            <>
              {/* Not copyable: any other program running as this user can read
                  the clipboard. */}
              <AlertBanner tone="danger" title={t("seedphrase.by-hand")}>
                {t("seedphrase.clipboard")}
              </AlertBanner>
              <SeedWordGrid words={seedWords(secrets.seed)} columns={3} />
            </>
          )}
          {!!secrets.ufvk && (
            <div className={styles.field}>
              <span className={styles.fieldLabel}>{t("seedphrase.ufvk")}</span>
              <CopyInline value={secrets.ufvk} label={t("seedphrase.copy-ufvk")} mono />
            </div>
          )}
          <div className={styles.field}>
            <span className={styles.fieldLabel}>{t("seedbackup.birthday")}</span>
            <CopyInline
              value={String(birthday ?? "")}
              display={birthdayText}
              label={t("seedphrase.copy-birthday")}
              mono
            />
          </div>
        </>
      )}
    </Modal>
  );
};

export default SeedPhraseModal;
