import React, { useContext, useEffect, useMemo, useRef, useState } from "react";
import TextareaAutosize from "react-textarea-autosize";
import styles from "../Send.module.css";
import cstyles from "../../common/Common.module.css";
import { AddressBookEntryClass, AddressKindEnum, ServerChainNameEnum, ToAddrClass } from "../../appstate";
import Utils from "../../../utils/utils";
import ArrowUpLight from "../../../assets/img/arrow_up_dark.png";
import { ContextApp } from "../../../context/ContextAppState";
import { isSameZnsAlias, isZnsAlias, extractZnsName, resolveZnsAlias } from "../../../utils/zns";
import { shell } from "../../../electronBridge";
import ContactPicker from "../../common/ContactPicker";
import ScanQrModal from "../../common/ScanQrModal";
import AmountCurrencyToggle from "../../common/AmountCurrencyToggle";
import { useUsdAmount } from "../../common/useUsdAmount";
import { parseZcashURITargets } from "../../../utils/uris";
import SaveContact from "../../common/SaveContact";
import { ZEC_SWAP_CHAIN } from "../../appstate/classes/AddressBookEntryClass";
import RecipientStatusType from "./RecipientStatusType";
import NameResult, { NameLookup, NAME_LOOKUP_MS, nameQueryOf } from "./NameResult";
import {
  faAddressBook,
  faQrcode,
  faCheck,
  faEnvelope,
  faExternalLinkSquareAlt,
  faTimesCircle,
  faTrashAlt,
  faUserPlus,
} from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { useSwapAddresses } from "../../swap/useSwapAddresses";
import { addressName } from "../../addressBook/AddressbookImpl";
import type { FiatValue } from "../../../price/fiatCurrencies";

