import React, { useContext, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  ArrowDownToLineIcon,
  ArrowRightLeftIcon,
  CopyIcon,
  EllipsisIcon,
  PencilIcon,
  QrCodeIcon,
  SendIcon,
  Trash2Icon,
} from "lucide-react";
import styles from "../Addressbook.module.css";
import { AddressBookEntryClass, ServerChainNameEnum, ZEC_SWAP_CHAIN } from "../../appstate";
import { ZcashURITarget } from "../../../utils/uris";
import routes from "../../../constants/routes.json";
import Utils, { type AddressDisplayKind, displayKindOf, isPublicKind } from "../../../utils/utils";
import { ContextApp } from "../../../context/ContextAppState";
import { useI18n } from "../../../i18n/i18n";
import { isZnsAlias } from "../../../utils/zns";
import { useCopy } from "../../common/useCopy";
import { chainDisplayName } from "../../swap/chainDisplayName";
import { SwapDirectionEnum } from "../../../swap/enums/SwapDirectionEnum";
import Avatar from "../../ui/Avatar";
import { Badge } from "../../ui/Badge";
import Button from "../../ui/Button";
import Icon from "../../ui/Icon";
import IconButton from "../../ui/IconButton";
import InfoTip from "../../ui/InfoTip";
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
  const { readOnly, setSendTo, setSwapTo, currentWallet } = useContext(ContextApp);
  const { copy } = useCopy(1500);
  const [menuOpen, setMenuOpen] = useState<boolean>(false);
  const menuRef = useRef<HTMLDivElement>(null);

  // A click anywhere else, or Escape, closes the menu.
  useEffect(() => {
    if (!menuOpen) return;
    const onPointer = (e: MouseEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) setMenuOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenuOpen(false);
    };
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [menuOpen]);

  /** Runs a menu entry and closes the menu. */
  const pick = (action: () => void) => () => {
    setMenuOpen(false);
    action();
  };

  // A contact written before the field existed is a Zcash one.
  const swapChain = item.swapChain ?? ZEC_SWAP_CHAIN;
  const isZec = swapChain === ZEC_SWAP_CHAIN;
  const type = isZec ? zcashAddressType(item.address) : undefined;
  const [info, setInfo] = useState<Awaited<ReturnType<typeof Utils.getAddressInfo>>>();
  useEffect(() => {
    if (type !== "unified") return;
    let live = true;
    Utils.getAddressInfo(item.address, item.chain ?? currentWallet?.chain_name ?? "").then(
      (found) => live && setInfo(found),
    );
    return () => {
      live = false;
    };
  }, [type, item.address, item.chain, currentWallet?.chain_name]);
  const receivers: string[] | undefined = info?.receivers;
  const legacy: boolean =
    type === "sapling" || (type === "unified" && receivers?.length === 1 && receivers[0] === "sapling");
  const kind: AddressDisplayKind | undefined = type === "unified" && info ? displayKindOf(info) : type;

  // Sending a mainnet address from a testnet wallet would fail, and this
  // wallet holds no other asset to send.
  const sendable = !readOnly && isZec && !!currentWallet && currentWallet.chain_name === item.chain;
  // ZEC is the near side of every swap, and swaps are mainnet-only.
  const swappable = !readOnly && !isZec && currentWallet?.chain_name === ServerChainNameEnum.mainChainName;

  return (
    <div
      className={styles.row}
      onContextMenu={(e) => {
        e.preventDefault();
        setMenuOpen(true);
      }}
    >
      <Avatar tone={contactTone(item.label)} name={item.label} />
      <div className={styles.main}>
        <div className={styles.nameRow}>
          <span className={`${styles.name} ${legacy ? styles.disabled : ""}`}>{item.label}</span>
          <Badge tone={isZec ? (isPublicKind(kind) ? "transparent" : "accent") : "contact"}>
            {isZec ? (kind ? t(`addressbook.type-${kind}`) : "Zcash") : chainDisplayName(swapChain) || swapChain}
          </Badge>
          {legacy && <Badge tone="warning">{t("receive.legacy")}</Badge>}
          {legacy && <InfoTip label={t("addressbook.legacy-info-label")}>{t("addressbook.legacy-info")}</InfoTip>}
          {!!item.znsAlias && <Badge tone="zns">{t("addressbook.zns-tag", { alias: item.znsAlias })}</Badge>}
          {showNetwork && isZec && !!item.chain && item.chain !== ServerChainNameEnum.mainChainName && (
            <Badge tone="muted">{Utils.chainDisplayName(item.chain)}</Badge>
          )}
        </div>
        <div className={`${styles.address} ${legacy ? styles.disabled : ""}`} title={item.address}>
          {isZnsAlias(item.address) ? item.address : Utils.trimToSmall(item.address, 10)}
        </div>
      </div>
      <div className={styles.actions}>
        {sendable && !legacy && (
          <Button
            variant="secondary"
            size="small"
            icon={SendIcon}
            aria-label={t("addressbook.send-to", { name: item.label })}
            onClick={() => {
              setSendTo(new ZcashURITarget(item.address, undefined, undefined));
              navigate(routes.SEND);
            }}
          >
            {t("send.title")}
          </Button>
        )}
        {swappable && (
          <Button
            variant="secondary"
            size="small"
            icon={ArrowRightLeftIcon}
            aria-label={t("addressbook.swap-to", { name: item.label })}
            onClick={() => {
              setSwapTo({ address: item.address, swapChain, direction: SwapDirectionEnum.Outbound });
              navigate(routes.SWAP);
            }}
          >
            {t("swap.title")}
          </Button>
        )}
        <div ref={menuRef} className={styles.more}>
          <IconButton
            icon={EllipsisIcon}
            label={t("addressbook.more-actions", { name: item.label })}
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen((open) => !open)}
          />
          {menuOpen && (
            <div className={styles.menu} role="menu" aria-label={t("addressbook.more-actions", { name: item.label })}>
              {/* The other way round: the contact's asset sold for ZEC, the
                  contact being where a refund returns. */}
              {swappable && (
                <button
                  type="button"
                  role="menuitem"
                  className={styles.menuItem}
                  onClick={pick(() => {
                    setSwapTo({ address: item.address, swapChain, direction: SwapDirectionEnum.Inbound });
                    navigate(routes.SWAP);
                  })}
                >
                  <Icon icon={ArrowDownToLineIcon} size="sm" />
                  {t("addressbook.swap-from", { name: item.label })}
                </button>
              )}
              <button
                type="button"
                role="menuitem"
                className={styles.menuItem}
                onClick={pick(() => copy(item.address, t("history.addresscopied")))}
              >
                <Icon icon={CopyIcon} size="sm" />
                {t("addressbook.copy-address")}
              </button>
              {/* A ZNS name is resolved by the app; a code holding it would scan as nothing a wallet can pay. */}
              {!isZnsAlias(item.address) && !legacy && (
                <button type="button" role="menuitem" className={styles.menuItem} onClick={pick(onShowQr)}>
                  <Icon icon={QrCodeIcon} size="sm" />
                  {t("addressbook.show-qr")}
                </button>
              )}
              {!legacy && (
                <button type="button" role="menuitem" className={styles.menuItem} onClick={pick(onEdit)}>
                  <Icon icon={PencilIcon} size="sm" />
                  {t("addressbook.edit")}
                </button>
              )}
              <div className={styles.menuRule} role="separator" />
              <button
                type="button"
                role="menuitem"
                className={`${styles.menuItem} ${styles.menuDanger}`}
                onClick={pick(onDelete)}
              >
                <Icon icon={Trash2Icon} size="sm" />
                {t("addressbook.delete")}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default ContactRow;
