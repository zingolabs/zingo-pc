import React, { useContext, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  ArrowDownIcon,
  ArrowUpIcon,
  ChevronRightIcon,
  SendIcon,
  Trash2Icon,
  UserPlusIcon,
  WalletIcon,
} from "lucide-react";
import { ContextApp } from "../../../context/ContextAppState";
import { ServerChainNameEnum, ValueTransferKindEnum, ValueTransferStatusEnum, ZEC_SWAP_CHAIN } from "../../appstate";
import { native, shell } from "../../../electronBridge";
import routes from "../../../constants/routes.json";
import { useI18n } from "../../../i18n/i18n";
import Utils from "../../../utils/utils";
import { ZcashURITarget } from "../../../utils/uris";
import { userFacingError } from "../../../utils/userFacingError";
import { formatDateTime } from "../../../utils/dates";
import SaveContact from "../../common/SaveContact";
import { Drawer } from "../../ui/Modal";
import { DetailList, DetailRow } from "../../ui/DetailList";
import { Badge, StatusPill } from "../../ui/Badge";
import { StepIndicator, type StepState } from "../../ui/Progress";
import AlertBanner from "../../ui/AlertBanner";
import Button from "../../ui/Button";
import Icon from "../../ui/Icon";
import IconButton from "../../ui/IconButton";
import Avatar from "../../ui/Avatar";
import CopyInline from "../../ui/CopyInline";
import TokenLogo from "../../swap/TokenLogo";
import { ZEC_TOKEN_ENTRY } from "../../swap/swapAssets";
import { useAddressKind } from "../../common/useAddressKind";
import { contactTone } from "../../addressBook/contactKind";
import { splitReplyTo, transferState, transferStateKey, transferTitleKey } from "../transferText";
import { amountSign, itemAmount, KIND_ICON, POOL_FG, POOL_KEY, shorten, type TransferItem } from "./TransferRow";
import styles from "../History.module.css";
import { maskAddress, useDiscreet } from "../../common/useDiscreet";
import { walletNameOf } from "../../common/otherWallets";

/** Confirmations before zingolib spends what a transfer brought in. */
const MIN_CONFIRMATIONS = 3;

type TransferDrawerProps = {
  item: TransferItem;
  /** Where the row sits in the list on screen, and how long that list is. */
  index: number;
  length: number;
  /** Steps to the neighbouring row; History picks the view it needs. */
  move: (delta: number) => void;
  onClose: () => void;
  /** Addresses saved as contacts, by address. */
  contactOf: ReadonlyMap<string, string>;
  /** One recipient of a send to several, opened from its list: its place in it, from 1. */
  recipientNumber?: number;
};

