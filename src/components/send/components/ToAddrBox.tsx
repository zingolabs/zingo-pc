import React, { useContext, useEffect, useMemo, useRef, useState } from "react";
import styles from "../Send.module.css";
import {
  AddressBookEntryClass,
  AddressKindEnum,
  AddressScopeEnum,
  ServerChainNameEnum,
  ToAddrClass,
} from "../../appstate";
import { addressNames } from "../../addressBook/AddressbookImpl";
import Utils from "../../../utils/utils";
import { ContextApp } from "../../../context/ContextAppState";
import { isSameZnsAlias, isZnsAlias, extractZnsName } from "../../../utils/zns";
import { namesRecipient } from "../recheckZnsContacts";
import { shell } from "../../../electronBridge";
import ContactPicker from "../../common/ContactPicker";
import { otherWalletsOf, walletNameOf } from "../../common/otherWallets";
import ScanQrModal from "../../common/ScanQrModal";
import { useUsdAmount } from "../../common/useUsdAmount";
import { parseZcashURITargets } from "../../../utils/uris";
import SaveContact from "../../common/SaveContact";
import { ZEC_SWAP_CHAIN } from "../../appstate/classes/AddressBookEntryClass";
import RecipientStatusType from "./RecipientStatusType";
import { recipientVerdict } from "../recipientVerdict";
import NameResult, { NameLookup, nameQueryOf, useNameLookup } from "./NameResult";
import {
  ArrowUpDownIcon,
  BookUserIcon,
  CheckIcon,
  ChevronDownIcon,
  MailIcon,
  ScanLineIcon,
  SquareArrowOutUpRightIcon,
  Trash2Icon,
  TriangleAlertIcon,
  UserPlusIcon,
  WalletIcon,
  XIcon,
} from "lucide-react";
import Icon from "../../ui/Icon";
import IconButton from "../../ui/IconButton";
import Button from "../../ui/Button";
import { Badge } from "../../ui/Badge";
import { Card } from "../../ui/Card";
import TextField, { FieldTone, TextArea } from "../../ui/TextField";
import { useI18n } from "../../../i18n/i18n";
import { useSwapAddresses } from "../../swap/useSwapAddresses";
import { addressName } from "../../addressBook/AddressbookImpl";
import type { FiatValue } from "../../../price/fiatCurrencies";
import { useDiscreet } from "../../common/useDiscreet";
import { onChain } from "../../addressBook/onChain";

type ToAddrBoxProps = {
  toaddr: ToAddrClass;
  // Position in the batch, and the batch's size. A lone recipient shows no
  // number and no remove action, so a one-recipient send reads as it always did.
  index?: number;
  total?: number;
  // Every row but the one being edited folds to a single line.
  collapsed?: boolean;
  onExpand?: () => void;
  onRemove?: () => void;
  // The earlier row paying this same address, if any. Allowed, but more often
  // a slip than a second payment, so it is pointed out.
  duplicateOfIndex?: number;
  fiat: FiatValue;
  /** True while the send is being confirmed: an amount typed in USD stops following the price. */
  amountFrozen?: boolean;
  updateToField: (address: string | null, amount: string | null, memo: string | null) => void;
  updateZnsAlias: (znsAlias: string) => void;
  fromAmount: number;
  // What is left for this row once the other rows, and the outputs they add to
  // the fee, are paid for.
  maxAmount: number;
  setMaxAmount: (total: number) => void;
  /** The batch's quoted fee, 0 until there is one. */
  fee?: number;
  onStatusChange: (status: RecipientStatusType) => void;
  serverChainName: "" | ServerChainNameEnum;
  block: number;
  currencyName: string;
  addAddressBookEntry: (
    label: string,
    address: string,
    chain: ServerChainNameEnum,
    swapChain?: string,
    znsAlias?: string,
  ) => void;
};

