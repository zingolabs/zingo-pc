import React, { useState } from "react";
import { useI18n } from "../../i18n/i18n";
import { Modal } from "../ui/Modal";
import Button from "../ui/Button";
import TextField from "../ui/TextField";
import styles from "./ContactModals.module.css";

type SaveContactProps = {
  /** The address being saved, shown so the user can see what they are naming. */
  address: string;
  /** The chain it belongs to, in words. */
  chainLabel: string;
  /** A name to propose, which the user can keep or change. */
  initialLabel?: string;
  modalIsOpen: boolean;
  closeModal: () => void;
  onSave: (label: string) => void;
};

/**
 * Asks for the name to file an address under, in place: leaving for the Address
 * Book would drop the swap form's local state just to name a contact.
 */
const SaveContact: React.FC<SaveContactProps> = ({
  address,
  chainLabel,
  initialLabel,
  modalIsOpen,
  closeModal,
  onSave,
}) => {
  const { t } = useI18n();
  const [label, setLabel] = useState<string>(initialLabel ?? "");
  const trimmed = label.trim();

  const save = () => {
    if (!trimmed) return;
    onSave(trimmed);
    closeModal();
  };

  return (
    <Modal
      isOpen={modalIsOpen}
      onClose={closeModal}
      title={t("contacts.save-title")}
      footer={
        <>
          <Button variant="quiet" onClick={closeModal}>
            {t("cancel")}
          </Button>
          <Button variant="primary" disabled={!trimmed} onClick={save}>
            {t("save")}
          </Button>
        </>
      }
    >
      <div className={styles.fields}>
        <TextField label={t("contacts.address", { chain: chainLabel })} value={address} readOnly mono />
        <TextField
          autoFocus
          label={t("contacts.name")}
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          // Enter saves, since the name is the only thing to fill in.
          onKeyDown={(e) => {
            if (e.key === "Enter") save();
          }}
          placeholder={t("contacts.name-placeholder")}
        />
      </div>
    </Modal>
  );
};

export default SaveContact;
