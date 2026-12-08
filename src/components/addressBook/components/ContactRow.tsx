import React, { useContext } from "react";
import { useNavigate } from "react-router-dom";
import {
  ArrowDownToLineIcon,
  ArrowRightLeftIcon,
  CopyIcon,
  PencilIcon,
  QrCodeIcon,
  SendIcon,
  Trash2Icon,
} from "lucide-react";
import styles from "../Addressbook.module.css";
import { AddressBookEntryClass, ServerChainNameEnum, ZEC_SWAP_CHAIN } from "../../appstate";
import { ZcashURITarget } from "../../../utils/uris";
import routes from "../../../constants/routes.json";
import Utils from "../../../utils/utils";
import { ContextApp } from "../../../context/ContextAppState";
import { useI18n } from "../../../i18n/i18n";
import { isZnsAlias } from "../../../utils/zns";
import { useCopy } from "../../common/useCopy";
import { chainDisplayName } from "../../swap/chainDisplayName";
import { SwapDirectionEnum } from "../../../swap/enums/SwapDirectionEnum";
import Avatar from "../../ui/Avatar";
import { Badge } from "../../ui/Badge";
import IconButton from "../../ui/IconButton";
import { contactTone, zcashAddressType } from "../contactKind";

type ContactRowProps = {
  item: AddressBookEntryClass;
  /** Every network is listed: a contact off the main one says which it is on. */
  showNetwork: boolean;
  onShowQr: () => void;
  onEdit: () => void;
  onDelete: () => void;
};

/** One contact: who, which chain, and what can be done with it. */
const ContactRow: React.FC<ContactRowProps> = ({ item, showNetwork, onShowQr, onEdit, onDelete }) => {
  const { t } = useI18n();
  const navigate = useNavigate();
  const { readOnly, setSendTo, setSwapTo, currentWallet, addressesUnified, addressesTransparent } =
    useContext(ContextApp);
  const { copied, copy } = useCopy(1500);

  // A contact written before the field existed is a Zcash one.
  const swapChain = item.swapChain ?? ZEC_SWAP_CHAIN;
  const isZec = swapChain === ZEC_SWAP_CHAIN;
  const type = isZec ? zcashAddressType(item.address) : undefined;
  const thisWallet = [...addressesUnified, ...addressesTransparent].some((a) => a.encoded_address === item.address);

  // Sending a mainnet address from a testnet wallet would fail, and this
  // wallet holds no other asset to send.
  const sendable = !readOnly && isZec && !!currentWallet && currentWallet.chain_name === item.chain;
  // ZEC is the near side of every swap, and swaps are mainnet-only.
  const swappable = !readOnly && !isZec && currentWallet?.chain_name === ServerChainNameEnum.mainChainName;

  return (
    <div className={styles.row}>
      <Avatar tone={contactTone(item.label)} name={item.label} />
      <div className={styles.main}>
        <div className={styles.nameRow}>
          <span className={styles.name}>{item.label}</span>
          <Badge tone={isZec ? (type === "transparent" ? "transparent" : "accent") : "contact"}>
            {isZec ? (type ? t(`addressbook.type-${type}`) : "Zcash") : chainDisplayName(swapChain) || swapChain}
          </Badge>
          {!!item.znsAlias && <Badge tone="zns">{t("addressbook.zns-tag", { alias: item.znsAlias })}</Badge>}
          {showNetwork && isZec && !!item.chain && item.chain !== ServerChainNameEnum.mainChainName && (
            <Badge tone="muted">{Utils.chainDisplayName(item.chain)}</Badge>
          )}
          {thisWallet && <Badge tone="muted">{t("addressbook.this-wallet")}</Badge>}
        </div>
        <div className={styles.address} title={item.address}>
          {copied
            ? t("sendscreen.copied")
            : isZnsAlias(item.address)
              ? item.address
              : Utils.trimToSmall(item.address, 10)}
        </div>
      </div>
      <div className={styles.actions}>
        {sendable && (
          <IconButton
            icon={SendIcon}
            label={t("addressbook.send-to", { name: item.label })}
            className={styles.accentAction}
            onClick={() => {
              setSendTo(new ZcashURITarget(item.address, undefined, undefined));
              navigate(routes.SEND);
            }}
          />
        )}
        {swappable && (
          <IconButton
            icon={ArrowRightLeftIcon}
            label={t("addressbook.swap-to", { name: item.label })}
            className={styles.accentAction}
            onClick={() => {
              setSwapTo({ address: item.address, swapChain, direction: SwapDirectionEnum.Outbound });
              navigate(routes.SWAP);
            }}
          />
        )}
        {/* The other way round: the contact's asset sold for ZEC, the contact
            being where a refund returns. */}
        {swappable && (
          <IconButton
            icon={ArrowDownToLineIcon}
            label={t("addressbook.swap-from", { name: item.label })}
            onClick={() => {
              setSwapTo({ address: item.address, swapChain, direction: SwapDirectionEnum.Inbound });
              navigate(routes.SWAP);
            }}
          />
        )}
        {/* A ZNS name is resolved by the app; a code holding it would scan as nothing a wallet can pay. */}
        {!isZnsAlias(item.address) && (
          <IconButton icon={QrCodeIcon} label={t("addressbook.show-qr")} onClick={onShowQr} />
        )}
        <IconButton icon={CopyIcon} label={t("addressbook.copy-address")} onClick={() => copy(item.address)} />
        <IconButton icon={PencilIcon} label={t("addressbook.edit")} onClick={onEdit} />
        <IconButton icon={Trash2Icon} label={t("addressbook.delete")} onClick={onDelete} />
      </div>
    </div>
  );
};

export default ContactRow;