const ToAddrBox = ({
  toaddr,
  index = 0,
  total = 1,
  collapsed = false,
  onExpand,
  onRemove,
  duplicateOfIndex,
  fiat,
  amountFrozen,
  updateToField,
  updateZnsAlias,
  fromAmount,
  maxAmount,
  setMaxAmount,
  fee = 0,
  onStatusChange,
  serverChainName,
  block,
  currencyName,
  addAddressBookEntry,
}: ToAddrBoxProps) => {
  const context = useContext(ContextApp);
  const { addressBook, addressesUnified, addressesTransparent, wallets, currentWallet } = context;
  const { t } = useI18n();
  const { hide } = useDiscreet();

  const [toLocal, setToLocal] = useState<string>(toaddr.to);
  const [amountLocal, setAmountLocal] = useState<number>(toaddr.amount);
  // What the field shows, as typed. Rendering the number back turned "0.0"
  // into "0" under the cursor, so a decimal could not be typed at all.
  const [amountText, setAmountText] = useState<string>(toaddr.amount ? String(toaddr.amount) : "");
  const [memoLocal, setMemoLocal] = useState<string>(toaddr.memo);

  const [addressKind, setAddressKind] = useState<AddressKindEnum>();
  const [isMemoDisabled, setIsMemoDisabled] = useState<boolean>(false);
  const [addressIsValid, setAddressIsValid] = useState<number>(0);
  const [addressError, setAddressError] = useState<string | null>(null);
  const [publicReceiver, setPublicReceiver] = useState<boolean>(false);
  const [pqReceiver, setPqReceiver] = useState<boolean>(false);
  const [legacyReceiver, setLegacyReceiver] = useState<boolean>(false);
  const [amountError, setAmountError] = useState<string | null>(null);
  const [usdValue, setUsdValue] = useState<string>("");
  // The amount can be typed in USD; what the row holds and sends is always ZEC.
  const usdAmount = useUsdAmount({
    zecText: amountText,
    setZecText: (zecText) => {
      setAmountText(zecText);
      setAmountLocal(Number(zecText));
      updateToField(null, zecText, null);
    },
    zecPrice: fiat.price,
    available: currencyName === "ZEC",
    frozen: !!amountFrozen,
  });
  const [memoError, setMemoError] = useState<string | null>(null);

  // ZNS resolution state. `znsAlias` is persisted via `toaddr.znsAlias` so the
  // badge survives Send ↔ AddressBook navigation. `znsStatus` is purely transient.
  const [znsAlias, setZnsAliasLocal] = useState<string>(toaddr.znsAlias);
  const [contactsOpen, setContactsOpen] = useState<boolean>(false);
  const [saveContactOpen, setSaveContactOpen] = useState<boolean>(false);
  const [scanOpen, setScanOpen] = useState<boolean>(false);
  // Named once: the contact list and the save prompt should call the chain the
  // same thing on the same screen.
  const zcashChainLabel = currencyName === "TAZ" ? "Testnet Zcash" : "Zcash";

  // Zcash contacts only. The address book holds swap contacts too, and those
  // carry this same `chain` — swaps are mainnet-only, so a Bitcoin address is
  // stored against the main network with its own `swapChain`. Filtering on the
  // network alone would offer a Bitcoin address to a Zcash send.
  // A swap's own address is reserved for that swap and used once: not a contact.
  const swapAddresses = useSwapAddresses();
  const zcashContacts = useMemo(
    () =>
      addressBook.filter(
        (ab: AddressBookEntryClass) =>
          onChain(ab, serverChainName) &&
          (ab.swapChain ?? ZEC_SWAP_CHAIN) === ZEC_SWAP_CHAIN &&
          !ab.own &&
          !swapAddresses.has(ab.address) &&
          ![...addressesUnified, ...addressesTransparent].some((a) => a.encoded_address === ab.address),
      ),
    [addressBook, serverChainName, swapAddresses, addressesUnified, addressesTransparent],
  );
  /** The wallet's own addresses for My wallet: a swap's address belongs to that swap. */
  const own = useMemo(() => {
    const names = addressNames(addressBook);
    return {
      unified: addressesUnified.map((a) => a.encoded_address).filter((a) => !swapAddresses.has(a)),
      transparent: addressesTransparent
        .filter((a) => a.scope === AddressScopeEnum.external)
        .map((a) => a.encoded_address),
      nameOf: (address: string) => names.get(address) ?? "",
    };
  }, [addressBook, addressesUnified, addressesTransparent, swapAddresses]);
  const otherWallets = useMemo(() => otherWalletsOf(wallets, currentWallet), [wallets, currentWallet]);
  // Wrap the setter so every local change is mirrored to the parent state.
  const setZnsAlias = (alias: string) => {
    setZnsAliasLocal(alias);
    updateZnsAlias(alias);
  };

  // The verdict goes up through this rather than through the prop itself: the
  // screen hands over a fresh closure on every render, and the validation below
  // should rerun when what it checks changes, not when that closure does.
  const onStatusChangeRef = useRef<(status: RecipientStatusType) => void>(onStatusChange);
  useEffect(() => {
    onStatusChangeRef.current = onStatusChange;
  });

  useEffect(() => {
    setToLocal(toaddr.to);
    setAmountLocal(toaddr.amount);
    // Only when the row's amount is not the one being typed: a Max button or a
    // payment request writes the field, a keystroke of the user's does not.
    setAmountText((typed) =>
      parseFloat(typed) === toaddr.amount ? typed : toaddr.amount ? String(toaddr.amount) : "",
    );
    setMemoLocal(toaddr.memo);
    setZnsAliasLocal(toaddr.znsAlias);
  }, [toaddr.to, toaddr.amount, toaddr.memo, toaddr.znsAlias]);

  // A name typed in To ("maria" or "maria.zec") is looked up after a pause
  // and shown under the field. It goes into the field only when the user picks
  // it, so nothing replaces what they are still typing.
  const nameQuery = znsAlias ? "" : nameQueryOf(toLocal);
  const lookup: NameLookup = useNameLookup(nameQuery, serverChainName);

  const pickName = (name: string, address: string) => {
    setZnsAlias(name);
    setToLocal(address);
    updateToField(address, null, null);
  };

  // Generic "clear the recipient field" — handles both the ZNS-resolved case
  // (where znsAlias is set) and the contact-match case (where it isn't).
  const clearToAddress = () => {
    setZnsAlias("");
    setToLocal("");
    updateToField("", null, null);
  };

  useEffect(() => {
    // A later run supersedes this one. Without the flag, a slow address check
    // for an earlier keystroke could land after a faster one and report a
    // verdict for text no longer in the field.
    let cancelled: boolean = false;
    (async () => {
      const verdict = await recipientVerdict({
        to: toLocal,
        amount: amountLocal,
        memo: memoLocal,
        memoReplyTo: toaddr.memoReplyTo,
        fromAmount,
        chain: serverChainName,
        tip: block,
      });
      if (cancelled) return;
      setAddressKind(verdict.addressKind);
      setIsMemoDisabled(!verdict.memoAllowed);
      setAddressIsValid(verdict.addressIsValid);
      setAddressError(verdict.addressError);
      setPublicReceiver(verdict.publicReceiver);
      setPqReceiver(verdict.pqReceiver);
      setLegacyReceiver(verdict.legacyReceiver);
      setAmountError(verdict.amountError);
      setMemoError(verdict.memoError);

      // The fee belongs to the transaction, not to this row, so the row no
      // longer quotes it. It says whether it is ready and what kind of address
      // it pays; the screen quotes the batch once every row is ready.
      onStatusChangeRef.current({
        valid: verdict.valid,
        addressKind: verdict.addressKind,
        publicReceiver: verdict.publicReceiver,
      });

      const usdValue: string = Utils.getZecToFiatString(fiat, amountLocal);
      setUsdValue(usdValue);
    })();
    return () => {
      cancelled = true;
    };
  }, [fromAmount, fiat, serverChainName, block, toLocal, amountLocal, memoLocal, toaddr.memoReplyTo]);

  // Returns the contact label for `addr` if it matches an address-book entry
  // ON THE CURRENT NETWORK. Cross-network matches are filtered out so the user
  // never sees "Contact: Alice" when Alice belongs to a different chain.
  // Suppressed while the input looks like a ZNS alias that's about to resolve —
  // otherwise the badge briefly shows "Contact: …" and then flips to "ZNS: …".
  const getContactLabel = (addr: string): string | null => {
    if (!addr || isZnsAlias(addr)) return null;
    const onChain = addressBook.filter((ab: AddressBookEntryClass) => ab.chain === serverChainName);
    return addressName(onChain, addr) || null;
  };
  const contactLabel = znsAlias
    ? (addressBook.find(
        (ab: AddressBookEntryClass) =>
          ab.chain === serverChainName && !ab.znsAlias && namesRecipient(ab, toLocal, znsAlias),
      )?.label ?? null)
    : getContactLabel(toLocal);
  // A contact saved before contacts stored the address still holds the alias,
  // matched by the name rather than the text typed, so "pepe.zcash" is still
  // recognised when the user writes "pepe.zec".
  const aliasContactLabel: string | null =
    (znsAlias &&
      addressBook.find(
        (ab: AddressBookEntryClass) =>
          ab.chain === serverChainName && isSameZnsAlias(ab.znsAlias ?? ab.address, znsAlias),
      )?.label) ||
    null;
  // Once the alias became an address that is a contact, the contact is who
  // this is: its name is shown and the alias no longer is. The alias shows
  // only for an address the book does not know.
  const shownContactLabel: string | null = contactLabel || aliasContactLabel;
  const showZns: boolean = !!znsAlias && !shownContactLabel;
  // Another of the user's wallets, picked or pasted: named, and never offered
  // as a contact. Filed as a contact too, both are named, as in History.
  const ownWalletName: string | undefined = !znsAlias ? walletNameOf(wallets, currentWallet, toLocal) : undefined;
  const walletLabel: string | undefined = shownContactLabel ? undefined : ownWalletName;
  // Saved as the address the alias resolved to, which History can match a
  // transaction against; the alias is proposed as the name (see below).
  const saveTarget = znsAlias || (addressIsValid === 1 ? toLocal : "");
  const canSave = !!saveTarget && !shownContactLabel && !walletLabel;

  // Consensus refuses a zero-valued transparent output, so a transparent or TEX
  // recipient left at zero cannot be paid. Not an error while the amount is
  // still to be typed, only something the row cannot do yet: said in yellow
  // while the row is open, and in red once folded, where it is a row stopping
  // the batch like any other.
  const needsAmount: boolean =
    addressIsValid === 1 &&
    (addressKind === AddressKindEnum.transparent || addressKind === AddressKindEnum.tex || publicReceiver) &&
    amountLocal === 0;

  // A shielded recipient may be sent nothing but a memo, which is a message.
  // With neither, the send would pay a fee to deliver nothing, so Send waits:
  // said here, or the disabled button gives no reason. Yellow while open, red
  // once folded, as for a transparent recipient at zero.
  const needsAmountOrMemo: boolean =
    addressIsValid === 1 &&
    addressKind === AddressKindEnum.unified &&
    !publicReceiver &&
    amountLocal === 0 &&
    !memoLocal &&
    !toaddr.memoReplyTo;

  const requestLine: string = [toaddr.label, toaddr.message].filter(Boolean).join(" / ");
  const shielded: boolean =
    (addressKind === AddressKindEnum.sapling || addressKind === AddressKindEnum.unified) && !publicReceiver;
  const amountShown: string = isNaN(amountLocal) ? "0" : Utils.maxPrecisionTrimmed(amountLocal);
  const memoLength: number = (memoLocal + toaddr.memoReplyTo).length;

  if (collapsed) {
    // One line: who, how much, whether a memo rides along. The whole line is
    // the button that unfolds it, and the remove action sits outside it so a
    // press meant for one cannot trigger the other. Marked when the row would
    // stop the batch, so a problem is not hidden by being folded away.
    const amountProblem: boolean = !!amountError || needsAmount || needsAmountOrMemo;
    const rowHasProblem: boolean = addressIsValid !== 1 || amountProblem || !!memoError;
    const name: string =
      (showZns ? znsAlias : shownContactLabel) ||
      walletLabel ||
      toaddr.label ||
      (toLocal ? t("sendscreen.recipient") : t("sendscreen.empty-recipient"));
    return (
      <div className={`${styles.collapsed} ${toLocal && rowHasProblem ? styles.collapsedBad : ""}`}>
        <button
          type="button"
          className={styles.collapsedButton}
          aria-label={t("sendscreen.edit-recipient", { n: index + 1 })}
          onClick={onExpand}
        >
          <span className={styles.numBadge}>{index + 1}</span>
          <span className={styles.collapsedMain}>
            <span className={styles.collapsedName}>{name}</span>
            <span className={styles.collapsedAddress}>{toLocal ? Utils.trimToSmall(toLocal, 8) : "—"}</span>
          </span>
          {!!memoLocal && <Icon icon={MailIcon} size="sm" title={t("sendscreen.carries-memo")} />}
          <span className={`${styles.collapsedAmount} ${amountProblem ? styles.collapsedAmountBad : ""}`}>
            {amountShown} {currencyName}
          </span>
          <Icon icon={ChevronDownIcon} size="sm" />
        </button>
        {!!onRemove && (
          <IconButton icon={Trash2Icon} label={t("sendscreen.remove-recipient", { n: index + 1 })} onClick={onRemove} />
        )}
      </div>
    );
  }

  // The label's tag says who or what the address is; the help line under the
  // field says what paying it means.
  const tag: React.ReactNode = showZns ? (
    <Badge tone="zns">ZNS · {znsAlias}</Badge>
  ) : shownContactLabel && ownWalletName ? (
    <span className={styles.tagPair}>
      <Badge tone="contact">{t("sendscreen.contact-tag", { name: shownContactLabel })}</Badge>
      <Badge tone="wallet" icon={WalletIcon}>
        {t("sendscreen.wallet-tag", { name: ownWalletName })}
      </Badge>
    </span>
  ) : shownContactLabel ? (
    <Badge tone="contact">{t("sendscreen.contact-tag", { name: shownContactLabel })}</Badge>
  ) : walletLabel ? (
    <Badge tone="wallet" icon={WalletIcon}>
      {t("sendscreen.wallet-tag", { name: walletLabel })}
    </Badge>
  ) : addressKind !== undefined ? (
    <Badge tone={shielded ? "accent" : "transparent"}>
      {t(`addressbook.type-${pqReceiver ? "pq" : publicReceiver ? AddressKindEnum.transparent : addressKind}`)}
    </Badge>
  ) : null;

  const saveLink: React.ReactNode = canSave && (
    <button type="button" className={styles.saveLink} onClick={() => setSaveContactOpen(true)}>
      <Icon icon={UserPlusIcon} size="sm" />
      {t("sendscreen.save-contact")}
    </button>
  );

  // While a typed name is being looked up, NameResult under the field speaks
  // for it instead.
  let said: React.ReactNode = null;
  let addressTone: FieldTone = "neutral";
  if (!nameQuery && addressIsValid === -1) {
    said = <span>{t(addressError ?? "send.to-invalid")}</span>;
    addressTone = "invalid";
  } else if (duplicateOfIndex !== undefined) {
    said = <span>{t("sendscreen.same-address", { n: duplicateOfIndex + 1 })}</span>;
    addressTone = "warning";
  } else if (!nameQuery && addressIsValid === 1) {
    addressTone = shielded ? "valid" : "warning";
    said = znsAlias ? (
      <>
        <Icon icon={CheckIcon} size="sm" />
        <span>
          {t("sendscreen.resolves-to")} <span className={styles.mono}>{Utils.trimToSmall(toLocal, 8)}</span>
        </span>
      </>
    ) : shielded ? (
      <>
        <Icon icon={CheckIcon} size="sm" />
        <span>{t(legacyReceiver ? "send.to-legacy-receiver" : "sendscreen.shielded-address")}</span>
      </>
    ) : (
      <>
        <Icon icon={TriangleAlertIcon} size="sm" />
        <span>{t("sendscreen.public-address")}</span>
      </>
    );
  }
  const recognized: React.ReactNode = !!ownWalletName && addressIsValid === 1 && (
    <span className={styles.walletRecognized}>{t("sendscreen.wallet-recognized")}</span>
  );
  const addressHelp: React.ReactNode = (!!said || canSave || !!recognized) && (
    <span className={styles.helpLine}>
      {said}
      {saveLink}
      {recognized}
    </span>
  );

  let amountHelp: React.ReactNode = null;
  let amountTone: FieldTone = "neutral";
  if (amountError) {
    amountHelp = t(amountError);
    amountTone = "invalid";
  } else if (needsAmount) {
    amountHelp = t("sendscreen.needs-amount");
    amountTone = "warning";
  } else if (needsAmountOrMemo) {
    amountHelp = t("sendscreen.needs-amount-or-memo");
    amountTone = "warning";
  }
  const amountHelpClass: string = { neutral: "", valid: "", invalid: styles.helpErr, warning: styles.helpWarn }[
    amountTone
  ];

  const fiatAvailable: boolean = currencyName === "ZEC";
  const unitTitle: string = !usdAmount.canUseUsd
    ? t("sendscreen.type-in-needs-price", { currency: fiat.currency })
    : t("sendscreen.type-in", { currency: usdAmount.usdMode ? currencyName : fiat.currency });

  return (
    <Card className={styles.recCard}>
      {total > 1 && (
        <div className={styles.recHead}>
          <span className={styles.recNum}>
            <span className={styles.numBadge}>{index + 1}</span>
            {t("sendscreen.recipient-n", { n: index + 1 })}
          </span>
          {!!onRemove && (
            <Button
              variant="quiet"
              size="small"
              icon={Trash2Icon}
              aria-label={t("sendscreen.remove-recipient", { n: index + 1 })}
              onClick={onRemove}
            >
              {t("sendscreen.remove")}
            </Button>
          )}
        </div>
      )}

      {/* What a payment request names and says the payment is for, on a line
          of their own so a contact's name above never hides them. */}
      {!!requestLine && <div className={styles.requestLine}>{requestLine}</div>}

      <TextField
        label={t("send.to")}
        labelAside={tag}
        help={addressHelp}
        tone={addressTone}
        mono
        className={styles.toInput}
        aria-label="Recipient address"
        placeholder="Unified | Sapling | Transparent | TEX address | name.zec"
        spellCheck={false}
        autoComplete="off"
        value={toLocal}
        readOnly={!!znsAlias}
        onChange={(e) => {
          setToLocal(e.target.value);
          updateToField(e.target.value, null, null);
        }}
        trailing={
          <>
            {showZns && (
              <IconButton
                icon={SquareArrowOutUpRightIcon}
                label="View on zcashnames.com"
                onClick={() => {
                  const name = encodeURIComponent(extractZnsName(znsAlias) ?? "");
                  const env = serverChainName === ServerChainNameEnum.testChainName ? "&env=testnet" : "";
                  shell.openExternal(`https://www.zcashnames.com/explorer?name=${name}${env}`);
                }}
              />
            )}
            {toLocal.length > 0 && (
              <IconButton icon={XIcon} label={t("sendscreen.clear-recipient")} onClick={clearToAddress} />
            )}
            <IconButton icon={ScanLineIcon} label={t("sendscreen.scan")} onClick={() => setScanOpen(true)} />
            <IconButton icon={BookUserIcon} label={t("sendscreen.contacts")} onClick={() => setContactsOpen(true)} />
          </>
        }
      />

      {lookup.kind !== "none" && (
        <NameResult
          lookup={lookup}
          contact={
            lookup.kind === "found"
              ? zcashContacts.find((ab: AddressBookEntryClass) => namesRecipient(ab, lookup.address, lookup.name))
                  ?.label
              : undefined
          }
          onPick={pickName}
        />
      )}

      {scanOpen && (
        <ScanQrModal
          modalIsOpen={scanOpen}
          closeModal={() => setScanOpen(false)}
          // The same door a typed or pasted address goes through, so a code
          // carrying a request with several recipients fills them all.
          // A scanned address is paid as it is: no name from before follows it.
          onScanned={(text) => {
            setZnsAlias("");
            updateToField(text, null, null);
          }}
          // Judged before it lands in the field: a code from another wallet's
          // world would otherwise sit there as an invalid address.
          validate={async (text) => {
            const parsed = await parseZcashURITargets(text, serverChainName);
            return typeof parsed === "string" && parsed.toLowerCase().startsWith("error")
              ? "That QR code does not carry a Zcash address or payment request."
              : null;
          }}
        />
      )}

      {saveContactOpen && (
        <SaveContact
          address={znsAlias ? toLocal : saveTarget}
          initialLabel={znsAlias || undefined}
          chainLabel={zcashChainLabel}
          modalIsOpen={saveContactOpen}
          closeModal={() => setSaveContactOpen(false)}
          // ZEC, and the network this wallet is on — the same pair the
          // Address Book screen files a Zcash contact under.
          onSave={(label) =>
            addAddressBookEntry(
              label,
              znsAlias ? toLocal : saveTarget,
              serverChainName || ServerChainNameEnum.mainChainName,
              ZEC_SWAP_CHAIN,
              znsAlias || undefined,
            )
          }
        />
      )}

      {contactsOpen && (
        <ContactPicker
          contacts={zcashContacts}
          chainLabel={zcashChainLabel}
          own={own}
          otherWallets={otherWallets}
          modalIsOpen={contactsOpen}
          closeModal={() => setContactsOpen(false)}
          onSelect={(address, contact) => {
            // Straight into the field, so the same validation, ZNS check and
            // contact badge run as if it had been typed. The row takes the
            // name of the contact picked, or none: a name left from before
            // would be followed to an address the user did not pick.
            setZnsAlias(contact?.znsAlias ?? "");
            setToLocal(address);
            updateToField(address, null, null);
          }}
        />
      )}

      <div className={styles.recSplit}>
        <div>
          <div className={styles.fieldLabel}>{t("send.amount")}</div>
          <div className={`${styles.amountCard} ${amountTone === "invalid" ? styles.amountCardInvalid : ""}`}>
            <label className={styles.amountRow}>
              <input
                type="number"
                aria-label="Amount"
                step="any"
                placeholder="0"
                className={styles.amountInput}
                value={usdAmount.inputValue}
                onChange={(e) => usdAmount.onInputChange(e.target.value)}
              />
              <span className={styles.ticker}>{usdAmount.usdMode ? fiat.currency : currencyName}</span>
            </label>
            {/* The other currency the amount comes to, and the switch to type
                in it. Disabled without a price. */}
            {fiatAvailable && (
              <button
                type="button"
                className={styles.unitSwitch}
                aria-label={unitTitle}
                title={unitTitle}
                disabled={!usdAmount.canUseUsd && !usdAmount.usdMode}
                onClick={usdAmount.toggle}
              >
                <span>≈ {usdAmount.usdMode ? `${amountShown} ${currencyName}` : usdValue}</span>
                {usdAmount.canUseUsd && <Icon icon={ArrowUpDownIcon} size="sm" />}
              </button>
            )}
            <div className={styles.amountFoot}>
              {/* What is left for this row: what the button fills in. */}
              <button
                type="button"
                className={styles.maxButton}
                aria-label="Set maximum amount"
                title={t("sendscreen.max-title")}
                onClick={() => setMaxAmount(maxAmount)}
              >
                {t("send.available")} <b>{hide(`${Utils.maxPrecisionTrimmed(maxAmount)} ${currencyName}`)}</b>
              </button>
              {/* The transaction's fee, once quoted: the summary has it too. */}
              {fee > 0 && (
                <span>{t("send.fee-line", { fee: `~${Utils.maxPrecisionTrimmed(fee)} ${currencyName}` })}</span>
              )}
            </div>
          </div>
          {!!amountHelp && <div className={`${styles.help} ${amountHelpClass}`}>{amountHelp}</div>}
        </div>

        <div className={styles.memoColumn}>
          <TextArea
            label={t("send.memo")}
            labelAside={
              !isMemoDisabled && <span className={memoError ? styles.countErr : undefined}>{memoLength}/511</span>
            }
            help={isMemoDisabled ? t("sendscreen.memo-off") : memoError && t(memoError)}
            tone={isMemoDisabled ? (addressIsValid === 1 ? "warning" : "neutral") : memoError ? "invalid" : "neutral"}
            aria-label="Memo"
            placeholder={t("send.memo-placeholder")}
            rows={4}
            className={styles.memoInput}
            value={isMemoDisabled ? "" : memoLocal}
            disabled={isMemoDisabled}
            onChange={(e) => {
              setMemoLocal(e.target.value);
              updateToField(null, null, e.target.value);
            }}
          />
          {!isMemoDisabled && !!toaddr.memoReplyTo && (
            <TextArea aria-label={t("sendscreen.reply-to")} mono rows={2} value={toaddr.memoReplyTo} disabled />
          )}
        </div>
      </div>
    </Card>
  );
};

export default ToAddrBox;
