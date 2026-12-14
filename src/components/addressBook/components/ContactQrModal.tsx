import React from "react";
import { QRCodeCanvas } from "qrcode.react";
import { CheckIcon, CopyIcon } from "lucide-react";
import styles from "../Addressbook.module.css";
import { useI18n } from "../../../i18n/i18n";
import { useCopy } from "../../common/useCopy";
import { Modal } from "../../ui/Modal";
import Avatar from "../../ui/Avatar";
import { Badge } from "../../ui/Badge";
import Button from "../../ui/Button";
import CopyInline from "../../ui/CopyInline";
import { contactTone } from "../contactKind";

type ContactQrModalProps = {
  label: string;
  /** The address the code carries, as saved: what another device scans. */
  address: string;
  /** The chain in words, and the kind of address where there is one. */
  chainLabel: string;
  modalIsOpen: boolean;
  closeModal: () => void;
};

/**
 * A contact's address as a QR code, so another device (a phone) can scan it.
 * The address is written out under the code, to be checked by eye against
 * what the other device reads.
 */
const ContactQrModal: React.FC<ContactQrModalProps> = ({ label, address, chainLabel, modalIsOpen, closeModal }) => {
  const { t } = useI18n();
  const { copied, copy } = useCopy(1500);
  return (
    <Modal
      isOpen={modalIsOpen}
      onClose={closeModal}
      title={
        <span className={styles.qrTitle}>
          <Avatar tone={contactTone(label)} name={label} />
          {label}
        </span>
      }
      footer={
        <>
          <Button variant="quiet" onClick={closeModal}>
            {t("close")}
          </Button>
          <Button
            variant="primary"
            icon={copied ? CheckIcon : CopyIcon}
            onClick={() => copy(address, t("history.addresscopied"))}
          >
            {t("addressbook.copy-address")}
          </Button>
        </>
      }
    >
      <div className={styles.qrBody}>
        <div className={styles.qrFrame}>
          <QRCodeCanvas
            value={address}
            size={176}
            marginSize={2}
            aria-label={t("addressbook.qr-of", { name: label })}
          />
        </div>
        <Badge tone="accent">{chainLabel}</Badge>
        <div className={styles.qrAddress}>
          <CopyInline value={address} label={t("addressbook.copy-address")} mono />
        </div>
      </div>
    </Modal>
  );
};

export default ContactQrModal;
