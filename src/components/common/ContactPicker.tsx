import React, { useState } from "react";
import { AddressBookEntryClass } from "../appstate";
import { filterContacts } from "../../utils/contactSearch";
import { useI18n } from "../../i18n/i18n";
import Utils from "../../utils/utils";
import { Modal } from "../ui/Modal";
import Button from "../ui/Button";
import SearchField from "../ui/SearchField";
import ListRow from "../ui/ListRow";
import Avatar from "../ui/Avatar";
import { contactTone } from "../addressBook/contactKind";
import styles from "./ContactModals.module.css";

type ContactPickerProps = {
  /** Already filtered to the chain being asked for. */
  contacts: AddressBookEntryClass[];
  /** What to call that chain, in the title and the empty state. Resolved by the
   *  caller, which is what keeps this out of SwapKit's chain vocabulary. */
  chainLabel: string;
  modalIsOpen: boolean;
  closeModal: () => void;
  onSelect: (address: string) => void;
};

/**
 * Contacts for one chain, to fill an address field.
 *
 * The empty state says which chain came up empty: a full address book of Zcash
 * contacts opened for Bitcoin would otherwise read as a fault.
 */
const ContactPicker: React.FC<ContactPickerProps> = ({ contacts, chainLabel, modalIsOpen, closeModal, onSelect }) => {
  const { t } = useI18n();
  const [query, setQuery] = useState<string>("");
  const shown = filterContacts(contacts, query);
  return (
    <Modal
      isOpen={modalIsOpen}
      onClose={closeModal}
      title={t("contacts.picker-title", { chain: chainLabel })}
      footer={
        <Button variant="quiet" onClick={closeModal}>
          {t("cancel")}
        </Button>
      }
    >
      {contacts.length > 0 && (
        <SearchField
          autoFocus
          label={t("contacts.search")}
          placeholder={t("contacts.search-placeholder")}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      )}
      {contacts.length === 0 ? (
        <div className={styles.empty}>{t("contacts.picker-empty", { chain: chainLabel })}</div>
      ) : shown.length === 0 ? (
        <div className={styles.empty}>{t("contacts.no-match")}</div>
      ) : (
        <div className={styles.list}>
          {shown.map((contact) => (
            <ListRow
              key={`${contact.label}-${contact.address}`}
              leading={<Avatar tone={contactTone(contact.label)} name={contact.label} />}
              title={contact.label}
              subtitle={<span className={styles.address}>{Utils.trimToSmall(contact.address, 10)}</span>}
              onClick={() => {
                onSelect(contact.address);
                closeModal();
              }}
            />
          ))}
        </div>
      )}
    </Modal>
  );
};

export default ContactPicker;
