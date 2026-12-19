import React from "react";
import { ChevronRightIcon } from "lucide-react";
import { AddressBookEntryClass } from "../../appstate";
import Utils from "../../../utils/utils";
import { useI18n } from "../../../i18n/i18n";
import { SwapDirectionEnum } from "../../../swap/enums/SwapDirectionEnum";
import { ChainBadge } from "../../common/ChainBadge";
import { chainDisplayName } from "../../swap/chainDisplayName";
import TokenLogo from "../../swap/TokenLogo";
import { ZEC_TOKEN_ENTRY } from "../../swap/swapAssets";
import Avatar from "../../ui/Avatar";
import Button from "../../ui/Button";
import Icon from "../../ui/Icon";
import { Modal } from "../../ui/Modal";
import { contactTone } from "../contactKind";
import styles from "../Addressbook.module.css";

type ContactSwapModalProps = {
  item: AddressBookEntryClass;
  swapChain: string;
  onChoose: (direction: SwapDirectionEnum) => void;
  onClose: () => void;
};

const BACK = 24;
const FRONT = 22;

/** Which way a swap with a contact goes, mobile's ContactSwapSheet: to the contact, or from it with ZEC coming home. */
const ContactSwapModal: React.FC<ContactSwapModalProps> = ({ item, swapChain, onChoose, onClose }) => {
  const { t } = useI18n();
  const chain: string = chainDisplayName(swapChain) || swapChain;
  const say = (key: string): string => t(key, { name: item.label, chain });
  const zec = (size: number) => <TokenLogo token={ZEC_TOKEN_ENTRY} size={size} surfaceColor="var(--bg-canvas)" />;
  const other = (size: number) => <ChainBadge chain={swapChain} size={size} />;

  const option = (direction: SwapDirectionEnum, back: React.ReactNode, front: React.ReactNode, key: string) => (
    <button type="button" className={styles.swapOption} onClick={() => onChoose(direction)}>
      <span className={styles.swapCoins} aria-hidden="true">
        <span className={styles.swapCoinBack}>{back}</span>
        <span className={styles.swapCoinFront}>{front}</span>
      </span>
      <span className={styles.swapOptionText}>
        <span className={styles.swapOptionTitle}>{say(key)}</span>
        <span className={styles.swapOptionLine}>{say(`${key}-line`)}</span>
      </span>
      <Icon icon={ChevronRightIcon} size="base" className={styles.swapOptionChevron} />
    </button>
  );

  return (
    <Modal
      isOpen
      onClose={onClose}
      title={
        <span className={styles.swapTitle}>
          <Avatar tone={contactTone(item.label)} name={item.label} size="small" />
          {say("addressbook.swap-title")}
        </span>
      }
      footer={
        <Button variant="quiet" onClick={onClose}>
          {t("cancel")}
        </Button>
      }
    >
      <div className={styles.swapAddress}>{`${chain} · ${Utils.trimToSmall(item.address, 10)}`}</div>
      <div className={styles.swapOptions}>
        {option(SwapDirectionEnum.Outbound, zec(BACK), other(FRONT), "addressbook.swap-to-contact")}
        {option(SwapDirectionEnum.Inbound, other(BACK), zec(FRONT), "addressbook.swap-from-contact")}
      </div>
    </Modal>
  );
};

export default ContactSwapModal;