const Spacer = () => {
  return <div style={{ marginTop: "14px" }} />;
};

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
  onStatusChange,
  serverChainName,
  block,
  currencyName,
  addAddressBookEntry,
}: ToAddrBoxProps) => {
  const context = useContext(ContextApp);
  const { addressBook, addressesUnified, addressesTransparent } = context;

  const [toLocal, setToLocal] = useState<string>(toaddr.to);
  const [amountLocal, setAmountLocal] = useState<number>(toaddr.amount);
  // What the field shows, as typed. Rendering the number back turned "0.0"
  // into "0" under the cursor, so a decimal could not be typed at all.
  const [amountText, setAmountText] = useState<string>(toaddr.amount ? String(toaddr.amount) : "");
  const [memoLocal, setMemoLocal] = useState<string>(toaddr.memo);

  const [addressKind, setAddressKind] = useState<AddressKindEnum>();
  const [isMemoDisabled, setIsMemoDisabled] = useState<boolean>(false);
  const [addressIsValid, setAddressIsValid] = useState<number>(0);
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
  const [lookup, setLookup] = useState<NameLookup>({ kind: "none" });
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
          ab.chain === serverChainName &&
          (ab.swapChain ?? ZEC_SWAP_CHAIN) === ZEC_SWAP_CHAIN &&
          !ab.own &&
          !swapAddresses.has(ab.address) &&
          ![...addressesUnified, ...addressesTransparent].some((a) => a.encoded_address === ab.address),
      ),
    [addressBook, serverChainName, swapAddresses, addressesUnified, addressesTransparent],
  );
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
  useEffect(() => {
    if (!nameQuery) {
      setLookup({ kind: "none" });
      return;
    }
    setLookup({ kind: "loading", name: nameQuery });
    let cancelled = false;
    const id = setTimeout(async () => {
      const result = await resolveZnsAlias(nameQuery, serverChainName);
      if (cancelled) return;
      setLookup(
        result.ok
          ? { kind: "found", name: nameQuery, address: result.address }
          : result.reason === "network"
            ? { kind: "failed", name: nameQuery }
            : { kind: "missing", name: nameQuery },
      );
    }, NAME_LOOKUP_MS);
    return () => {
      cancelled = true;
      clearTimeout(id);
    };
  }, [nameQuery, serverChainName]);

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
      const _addressKind: AddressKindEnum | undefined = await Utils.getAddressKind(toLocal, serverChainName);
      if (cancelled) return;
      setAddressKind(_addressKind);
      const _isMemoDisabled: boolean = !(
        _addressKind === AddressKindEnum.sapling || _addressKind === AddressKindEnum.unified
      );
      setIsMemoDisabled(_isMemoDisabled);

      let _addressIsValid: number;
      if (!toLocal) {
        _addressIsValid = 0;
      } else if (_addressKind !== undefined) {
        _addressIsValid = 1;
      } else {
        _addressIsValid = -1;
      }
      setAddressIsValid(_addressIsValid);

      let _amountError: string | null = null;
      if (amountLocal) {
        if (amountLocal < 0) {
          _amountError = "Amount cannot be negative";
        }
        if (amountLocal > fromAmount) {
          _amountError = "Amount Exceeds Balance";
        }
        if (amountLocal < 10 ** -8) {
          _amountError = "Amount is too small";
        }
        const s = amountLocal.toString().split(".");
        if (s && s.length > 1 && s[1].length > 8) {
          _amountError = "Too Many Decimals";
        }
      }

      if (isNaN(amountLocal)) {
        // Amount is empty
        _amountError = "Amount cannot be empty";
      }
      setAmountError(_amountError);

      let _memoError: string | null = null;
      if ((memoLocal + toaddr.memoReplyTo).length > 511) {
        _memoError = "Memo is too long";
      }
      setMemoError(_memoError);

      // The fee belongs to the transaction, not to this row, so the row no
      // longer quotes it. It says whether it is ready and what kind of address
      // it pays; the screen quotes the batch once every row is ready.
      onStatusChangeRef.current({
        valid: _addressIsValid === 1 && _amountError === null && _memoError === null && fromAmount >= 0,
        addressKind: _addressKind,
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
  const contactLabel = getContactLabel(toLocal);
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
  // Saved as the address the alias resolved to, which History can match a
  // transaction against; the alias is proposed as the name (see below).
  const saveTarget = znsAlias || (addressIsValid === 1 ? toLocal : "");
  const canSave = !!saveTarget && !shownContactLabel;

  // Consensus refuses a zero-valued transparent output, so a transparent or TEX
  // recipient left at zero cannot be paid. Not an error while the amount is
  // still to be typed, only something the row cannot do yet: said in yellow
  // while the row is open, and in red once folded, where it is a row stopping
  // the batch like any other.
  const needsAmount: boolean =
    addressIsValid === 1 &&
    (addressKind === AddressKindEnum.transparent || addressKind === AddressKindEnum.tex) &&
    amountLocal === 0;

  // A shielded recipient may be sent nothing but a memo, which is a message.
  // With neither, the send would pay a fee to deliver nothing, so Send waits:
  // said here, or the disabled button gives no reason. Yellow while open, red
  // once folded, as for a transparent recipient at zero.
  const needsAmountOrMemo: boolean =
    addressIsValid === 1 &&
    (addressKind === AddressKindEnum.sapling || addressKind === AddressKindEnum.unified) &&
    amountLocal === 0 &&
    !memoLocal &&
    !toaddr.memoReplyTo;

  const requestLine: string = [toaddr.label, toaddr.message].filter(Boolean).join(" / ");

  const numbered: boolean = total > 1;

  const removeButton = !!onRemove && (
    <button
      type="button"
      className={cstyles.fieldaction}
      aria-label={`Remove recipient ${index + 1}`}
      title="Remove recipient"
      onClick={onRemove}
    >
      <FontAwesomeIcon icon={faTrashAlt} size="lg" />
    </button>
  );

  if (collapsed) {
    // One line: who, how much, whether a memo rides along. The whole line is
    // the button that unfolds it, and the remove action sits outside it so a
    // press meant for one cannot trigger the other. Red when the row would stop
    // the batch, so a problem is not hidden by being folded away.
    const rowHasProblem: boolean =
      addressIsValid !== 1 || !!amountError || !!memoError || needsAmount || needsAmountOrMemo;
    const name: string = (showZns ? znsAlias : shownContactLabel) || toaddr.label || "";
    return (
      <div className={`${cstyles.well} ${styles.recipientcompact}`}>
        <button
          type="button"
          className={styles.recipientcompactbutton}
          aria-label={`Edit recipient ${index + 1}`}
          onClick={onExpand}
        >
          <span className={cstyles.sublight}>{index + 1}</span>
          <span className={`${styles.recipientcompactaddress} ${rowHasProblem ? cstyles.red : ""}`}>
            {toLocal ? (
              <>
                {!!name && <span className={cstyles.highlight}>{name} · </span>}
                {Utils.trimToSmall(toLocal, 5)}
              </>
            ) : (
              "No address yet"
            )}
          </span>
          <span className={amountError || needsAmount || needsAmountOrMemo ? cstyles.red : undefined}>
            {currencyName} {isNaN(amountLocal) ? 0 : Utils.maxPrecisionTrimmed(amountLocal)}
          </span>
          {!!memoLocal && <FontAwesomeIcon icon={faEnvelope} title="Carries a memo" />}
        </button>
        {removeButton}
      </div>
    );
  }

  return (
    <div style={numbered ? { marginBottom: 8 } : undefined}>
      <div className={`${cstyles.well} ${cstyles.verticalflex}`}>
        <div style={{ marginBottom: 5 }} className={cstyles.flexspacebetween}>
          <div className={cstyles.horizontalflex}>
            {numbered && (
              <div className={cstyles.sublight} style={{ marginRight: 10 }}>
                {index + 1}
              </div>
            )}
            <div className={cstyles.sublight}>To </div>
            {/* What the recipient is stays here beside the label. What can be
                done about it moved into the field below, which is where the
                swap screen keeps the same three actions. */}
            <div style={{ fontWeight: 900, marginLeft: 20 }} className={cstyles.green}>
              {showZns ? `ZNS: ${znsAlias}` : shownContactLabel ? `Contact: ${shownContactLabel}` : ""}
            </div>
          </div>
          <div className={`${cstyles.sublight} ${cstyles.green}`}>
            {addressKind !== undefined && addressKind === AddressKindEnum.tex && "TEX"}
            {addressKind !== undefined && addressKind === AddressKindEnum.transparent && "Transparent"}
            {addressKind !== undefined && addressKind === AddressKindEnum.sapling && "Sapling"}
            {addressKind !== undefined && addressKind === AddressKindEnum.unified && "Unified"}
          </div>
          {/* The verdict travels with the remove action at the end of the row.
              Loose among the other items it was spread out with them and came to
              rest mid-row, reading as though it belonged to nothing. */}
          {/* 8px, plus the 8px the remove button carries as its own padding:
              16px between the two glyphs, which is what the address field below
              puts between the icons inside it. */}
          <div className={cstyles.horizontalflex} style={{ alignItems: "center", gap: 8 }}>
            <div className={cstyles.validationerror}>
              {/* With the row's other verdicts, rather than on a line of its own. */}
              {duplicateOfIndex !== undefined && (
                <span className={cstyles.yellow} style={{ marginRight: 8 }}>
                  Same address as recipient {duplicateOfIndex + 1}
                </span>
              )}
              {!nameQuery && addressIsValid === 1 && <FontAwesomeIcon icon={faCheck} className={cstyles.green} />}
              {!nameQuery && addressIsValid === -1 && <span className={cstyles.red}>Invalid Address</span>}
            </div>
            {removeButton}
          </div>
        </div>
        {/* What a payment request names and says the payment is for, on a line
            of their own so a contact's name above never hides them. */}
        {!!requestLine && (
          <div className={cstyles.highlight} style={{ marginBottom: 5 }}>
            {requestLine}
          </div>
        )}
        {/* Field and its actions share a border, so they read as one control
            rather than a box with loose buttons above it. Same glyphs, same
            order and same colour as the swap screen's address field. */}
        <div className={cstyles.fieldrow}>
          <input
            type="text"
            aria-label="Recipient address"
            placeholder="Unified | Sapling | Transparent | TEX address | name"
            className={cstyles.fieldinput}
            value={toLocal}
            readOnly={!!znsAlias}
            onChange={(e) => {
              setToLocal(e.target.value);
              updateToField(e.target.value, null, null);
            }}
          />
          {showZns && (
            <button
              type="button"
              className={cstyles.fieldaction}
              aria-label="View on zcashnames.com"
              title="View on zcashnames.com"
              onClick={() => {
                const name = encodeURIComponent(extractZnsName(znsAlias) ?? "");
                const env = serverChainName === ServerChainNameEnum.testChainName ? "&env=testnet" : "";
                shell.openExternal(`https://www.zcashnames.com/explorer?name=${name}${env}`);
              }}
            >
              <FontAwesomeIcon icon={faExternalLinkSquareAlt} size="lg" />
            </button>
          )}
          {toLocal.length > 0 && (
            <button
              type="button"
              className={cstyles.fieldaction}
              aria-label="Clear recipient"
              title="Clear recipient"
              onClick={clearToAddress}
            >
              <FontAwesomeIcon icon={faTimesCircle} size="lg" />
            </button>
          )}
          <button
            type="button"
            className={cstyles.fieldaction}
            aria-label="Scan a QR code"
            title="Scan a QR code"
            onClick={() => setScanOpen(true)}
          >
            <FontAwesomeIcon icon={faQrcode} size="lg" />
          </button>
          {zcashContacts.length > 0 && (
            <button
              type="button"
              className={cstyles.fieldaction}
              aria-label="Choose from contacts"
              title="Choose from contacts"
              onClick={() => setContactsOpen(true)}
            >
              {/* The icon the sidebar gives the Address Book, so the button
                  reads as the place it opens rather than as a list. */}
              <FontAwesomeIcon icon={faAddressBook} size="lg" />
            </button>
          )}
          {canSave && (
            <button
              type="button"
              className={cstyles.fieldaction}
              aria-label="Save as contact"
              title="Save as contact"
              onClick={() => setSaveContactOpen(true)}
            >
              <FontAwesomeIcon icon={faUserPlus} size="lg" />
            </button>
          )}
        </div>

        {lookup.kind !== "none" && (
          <NameResult
            lookup={lookup}
            contact={
              lookup.kind === "found"
                ? zcashContacts.find((ab: AddressBookEntryClass) => ab.address === lookup.address)?.label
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
            onScanned={(text) => updateToField(text, null, null)}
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
            modalIsOpen={contactsOpen}
            closeModal={() => setContactsOpen(false)}
            onSelect={(address) => {
              // Straight into the field, so the same validation, ZNS check and
              // contact badge run as if it had been typed.
              setToLocal(address);
              updateToField(address, null, null);
            }}
          />
        )}

        <Spacer />

        {/* The fee used to sit beside the amount. It is the transaction's, not
            this recipient's, so it moved under the recipients with the total. */}
        <div className={cstyles.verticalflex}>
          <div style={{ marginBottom: 5 }} className={cstyles.flexspacebetween}>
            <div className={cstyles.sublight}>Amount</div>
            <div className={cstyles.validationerror}>
              {amountError ? (
                <span className={cstyles.red}>{amountError}</span>
              ) : needsAmount ? (
                <span className={cstyles.yellow}>Transparent addresses need an amount</span>
              ) : needsAmountOrMemo ? (
                <span className={cstyles.yellow}>Add an amount or a memo</span>
              ) : usdAmount.usdMode ? (
                // Typed in dollars: the line that showed the dollars shows the
                // ZEC they come to, which is what is sent.
                <span>
                  ≈ {currencyName} {isNaN(amountLocal) ? 0 : Utils.maxPrecisionTrimmed(amountLocal)}
                </span>
              ) : currencyName === "ZEC" ? (
                <span>{usdValue}</span>
              ) : null}
            </div>
          </div>
          <div className={cstyles.fieldrow}>
            <input
              type="number"
              aria-label="Amount"
              step="any"
              className={cstyles.fieldamount}
              value={usdAmount.inputValue}
              onChange={(e) => usdAmount.onInputChange(e.target.value)}
            />
            {currencyName === "ZEC" && (
              <AmountCurrencyToggle amount={usdAmount} currencyName={currencyName} fiatCurrency={fiat.currency} />
            )}
            <button
              type="button"
              aria-label="Set maximum amount"
              style={{ background: "none", border: "none", padding: "0 10px 0 0", cursor: "pointer" }}
              onClick={() => setMaxAmount(maxAmount)}
            >
              <img className={styles.toaddrbutton} src={ArrowUpLight} alt="" />
            </button>
          </div>
        </div>

        <Spacer />

        {isMemoDisabled && <div className={cstyles.sublight}>Memos only for Unified or Sapling addresses</div>}

        {!isMemoDisabled && (
          <div className={cstyles.verticalflex}>
            <div style={{ marginBottom: 5 }} className={cstyles.flexspacebetween}>
              <div className={cstyles.sublight}>Memo</div>
              <div className={cstyles.validationerror}>
                {memoError ? (
                  <span className={cstyles.red}>{memoError + ". " + (memoLocal + toaddr.memoReplyTo).length}</span>
                ) : (
                  <span>{(memoLocal + toaddr.memoReplyTo).length}</span>
                )}
              </div>
            </div>
            <div className={cstyles.fieldrowmulti}>
              <TextareaAutosize
                aria-label="Memo"
                className={cstyles.fieldtextarea}
                value={memoLocal}
                disabled={isMemoDisabled}
                onChange={(e) => {
                  setMemoLocal(e.target.value);
                  updateToField(null, null, e.target.value);
                }}
                minRows={2}
                maxRows={5}
              />
            </div>
            {toaddr.memoReplyTo && (
              <div className={`${cstyles.fieldrowmulti} ${cstyles.margintopsmall}`}>
                <TextareaAutosize
                  aria-label="Reply-to address"
                  className={cstyles.fieldtextarea}
                  value={toaddr.memoReplyTo}
                  disabled={true}
                  minRows={2}
                  maxRows={5}
                />
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

export default ToAddrBox;
