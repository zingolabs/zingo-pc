import React, { useState } from "react";
import { QRCodeCanvas } from "qrcode.react";
import { CheckIcon, CopyIcon, EyeIcon, EyeOffIcon, TriangleAlertIcon } from "lucide-react";
import { useI18n } from "../../i18n/i18n";
import Button from "../ui/Button";
import CopyInline from "../ui/CopyInline";
import InfoTip from "../ui/InfoTip";
import { Modal } from "../ui/Modal";
import { useCopy } from "../common/useCopy";
import Utils from "../../utils/utils";
import { IconTile, SeedWordGrid } from "./SeedParts";
import { seedWords, useReveal } from "./useReveal";
import styles from "./SeedBackup.module.css";

type SeedPhraseModalProps = {
  onClose: () => void;
  /** False for a view-only wallet: it has no seed, only the viewing key. */
  withSeed: boolean;
  birthday: number | undefined;
  /** The wallet passed the three-word check, or was restored from its seed. */
  backedUp: boolean;
  onVerifyAgain: () => void;
  onBackUp: () => void;
};

/**
 * The seed phrase, the viewing key and the birthday. Opens with nothing on
 * screen; mounted only while open, so closing it drops what was revealed.
 */
const SeedPhraseModal = ({ onClose, withSeed, birthday, backedUp, onVerifyAgain, onBackUp }: SeedPhraseModalProps) => {
  const { t } = useI18n();
  const { secrets, busy, error, osAuth, reveal } = useReveal(withSeed);
  const { copy } = useCopy();
  const [hidden, setHidden] = useState<boolean>(true);
  const birthdayText: string = birthday ? birthday.toLocaleString() : "";
  const ufvk: string = secrets?.ufvk ?? "";

  const status = withSeed && (
    <div className={`${styles.status} ${backedUp ? styles.statusOk : styles.statusWarn}`}>
      <span className={styles.backedUpWho}>
        <IconTile icon={backedUp ? CheckIcon : TriangleAlertIcon} accent={backedUp} warning={!backedUp} />
        <span>
          <span className={`${styles.backedUpTitle} ${backedUp ? "" : styles.statusWarnTitle}`}>
            {backedUp ? t("seedphrase.backed-up-title") : t("walletseed.no-title")}
          </span>
          <span className={styles.small}>{backedUp ? t("seedphrase.backed-up-sub") : t("walletseed.no-sub")}</span>
        </span>
      </span>
      {!backedUp && (
        <Button variant="primary" size="small" onClick={onBackUp}>
          {t("seednotice.button")}
        </Button>
      )}
    </div>
  );

  const showHideLabel = (words: boolean): string =>
    hidden
      ? t(words ? "seedbackup.show-words" : "seedbackup.show")
      : t(words ? "seedbackup.hide-words" : "seedbackup.hide");

  return (
    <Modal
      isOpen
      onClose={onClose}
      size="large"
      title={withSeed ? t("seedphrase.title") : t("seedphrase.title-ufvk")}
      footer={
        secrets ? (
          <>
            {withSeed && backedUp && (
              <Button variant="text" className={styles.footStart} onClick={onVerifyAgain}>
                {t("seedphrase.verify-again")}
              </Button>
            )}
            <Button variant="primary" onClick={onClose}>
              {t("seedbackup.done")}
            </Button>
          </>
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
      {status}

      {!secrets ? (
        <>
          <p className={`${styles.text} ${styles.centered}`}>
            {withSeed ? t("seedphrase.warning") : t("seedphrase.warning-ufvk")}
          </p>
          {!!error && <p className={styles.error}>{error}</p>}
        </>
      ) : (
        <>
          {withSeed ? (
            !!secrets.seed && <SeedWordGrid words={seedWords(secrets.seed)} columns={3} veiled={hidden} />
          ) : (
            <div className={styles.keyCard}>
              <div className={styles.keyQr}>
                <div className={hidden ? styles.keyQrVeiled : undefined} aria-hidden={hidden || undefined}>
                  <QRCodeCanvas value={ufvk} size={144} marginSize={2} aria-label={t("seedphrase.ufvk")} />
                </div>
                {hidden && <span className={styles.keyQrHidden}>{t("seedphrase.hidden")}</span>}
              </div>
              <span className={styles.fieldLabel}>{t("seedphrase.ufvk")}</span>
              <span className={styles.keyText}>{hidden ? "•".repeat(16) : Utils.trimToSmall(ufvk, 10)}</span>
            </div>
          )}

          <div className={styles.birthdayRow}>
            <span className={styles.birthdayLabel}>
              {t("seedbackup.birthday")}
              <InfoTip label={t("seedbackup.birthday")}>
                {t("seedbackup.birthday-tip-title")} {t("seedbackup.birthday-tip-body")}
              </InfoTip>
            </span>
            <CopyInline
              value={String(birthday ?? "")}
              display={birthdayText}
              label={t("seedphrase.copy-birthday")}
              note={t("seed.tapcopy-birthday-message")}
              mono
            />
          </div>

          {withSeed && !!ufvk && (
            <div className={styles.birthdayRow}>
              <span className={styles.birthdayLabel}>
                {t("walletseed.vk")}
                <InfoTip label={t("walletseed.vk")}>
                  {t("walletseed.vk-tip-title")} {t("walletseed.vk-tip-body")}
                </InfoTip>
              </span>
              <CopyInline
                value={ufvk}
                display={Utils.trimToSmall(ufvk, 10)}
                label={t("seedphrase.copy-ufvk")}
                note={t("walletseed.vk-copied")}
                mono
              />
            </div>
          )}

          {withSeed ? (
            <div className={styles.veilRow}>
              <Button
                variant="secondary"
                size="small"
                icon={hidden ? EyeIcon : EyeOffIcon}
                onClick={() => setHidden(!hidden)}
              >
                {showHideLabel(true)}
              </Button>
              {/* The words are not copyable: any other program running as this
                  user can read the clipboard. */}
              <span className={styles.small}>{t("seedphrase.by-hand-hint")}</span>
            </div>
          ) : (
            <div className={styles.keyActions}>
              <Button variant="secondary" icon={CopyIcon} onClick={() => copy(ufvk, t("walletseed.vk-copied"))}>
                {t("seedphrase.copy")}
              </Button>
              <Button variant="secondary" icon={hidden ? EyeIcon : EyeOffIcon} onClick={() => setHidden(!hidden)}>
                {showHideLabel(false)}
              </Button>
            </div>
          )}
        </>
      )}
    </Modal>
  );
};

export default SeedPhraseModal;
