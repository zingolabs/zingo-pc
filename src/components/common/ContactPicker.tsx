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
import { WalletIcon } from "lucide-react";
import { contactTone } from "../addressBook/contactKind";
import Segmented from "../ui/Segmented";
import { Badge } from "../ui/Badge";
import { mineEntries } from "./mineEntries";
import { useDiscreet } from "./useDiscreet";
import styles from "./ContactModals.module.css";

type ContactPickerProps = {
  /** Already filtered to the chain being asked for. */
  contacts: AddressBookEntryClass[];
  /** What to call that chain, in the title and the empty state. Resolved by the
   *  caller, which is what keeps this out of SwapKit's chain vocabulary. */
  chainLabel: string;
  modalIsOpen: boolean;
  closeModal: () => void;
  /** The address picked, with the contact it was picked from when it was one. */
  onSelect: (address: string, contact?: AddressBookEntryClass) => void;
  /** The wallet's own addresses, for a Zcash send: offered under My wallet. */
  own?: { unified: string[]; transparent: string[]; nameOf: (address: string) => string };
  /** The user's other wallets of this network, each by its saved address: offered under Other wallets. */
  otherWallets?: OtherWallet[];
};

export type OtherWallet = { id: number; name: string; address: string; viewOnly: boolean };

type Tab = "contacts" | "wallet" | "others";

/**
 * Contacts for one chain, to fill an address field.
 *
 * The empty state says which chain came up empty: a full address book of Zcash
 * contacts opened for Bitcoin would otherwise read as a fault.
 */
const ContactPicker: React.FC<ContactPickerProps> = ({
  contacts,
  chainLabel,
  modalIsOpen,
  closeModal,
  onSelect,
  own,
  otherWallets = [],
}) => {
  const { t } = useI18n();
  const { hideAddress, hideName } = useDiscreet();
  const [query, setQuery] = useState<string>("");
  const [tab, setTab] = useState<Tab>("contacts");
  const shown = filterContacts(contacts, query);
  const mine =
    own && tab === "wallet"
      ? mineEntries(
          own.unified,
          own.transparent,
          own.nameOf,
          { unified: t("addressbook.mine-unified"), transparent: t("addressbook.mine-transparent") },
          query,
        )
      : [];
  const q = query.trim().toLowerCase();
  const others =
    own && tab === "others"
      ? otherWallets.filter(
          (w) => q.length === 0 || w.name.toLowerCase().includes(q) || w.address.toLowerCase().includes(q),
        )
      : [];
  const choose = (address: string, contact?: AddressBookEntryClass) => {
    if (contact) onSelect(address, contact);
    else onSelect(address);
    closeModal();
  };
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
      {(contacts.length > 0 || !!own) && (
        <SearchField
          autoFocus
          label={t("contacts.search")}
          placeholder={tab !== "contacts" ? t("addressbook.search-mine") : t("contacts.search-placeholder")}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      )}
      {!!own && (
        <div className={styles.tabs}>
          <Segmented
            fill
            label={t("contacts.picker-title", { chain: chainLabel })}
            options={[
              { value: "contacts", label: t("addressbook.tab-contacts") },
              { value: "wallet", label: t("addressbook.tab-wallet") },
              { value: "others", label: t("addressbook.other-wallets") },
            ]}
            value={tab}
            onChange={setTab}
          />
        </div>
      )}
      {tab === "others" ? (
        otherWallets.length === 0 ? (
          <div className={styles.empty}>{t("addressbook.no-other-wallets")}</div>
        ) : others.length === 0 ? (
          <div className={styles.empty}>{t("contacts.no-match")}</div>
        ) : (
          <>
            <div className={styles.list}>
              {others.map((w) => (
                <ListRow
                  key={w.id}
                  leading={<Avatar tone={contactTone(w.name)} name={hideName(w.name)} />}
                  title={
                    <span className={styles.mineTitle}>
                      <span>{hideName(w.name)}</span>
                      {w.viewOnly && <Badge tone="muted">{t("wallets.view-only")}</Badge>}
                    </span>
                  }
                  subtitle={
                    <span className={styles.address}>{hideAddress(w.address, Utils.trimToSmall(w.address, 10))}</span>
                  }
                  onClick={() => choose(w.address)}
                />
              ))}
            </div>
            <div className={styles.note}>{t("addressbook.others-note")}</div>
          </>
        )
      ) : tab === "wallet" ? (
        mine.length === 0 ? (
          <div className={styles.empty}>{t("contacts.no-match")}</div>
        ) : (
          <>
            <div className={styles.list}>
              {mine.map((m) => (
                <ListRow
                  key={m.address}
                  leading={<Avatar tone={2} icon={WalletIcon} />}
                  title={
                    <span className={styles.mineTitle}>
                      <span>{m.name}</span>
                      {m.transparent ? (
                        <Badge tone="transparent">{t("addressbook.public")}</Badge>
                      ) : (
                        m.current && <Badge tone="accent">{t("addressbook.in-use")}</Badge>
                      )}
                    </span>
                  }
                  subtitle={<span className={styles.address}>{Utils.trimToSmall(m.address, 10)}</span>}
                  onClick={() => choose(m.address)}
                />
              ))}
            </div>
            <div className={styles.note}>{t("addressbook.mine-note")}</div>
          </>
        )
      ) : contacts.length === 0 ? (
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
              onClick={() => choose(contact.address, contact)}
            />
          ))}
        </div>
      )}
    </Modal>
  );
};

export default ContactPicker;