/** A transfer's detail, beside the list it was opened from. */
const TransferDrawer: React.FC<TransferDrawerProps> = ({
  item,
  index,
  length,
  move,
  onClose,
  contactOf,
  recipientNumber,
}) => {
  const { t, language } = useI18n();
  const { discreet, hide, hideAddress } = useDiscreet();
  const navigate = useNavigate();
  const {
    info,
    fiat,
    readOnly,
    setSendTo,
    addAddressBookEntry,
    addressesUnified,
    addressesTransparent,
    currentWallet,
    wallets,
    blockExplorerMainnetTransaction,
    blockExplorerTestnetTransaction,
    blockExplorerMainnetTransactionCustom,
    blockExplorerTestnetTransactionCustom,
  } = useContext(ContextApp);
  const { vt, recipients } = item;
  const [saveContactOpen, setSaveContactOpen] = useState<boolean>(false);
  const [removeArmed, setRemoveArmed] = useState<boolean>(false);
  const [removing, setRemoving] = useState<boolean>(false);
  const [removeError, setRemoveError] = useState<string>("");
  const [recipientIndex, setRecipientIndex] = useState<number | null>(null);

  // The arrow keys step the list while a detail is open, as the buttons do.
  useEffect(() => {
    if (recipientIndex !== null) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "ArrowUp") move(-1);
      else if (event.key === "ArrowDown") move(1);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [move, recipientIndex]);

  const state = transferState(vt);
  const pending: boolean = state === "pending" || (state === "confirmed" && vt.confirmations < MIN_CONFIRMATIONS);
  const amount: number = itemAmount(item);
  const fee: number = Math.max(0, ...(recipients ?? [vt]).map((r) => r.fee ?? 0));
  const price: number = vt.zec_price || 0;
  // The value at the time of the transfer, which is in USD; an old one has no price kept.
  const pastFiat: boolean = info.currencyName === "ZEC" && fiat.currency === "USD" && price > 0;
  const contact: string | undefined = vt.address ? contactOf.get(vt.address) : undefined;
  /** Another of the user's wallets, by the address it offers; named beside the contact when both. */
  const walletOf = (address: string | undefined): string | undefined =>
    address ? walletNameOf(wallets, currentWallet, address) : undefined;
  const { memo, replyTo } = splitReplyTo(vt.memos);
  const ownAddress = (address: string): boolean =>
    addressesUnified.some((a) => a.encoded_address === address) ||
    addressesTransparent.some((a) => a.encoded_address === address);
  const replyName: string = !replyTo
    ? ""
    : (contactOf.get(replyTo) ??
      (ownAddress(replyTo) ? t("history.reply-own") : hideAddress(replyTo, shorten(replyTo))));
  const opReturn: string = (vt.opReturnData ?? []).join("\n");
  const removable: boolean = state === "failed" && vt.confirmations === 0;
  const regtest: boolean = currentWallet?.chain_name === ServerChainNameEnum.regtestChainName;
  const mainnet: boolean = currentWallet?.chain_name === ServerChainNameEnum.mainChainName;

  const steps: { label: React.ReactNode; state: StepState }[] = [
    {
      label: t("history.transmitted"),
      state: vt.status === ValueTransferStatusEnum.calculated ? "now" : "done",
    },
    {
      label: t("history.in-mempool"),
      state:
        vt.status === ValueTransferStatusEnum.mempool || vt.status === ValueTransferStatusEnum.confirmed
          ? "done"
          : vt.status === ValueTransferStatusEnum.transmitted
            ? "now"
            : "todo",
    },
    {
      label:
        vt.confirmations >= 1
          ? t("history.confirming", { n: vt.confirmations, of: MIN_CONFIRMATIONS })
          : t("history.confirmed"),
      state: vt.status === ValueTransferStatusEnum.confirmed ? "now" : "todo",
    },
  ];

  const remove = async () => {
    setRemoving(true);
    setRemoveError("");
    try {
      // Structured JSON: `{ status }` on success, `{ error }` on failure.
      const result = JSON.parse(await native.remove_transaction(vt.txid));
      if (result.error) {
        setRemoveError(`${result.error}`);
      } else {
        onClose();
        return;
      }
    } catch (error) {
      console.error(`Removing the transaction failed ${error}`);
      setRemoveError(userFacingError(error));
    }
    setRemoving(false);
    setRemoveArmed(false);
  };

  /** Send with only this address filled: a new payment, not this one again. */
  const sendMore = () => {
    onClose();
    setSendTo(new ZcashURITarget(vt.address, undefined, undefined));
    navigate(routes.SEND);
  };

  /** A failed send goes back to Send with what it carried, to send again. */
  const tryAgain = () => {
    onClose();
    setSendTo(
      recipients
        ? recipients.map((r) => new ZcashURITarget(r.address, r.amount, r.memos?.join("") || undefined))
        : new ZcashURITarget(vt.address, vt.amount, memo || undefined),
    );
    navigate(routes.SEND);
  };

  const poolsFrom = vt.poolsSentFrom ?? [];
  const poolsTo = vt.poolsReceived ?? [];
  const poolList = (pools: typeof poolsFrom) =>
    pools.map((p, i) => (
      <React.Fragment key={p}>
        {i > 0 && ", "}
        <span style={{ color: POOL_FG[p] }}>{t(POOL_KEY[p])}</span>
      </React.Fragment>
    ));

  const sent: boolean = vt.type === ValueTransferKindEnum.sent;
  const addressKind = useAddressKind(
    sent && vt.address ? vt.address : "",
    currentWallet?.chain_name ?? ServerChainNameEnum.mainChainName,
  );
  const failed: boolean = state === "failed";
  const wallet: string | undefined = sent ? walletOf(vt.address) : undefined;
  const head: string =
    sent && (contact || wallet)
      ? t("history.sent-to", { name: hide((contact || wallet) as string) })
      : recipientNumber
        ? t("history.recipient-n", { n: recipientNumber })
        : t(transferTitleKey(vt));
  /** One slot under the details, as mobile: Save contact, then Send more once saved. */
  const contactAction: boolean = sent && !!vt.address && !recipients && !ownAddress(vt.address);
  const explorerUrl: string =
    vt.txid && !failed && !regtest
      ? Utils.zecExplorerTxUrl(
          vt.txid,
          currentWallet?.chain_name,
          mainnet ? blockExplorerMainnetTransaction : blockExplorerTestnetTransaction,
          mainnet ? blockExplorerMainnetTransactionCustom : blockExplorerTestnetTransactionCustom,
        )
      : "";
  const contactAvatar = (size: "small" | "large") =>
    contact || wallet ? (
      <Avatar
        tone={contact ? contactTone(contact) : "wallet"}
        name={contact}
        icon={contact ? undefined : WalletIcon}
        size={size}
        corner={
          size === "large" ? (
            <TokenLogo token={ZEC_TOKEN_ENTRY} size={14} surfaceColor="var(--bg-surface)" />
          ) : undefined
        }
      />
    ) : null;

  const recipient = recipients && recipientIndex !== null ? recipients[recipientIndex] : undefined;
  if (recipients && recipient && recipientIndex !== null) {
    // Closing one recipient goes back to the list, as a swap's legs do.
    return (
      <TransferDrawer
        item={{ key: `${recipient.txid}-${recipientIndex}`, vt: recipient }}
        index={recipientIndex}
        length={recipients.length}
        move={(delta) => setRecipientIndex(Math.min(recipients.length - 1, Math.max(0, recipientIndex + delta)))}
        onClose={() => setRecipientIndex(null)}
        contactOf={contactOf}
        recipientNumber={recipientIndex + 1}
      />
    );
  }

  return (
    <Drawer
      isOpen
      onClose={onClose}
      label={t("history.details")}
      headStart={
        <div className={styles.nav}>
          <IconButton icon={ArrowUpIcon} label={t("history.previous")} disabled={index <= 0} onClick={() => move(-1)} />
          <IconButton
            icon={ArrowDownIcon}
            label={t("history.next")}
            disabled={index >= length - 1}
            onClick={() => move(1)}
          />
          <span className={styles.navCount}>{`${index + 1} / ${length}`}</span>
        </div>
      }
      footer={
        removeArmed ? (
          <div className={styles.drawerFoot}>
            <span className={styles.footText}>{t("history.remove-ask")}</span>
            <Button variant="quiet" size="small" onClick={() => setRemoveArmed(false)} disabled={removing}>
              {t("cancel")}
            </Button>
            <Button variant="danger" size="small" busy={removing} onClick={remove}>
              {t("history.remove-action")}
            </Button>
          </div>
        ) : explorerUrl || (failed && sent) || removable ? (
          /* As mobile: explorer, Try again, Remove, from the top. */
          <div className={styles.footStack}>
            {!!explorerUrl && (
              <Button variant="text" size="small" onClick={() => shell.openExternal(explorerUrl)}>
                {t("history.tx-explorer")}
              </Button>
            )}
            {failed && sent && !readOnly && (
              <Button variant="primary" size="small" onClick={tryAgain}>
                {t("history.try-again")}
              </Button>
            )}
            {removable && (
              <Button variant="dangerText" size="small" icon={Trash2Icon} onClick={() => setRemoveArmed(true)}>
                {t("history.remove-action")}
              </Button>
            )}
          </div>
        ) : (
          <div className={styles.drawerFoot}>
            <span className={styles.footHint}>{t("history.nav-hint")}</span>
          </div>
        )
      }
    >
      {!!recipientNumber && (
        <div className={styles.recipientBack}>
          <Button variant="text" size="small" onClick={onClose}>
            ← {t("history.back-recipients", { n: length })}
          </Button>
        </div>
      )}
      <div className={styles.hero}>
        {sent && (contact || wallet) ? (
          <div className={styles.heroAvatar}>{contactAvatar("large")}</div>
        ) : (
          <div className={styles.heroIcon}>
            <Icon icon={KIND_ICON[vt.type]} size="token-lg" />
          </div>
        )}
        <div className={styles.heroKind}>{head}</div>
        {!!wallet && (
          <div className={styles.heroWallet}>
            <Badge tone="wallet" icon={contact ? WalletIcon : undefined}>
              {contact ? t("sendscreen.wallet-tag", { name: hide(wallet) }) : t("sendscreen.own-wallet")}
            </Badge>
          </div>
        )}
        <div
          className={`${styles.heroAmount} ${
            failed ? styles.struck : vt.type === ValueTransferKindEnum.received ? styles.positive : ""
          }`}
        >
          {hide(`${amountSign(vt)}${Utils.maxPrecisionTrimmed(amount)}`)}
          <small>{info.currencyName}</small>
        </div>
        {pastFiat && (
          <div className={styles.heroFiat} title={t("history.usd-at-time")}>
            {hide(Utils.getZecToUsdString(price, amount))}
          </div>
        )}
        <div className={styles.heroPill}>
          <StatusPill tone={failed ? "danger" : state === "confirmed" ? "accent" : "warning"}>
            {t(transferStateKey(vt))}
          </StatusPill>
        </div>
      </div>

      {pending && (
        <>
          <div className={styles.timeline}>
            <StepIndicator steps={steps} />
          </div>
          <div className={styles.noteWarn}>{t("history.pending-note")}</div>
        </>
      )}
      {failed && <div className={styles.noteDanger}>{t("history.failed-note")}</div>}
      {!!removeError && (
        <AlertBanner tone="danger" className={styles.section}>
          {removeError}
        </AlertBanner>
      )}

      {/* Mobile's order: Date, To, Pools, Fee, Confirmations, TXID. */}
      <div className={styles.section}>
        <DetailList>
          <DetailRow label={t("history.tx-date")} value={vt.time ? formatDateTime(vt.time, language) : "—"} />
          {sent && !!vt.address && !recipients && (
            <DetailRow
              label={t("history.tx-to")}
              mono
              stack={!!recipientNumber}
              value={
                <span className={styles.inlineActions}>
                  {contactAvatar("small")}
                  <CopyInline
                    value={vt.address}
                    display={discreet ? maskAddress(vt.address) : recipientNumber ? undefined : shorten(vt.address)}
                    label={t("history.copy-address")}
                    note={t("history.addresscopied")}
                    mono
                  />
                </span>
              }
            />
          )}
          {sent && !!vt.address && !recipients && !!addressKind && (
            <DetailRow label={t("history.tx-address-kind")} value={t(`addressbook.type-${addressKind}`)} />
          )}
          {(poolsFrom.length > 0 || poolsTo.length > 0) && (
            <DetailRow
              label={t("history.pool")}
              value={
                <>
                  {poolList(poolsFrom)}
                  {poolsFrom.length > 0 && poolsTo.length > 0 && " → "}
                  {poolList(poolsTo)}
                </>
              }
            />
          )}
          {vt.type !== ValueTransferKindEnum.received && fee > 0 && (
            <DetailRow
              label={t("history.tx-fee")}
              value={hide(`${Utils.maxPrecisionTrimmed(fee)} ${info.currencyName}`)}
            />
          )}
          <DetailRow
            label={t("history.confirmations")}
            value={failed || vt.confirmations < 0 ? "—" : vt.confirmations.toLocaleString(language)}
          />
          {!!vt.txid && (
            <DetailRow
              label={t("history.txid-label")}
              mono
              value={
                <CopyInline
                  value={vt.txid}
                  display={shorten(vt.txid)}
                  label={t("history.copy-txid")}
                  note={t("history.txcopied")}
                  mono
                />
              }
            />
          )}
          {!!opReturn && <DetailRow label={t("history.tx-op-return")} mono stack value={opReturn} />}
        </DetailList>
      </div>

      {contactAction && (
        <div className={styles.contactAction}>
          {!contact && !wallet ? (
            <Button variant="text" size="small" icon={UserPlusIcon} onClick={() => setSaveContactOpen(true)}>
              {t("swap.save-contact")}
            </Button>
          ) : (
            !readOnly && (
              <Button variant="text" size="small" icon={SendIcon} onClick={sendMore}>
                {t("history.send-more")}
              </Button>
            )
          )}
        </div>
      )}

      {!!recipients && (
        <div className={styles.section}>
          <div className={styles.sectionTitle}>{t("history.recipients", { n: recipients.length })}</div>
          <div className={styles.legs}>
            {recipients.map((r, i) => {
              const name: string | undefined =
                (r.address ? contactOf.get(r.address) : undefined) ?? walletOf(r.address);
              return (
                <button
                  key={`${r.address}-${i}`}
                  type="button"
                  className={styles.legRow}
                  onClick={() => setRecipientIndex(i)}
                >
                  <span className={styles.legMain}>
                    {name ? (
                      <>
                        <span className={styles.legTitle}>{name}</span>
                        <span className={styles.legAddress}>
                          {hideAddress(r.address ?? "", shorten(r.address ?? ""))}
                        </span>
                      </>
                    ) : (
                      <span className={`${styles.legTitle} ${styles.legAddressTitle}`}>
                        {hideAddress(r.address ?? "", shorten(r.address ?? ""))}
                      </span>
                    )}
                  </span>
                  <span className={styles.legAmount}>
                    {hide(`${Utils.maxPrecisionTrimmed(r.amount)} ${info.currencyName}`)}
                    <Icon icon={ChevronRightIcon} size="sm" className={styles.legChevron} />
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {(!!memo || !!replyTo) && (
        <div className={styles.section}>
          <div className={styles.sectionTitle}>{t("history.tx-memo")}</div>
          <div className={styles.memoBox}>
            {memo}
            {!!replyTo && (
              <span className={styles.memoReply} title={replyTo}>
                {t("history.reply-to", { name: replyName })}
              </span>
            )}
          </div>
        </div>
      )}

      {saveContactOpen && !!vt.address && (
        <SaveContact
          address={vt.address}
          chainLabel={info.currencyName === "TAZ" ? "Testnet Zcash" : "Zcash"}
          modalIsOpen={saveContactOpen}
          closeModal={() => setSaveContactOpen(false)}
          onSave={(name) =>
            addAddressBookEntry(
              name,
              vt.address ?? "",
              currentWallet?.chain_name || ServerChainNameEnum.mainChainName,
              ZEC_SWAP_CHAIN,
            )
          }
        />
      )}
    </Drawer>
  );
};

export default TransferDrawer;
