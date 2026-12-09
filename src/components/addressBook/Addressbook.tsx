import React, { useContext, useEffect, useMemo, useState } from "react";
import { Accordion } from "react-accessible-accordion";
import styles from "./Addressbook.module.css";
import cstyles from "../common/Common.module.css";
import { AddressBookEntryClass, AddressKindEnum, ServerChainNameEnum, ZEC_SWAP_CHAIN } from "../appstate";
import ScrollPaneTop from "../scrollPane/ScrollPane";
import { usePaneOffset } from "../scrollPane/usePaneOffset";
import ChainPicker from "../common/ChainPicker";
import { ChainBadge } from "../common/ChainBadge";
import Utils from "../../utils/utils";
import AddressBookItem from "./components/AddressbookItem";
import { ContextApp } from "../../context/ContextAppState";
import { isSameZnsAlias, isZnsAlias, resolveZnsAlias } from "../../utils/zns";
import {
  canonicalChainAddress,
  chainFromPaymentUri,
  nearAccountNeedsConfirm,
  extractPlainAddress,
  possibleChainsForAddress,
  validateAddressForChain,
} from "../../swap";
import { useSwapService } from "../../context/ContextSwapService";
import { chainDisplayName } from "../swap/chainDisplayName";
import ScanQrModal from "../common/ScanQrModal";
import { filterContacts } from "../../utils/contactSearch";
import { parseZcashURITargets } from "../../utils/uris";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { useSwapAddresses } from "../swap/useSwapAddresses";
import { faQrcode } from "@fortawesome/free-solid-svg-icons";

/** The refusal for an address on chains that do not swap with ZEC, naming them. */
const unswappableMessage = (chains: string[]): string => {
  const names = Array.from(new Set(chains.map((chain) => chainDisplayName(chain) || chain)));
  return `That is a ${names.join(" / ")} address. Zingo cannot swap it with ZEC, so it cannot be saved as a contact.`;
};

type AddressBookProps = {
  addAddressBookEntry: (
    label: string,
    address: string,
    chain: ServerChainNameEnum,
    swapChain?: string,
    znsAlias?: string,
  ) => void;
  removeAddressBookEntry: (label: string) => void;
};

const AddressBook: React.FC<AddressBookProps> = (props) => {
  const context = useContext(ContextApp);
  const { addressBook, currentWallet, openConfirmModal, addressesUnified, addressesTransparent } = context;
  // A contact on an address of the open wallet is listed in the other wallets only.
  const ownAddresses = useMemo(
    () => new Set([...addressesUnified, ...addressesTransparent].map((a) => a.encoded_address)),
    [addressesUnified, addressesTransparent],
  );

  const [currentLabel, setCurrentLabel] = useState<string>("");
  const [currentAddress, setCurrentAddress] = useState<string>("");
  const [addButtonEnabled, setAddButtonEnabled] = useState<boolean>(false);
  const [labelError, setLabelError] = useState<string | null>(null);
  const [addressError, setAddressError] = useState<string | null>(null);
  const [addressKind, setAddressKind] = useState<AddressKindEnum | undefined>(undefined);
  const [isZns, setIsZns] = useState<boolean>(false);
  // The name the address in the field was resolved from, while it is still
  // that address: the contact keeps it, to follow the name later.
  const [resolvedAlias, setResolvedAlias] = useState<{ alias: string; address: string } | null>(null);
  const [showAllNetworks, setShowAllNetworks] = useState<boolean>(false);
  const [addressBookSorted, setAddressBookSorted] = useState<AddressBookEntryClass[]>([]);
  // The asset chain the address belongs to. Narrowed from the address itself
  // rather than asked for blind: an address is already evidence of its own
  // chain, and a list of every chain SwapKit routes would be a worse question
  // than no question. Same approach the mobile wallet takes.
  const [swapChain, setSwapChain] = useState<string>(ZEC_SWAP_CHAIN);
  const [possibleChains, setPossibleChains] = useState<string[]>([ZEC_SWAP_CHAIN]);

  const currentChain: ServerChainNameEnum = currentWallet
    ? currentWallet.chain_name
    : ServerChainNameEnum.mainChainName;

  // The chains that swap with ZEC in either direction, from SwapKit's live
  // lists. Null until they arrive or if they cannot be fetched, and then no
  // chain is judged: better than refusing every one.
  const swapService = useSwapService();
  const [routableChains, setRoutableChains] = useState<Set<string> | null>(null);
  useEffect(() => {
    let cancelled = false;
    swapService
      ?.routableChains()
      .then((chains) => {
        if (!cancelled) setRoutableChains(chains);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [swapService]);
  const swappableWithZec = (chains: string[]): string[] =>
    routableChains ? chains.filter((chain) => chain === ZEC_SWAP_CHAIN || routableChains.has(chain)) : chains;
  // Chains the typed or scanned address belongs to, when none swaps with ZEC.
  const [unswappableChains, setUnswappableChains] = useState<string[]>([]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const { _labelError } = validateLabel(currentLabel);
      const { _addressError, _addressKind, _isZns, _resolvedAddress } = await validateAddress(currentAddress);
      if (cancelled) return;
      // A ZNS alias is filed under the address it resolves to, which is what
      // History matches a transaction against, so that address replaces it
      // in the field; the alias is proposed as the label, to keep or change.
      if (_isZns && !_addressError && _resolvedAddress) {
        const alias = currentAddress.trim().toLowerCase();
        if (currentLabel === "") setCurrentLabel(alias);
        setResolvedAlias({ alias, address: _resolvedAddress });
        setCurrentAddress(_resolvedAddress);
        return;
      }
      setLabelError(_labelError);
      setAddressError(_addressError);
      setAddressKind(_addressKind);
      setIsZns(_isZns);
      setAddButtonEnabled(!_labelError && !_addressError && currentLabel !== "" && currentAddress !== "");
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentLabel, currentAddress, swapChain]);

  // Which chains this address could belong to, recomputed as it is typed. The
  // delay keeps a half-typed address from being probed on every keystroke; the
  // cleanup means only the last one lands.
  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(async () => {
      const chains = await possibleChainsForAddress(currentAddress, currentChain);
      if (cancelled) return;
      // A contact is for sending ZEC or swapping with it: a chain SwapKit does
      // not route against ZEC is not offered, and an address only such chains
      // accept is refused by name rather than as an unreadable one.
      const routable = swappableWithZec(chains);
      setUnswappableChains(chains.length > 0 && routable.length === 0 ? chains : []);
      setPossibleChains(routable.length > 0 ? routable : [ZEC_SWAP_CHAIN]);
      // An address that cannot be the chain currently selected moves the
      // selection rather than leaving a contradiction on screen.
      if (routable.length > 0 && !routable.includes(swapChain)) setSwapChain(routable[0]);
    }, 350);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentAddress, currentChain, routableChains]);

  // The network filter is about Zcash networks, so it only has authority over
  // Zcash contacts. A Bitcoin address has no mainnet/testnet of ours to belong
  // to, and hiding it whenever the wallet is on testnet would lose it for no
  // reason — it is exactly as swappable either way.
  // A swap's own address is reserved for that swap and used once: not a contact.
  const swapAddresses = useSwapAddresses();
  useEffect(() => {
    const contacts = addressBook.filter((e) => !e.own && !swapAddresses.has(e.address) && !ownAddresses.has(e.address));
    const visible = showAllNetworks
      ? contacts
      : contacts.filter((e) => (e.swapChain ?? ZEC_SWAP_CHAIN) !== ZEC_SWAP_CHAIN || e.chain === currentChain);
    setAddressBookSorted([...visible].sort((a, b) => a.label.localeCompare(b.label)));
  }, [addressBook, showAllNetworks, currentChain, swapAddresses, ownAddresses]);

  // Whether the list under the titles has anything in it. The titles are
  // drawn only when it does; the filter above them always is.
  const hasVisibleContacts: boolean = !!addressBookSorted && addressBookSorted.length > 0;

  // A long book is searched by any part of a name or an address.
  const [contactQuery, setContactQuery] = useState<string>("");
  const contactsShown: AddressBookEntryClass[] = filterContacts(addressBookSorted, contactQuery);

  const updateLabel = (_currentLabel: string) => {
    setCurrentLabel(_currentLabel);
  };

  // A pasted payment URI (`bitcoin:…`, `ethereum:…`, and Zcash's own) is
  // unwrapped down to the bare address; anything else passes through. Without
  // this a perfectly good pasted URI would fail validation for the scheme
  // wrapped around it.
  // Scanning fills only the address: a contact is an address and a name, and
  // nothing a payment request carries (amount, memo, its own label) belongs to
  // either. A Zcash request naming several recipients gives its first, and
  // says so. A code for any other asset gives its address, and when its URI
  // names the chain for certain (`bitcoin:`, EIP-681's chain id) that chain is
  // chosen; a bare address leaves the choice to the detection as typed.
  const [scanOpen, setScanOpen] = useState<boolean>(false);
  const [scanNotice, setScanNotice] = useState<string>("");
  const takeScannedAddress = async (text: string) => {
    setScanNotice("");
    const parsed = await parseZcashURITargets(text, currentChain);
    if (Array.isArray(parsed)) {
      setSwapChain(ZEC_SWAP_CHAIN);
      setCurrentAddress(parsed.find((target) => !!target.address)?.address ?? "");
      if (parsed.length > 1) {
        setScanNotice(`That request names ${parsed.length} recipients; only the first address was taken.`);
      }
      return;
    }
    if (!parsed.toLowerCase().startsWith("error")) {
      setSwapChain(ZEC_SWAP_CHAIN);
      setCurrentAddress(parsed);
      return;
    }
    const address = extractPlainAddress(text);
    const named = chainFromPaymentUri(text);
    if (
      named &&
      swappableWithZec([named]).length > 0 &&
      (await validateAddressForChain(named, address, currentChain))
    ) {
      setSwapChain(named);
    }
    setCurrentAddress(address);
  };

  const updateAddress = (_currentAddress: string) => {
    setScanNotice("");
    setCurrentAddress(extractPlainAddress(_currentAddress).replace(/\s+/g, ""));
  };

  const addButtonClicked = () => {
    const { addAddressBookEntry } = props;

    // The two chains answer different questions. `swapChain` is which asset
    // the address belongs to. `chain` is which Zcash network the entry lives
    // in — a real distinction for a ZEC contact, and none at all for a Bitcoin
    // one, which has no network of ours to belong to. Non-ZEC entries are
    // therefore filed under mainnet: swaps only happen there, so saving one
    // while the wallet sits on testnet would tag it with a network that has
    // nothing to do with it.
    const entryChain = swapChain === ZEC_SWAP_CHAIN ? currentChain : ServerChainNameEnum.mainChainName;
    const commit = () => {
      addAddressBookEntry(
        currentLabel,
        canonicalChainAddress(swapChain, currentAddress.replace(/ /g, "")),
        entryChain,
        swapChain,
        resolvedAlias && resolvedAlias.address === currentAddress ? resolvedAlias.alias : undefined,
      );
      clearFields();
    };

    // A Zcash address was parsed, so its chain is known rather than guessed.
    if (swapChain === ZEC_SWAP_CHAIN) {
      commit();
      return;
    }

    // Everything else is recognised by shape, and shapes are shared: every EVM
    // chain uses the same 0x form, and several UTXO chains the same bech32 one.
    // So the chain here can be a plausible guess rather than a fact, and a
    // contact filed under the wrong one becomes a swap sent to the wrong
    // network. Showing what was detected is the last chance to catch that.
    openConfirmModal(
      "Add contact",
      (swapChain === "NEAR" && nearAccountNeedsConfirm(currentAddress)
        ? "This is a valid NEAR account name, but addresses from other chains can look like one too, and NEAR does not refuse them. "
        : `Addresses on other chains are recognised by their shape, and some chains share a shape. `) +
        `Confirm this is a ${chainDisplayName(swapChain) || swapChain} address: ${currentAddress}`,
      commit,
    );
  };

  // Tags of this wallet never block a contact on the same label or address.
  const savedContacts = addressBook.filter((e) => !e.own);
  const duplicateError = (dup: AddressBookEntryClass | undefined): string | null =>
    !dup
      ? null
      : ownAddresses.has(dup.address)
        ? `Already the contact ${dup.label}, listed in your other wallets`
        : "Duplicate Address";

  const validateLabel = (_currentLabel: string) => {
    let _labelError: string | null = savedContacts.find((i: AddressBookEntryClass) => i.label === _currentLabel)
      ? "Duplicate Label"
      : null;
    _labelError = _currentLabel.length > 20 ? "Label is too long" : _labelError;

    return { _labelError };
  };

  const validateAddress = async (_currentAddress: string) => {
    const chain = currentWallet ? currentWallet.chain_name : ServerChainNameEnum.mainChainName;

    // Branch 0: a non-ZEC contact. Its address is checked against its own
    // chain's rules — a Bitcoin address put through the Zcash parser would be
    // refused for not being something it was never meant to be. ZNS and the
    // Zcash address kinds below are Zcash-only concepts, so they are skipped.
    if (swapChain !== ZEC_SWAP_CHAIN) {
      if (_currentAddress === "") {
        return { _addressError: null, _addressKind: undefined, _isZns: false };
      }
      const valid = await validateAddressForChain(swapChain, _currentAddress, chain);
      if (!valid) {
        return {
          _addressError: `Not a valid ${chainDisplayName(swapChain) || swapChain} address`,
          _addressKind: undefined,
          _isZns: false,
        };
      }
      const canonical = canonicalChainAddress(swapChain, _currentAddress);
      const dup = savedContacts.find((i: AddressBookEntryClass) => i.address === canonical);
      return { _addressError: duplicateError(dup), _addressKind: undefined, _isZns: false };
    }

    // Branch A: ZNS alias like "alice.zcash" — accept iff it resolves on the
    // current network. The field then takes the address it resolves to (see
    // the effect above), so a contact holding that address is a duplicate too.
    if (isZnsAlias(_currentAddress)) {
      const result = await resolveZnsAlias(_currentAddress, chain);
      if (!result.ok) {
        const error =
          result.reason === "not-found"
            ? "ZNS name not found"
            : result.reason === "network"
              ? "ZNS lookup failed"
              : result.reason === "unsupported-chain"
                ? "ZNS is not available on this network"
                : "Invalid ZNS alias";
        return { _addressError: error, _addressKind: undefined, _isZns: false };
      }
      // By the name, not the text: the same registration reached through the
      // other suffix is the same contact.
      const dup = savedContacts.find(
        (i: AddressBookEntryClass) =>
          isSameZnsAlias(i.znsAlias ?? i.address, _currentAddress) ||
          (i.address === result.address && i.chain === chain),
      );
      return {
        _addressError: duplicateError(dup),
        _addressKind: undefined,
        _isZns: true,
        _resolvedAddress: result.address,
      };
    }

    // Branch B: plain Zcash address — validate format against current network.
    const _addressKind: AddressKindEnum | undefined = await Utils.getAddressKind(_currentAddress, chain);
    let _addressError: string | null = _currentAddress === "" || _addressKind !== undefined ? null : "Invalid Address";
    if (!_addressError) {
      _addressError = duplicateError(savedContacts.find((i: AddressBookEntryClass) => i.address === _currentAddress));
    }

    return { _addressError, _addressKind, _isZns: false };
  };

  // Measured rather than assumed: without it the pane ran past the bottom of
  // the window and the last contact could not be scrolled to.
  const { paneRef, paneOffset } = usePaneOffset(327);

  const [chainPickerOpen, setChainPickerOpen] = useState<boolean>(false);

  const clearFields = () => {
    setCurrentLabel("");
    setCurrentAddress("");
    setAddButtonEnabled(false);
    setLabelError(null);
    setAddressError(null);
    setAddressKind(undefined);
    setIsZns(false);
    setResolvedAlias(null);
    setSwapChain(ZEC_SWAP_CHAIN);
    setPossibleChains([ZEC_SWAP_CHAIN]);
  };

  return (
    <div>
      {chainPickerOpen && (
        <ChainPicker
          chains={possibleChains}
          selected={swapChain}
          modalIsOpen={chainPickerOpen}
          closeModal={() => setChainPickerOpen(false)}
          onSelect={setSwapChain}
        />
      )}

      <div className={`${cstyles.xlarge} ${cstyles.screentitle} ${cstyles.center}`}>Address Book</div>

      <div className={styles.addressbookcontainer}>
        {/* The address goes first because it is what the entry is, and because
            it decides what the chain selector below can offer. The name and the
            chain describe it and share the line under it — stacked one per row
            with a large gap between each, this form took most of the screen and
            left the list it belongs to a strip at the bottom. */}
        <div className={`${cstyles.well} ${cstyles.center}`}>
          <div className={cstyles.flexspacebetween}>
            <div>Address</div>
            <div className={`${cstyles.sublight} ${cstyles.green}`}>
              {isZns && "ZNS"}
              {!isZns && addressKind === AddressKindEnum.tex && "TEX"}
              {!isZns && addressKind === AddressKindEnum.transparent && "Transparent"}
              {!isZns && addressKind === AddressKindEnum.sapling && "Sapling"}
              {!isZns && addressKind === AddressKindEnum.unified && "Unified"}
            </div>
            <div className={cstyles.validationerror}>
              {/* An empty field has no error, which is not the same as being
                  right — the tick used to greet an untouched form claiming
                  both fields were good before anything was typed. Nothing is
                  shown until there is something to judge. */}
              {unswappableChains.length > 0 ? (
                <span className={cstyles.red}>{unswappableMessage(unswappableChains)}</span>
              ) : (
                !!addressError && <span className={cstyles.red}>{addressError}</span>
              )}
              {!addressError && unswappableChains.length === 0 && currentAddress !== "" && (
                <i className={`${cstyles.green} ${"fas"} ${"fa-check"}`} data-testid="address-valid" />
              )}
            </div>
          </div>
          <div className={`${cstyles.fieldrow} ${cstyles.margintopsmall}`}>
            <input
              type="text"
              aria-label="Address"
              className={cstyles.fieldinput}
              placeholder="Unified | Sapling | Transparent | TEX | name.zcash/.zec | any swappable asset"
              value={currentAddress}
              onChange={(e) => updateAddress(e.target.value)}
            />
            <button
              type="button"
              className={cstyles.fieldaction}
              aria-label="Scan a QR code"
              title="Scan a QR code"
              onClick={() => setScanOpen(true)}
            >
              <FontAwesomeIcon icon={faQrcode} size="lg" />
            </button>
          </div>
          {!!scanNotice && (
            <div className={`${cstyles.yellow} ${cstyles.small} ${cstyles.padtopsmall}`} style={{ textAlign: "left" }}>
              {scanNotice}
            </div>
          )}
          {scanOpen && (
            <ScanQrModal
              modalIsOpen={scanOpen}
              closeModal={() => setScanOpen(false)}
              onScanned={(text) => void takeScannedAddress(text)}
              // Any asset a contact can hold: a Zcash address or request, or an
              // address (bare or in its chain's payment URI) that one of the
              // other chains accepts. Anything else is refused in the dialog.
              validate={async (text) => {
                const parsed = await parseZcashURITargets(text, currentChain);
                if (typeof parsed !== "string" || !parsed.toLowerCase().startsWith("error")) return null;
                const chains = await possibleChainsForAddress(extractPlainAddress(text), currentChain);
                if (swappableWithZec(chains).length > 0) return null;
                return chains.length > 0
                  ? unswappableMessage(chains)
                  : "That QR code does not carry an address this wallet can save.";
              }}
            />
          )}

          <div className={cstyles.horizontalflex} style={{ gap: 16, marginTop: 12, alignItems: "flex-start" }}>
            <div style={{ flex: 2, minWidth: 0 }}>
              <div className={cstyles.flexspacebetween}>
                <div>Label</div>
                <div className={cstyles.validationerror}>
                  {!!labelError && <span className={cstyles.red}>{labelError}</span>}
                  {!labelError && currentLabel !== "" && (
                    <i className={`${cstyles.green} ${"fas"} ${"fa-check"}`} data-testid="label-valid" />
                  )}
                </div>
              </div>
              <div className={`${cstyles.fieldrow} ${cstyles.margintopsmall}`}>
                <input
                  type="text"
                  aria-label="Label"
                  className={cstyles.fieldinput}
                  value={currentLabel}
                  onChange={(e) => updateLabel(e.target.value)}
                />
              </div>
            </div>

            {/* Always here, defaulting to Zcash, and always changeable. Which
                chain a contact is filed under decides where a swap to it is
                sent — the Add button already stops to confirm it — so it is a
                field the user fills in, not a conclusion the form reaches and
                shows only when it feels uncertain.

                The address narrows what it can be set to: an address is
                evidence of its own chain, so once one is typed the list is the
                chains that could hold it, and the selection moves to one of
                them. With the field empty every chain is offered. */}
            <div style={{ flex: 1, minWidth: 0 }}>
              <div>Chain</div>
              {/* A button rather than a select. The chain is recognised by
                    its badge before it is read, which a native select has
                    nowhere to put — and it rendered as whatever the platform
                    decided, next to two fields that did not. */}
              <button
                type="button"
                aria-label="Chain"
                className={`${cstyles.fieldrow} ${cstyles.margintopsmall}`}
                // `color: inherit` because a button does not inherit it:
                // without it everything in here that does not set its own takes
                // the platform's default button text, which on this dark field
                // is the colour of the field itself.
                style={{ width: "100%", cursor: "pointer", textAlign: "left", color: "inherit" }}
                onClick={() => setChainPickerOpen(true)}
              >
                {/* The badge says which chain without being read, and the
                      caret says the field is a choice rather than something
                      the form worked out and is telling you. */}
                <span style={{ display: "flex", paddingLeft: 12 }}>
                  <ChainBadge chain={swapChain} size={20} />
                </span>
                <div className={cstyles.fieldinput}>{chainDisplayName(swapChain) || swapChain}</div>
                {/* The same triangle a real select draws, and the same one the
                      swap screen's asset chip carries: they all mark that this
                      opens. No colour of its own — the caret takes the field's,
                      which is what `color: inherit` on the button above is
                      for. The margin is the padding the icon used to carry. */}
                <span className={cstyles.selectcaret} data-testid="chain-caret" style={{ marginRight: 18 }} />
              </button>
            </div>
          </div>
        </div>

        <div className={cstyles.center} style={{ marginTop: 16 }}>
          <button
            type="button"
            className={cstyles.primarybutton}
            disabled={!addButtonEnabled}
            onClick={addButtonClicked}
          >
            Add
          </button>
          <button type="button" className={cstyles.primarybutton} onClick={clearFields}>
            Clear
          </button>
        </div>

        {/* One row where there were two. The filter used to sit on a line of
            its own above the column titles, and that line cost the list its
            height on every visit — while the titles' negative top margin
            reached up into it and swallowed the clicks, which a stacking
            context had to be added to stop. Between the two titles it shares
            their baseline, the overlap is gone and so is the collision, and
            the list gets the row back.

            The row is drawn whether or not anything is listed. The filter is
            most worth reaching precisely when the current network shows
            nothing: that is when the contacts it reveals are all on the other
            one. With no titles to sit between, it takes the middle itself. */}
        <div
          className={`${cstyles.flexspacebetween} ${cstyles.xlarge} ${cstyles.marginnegativetitle}`}
          // `marginnegativetitle` pulls -20px at both ends, which suited a row
          // of bare titles and does not suit this one. At the top the checkbox
          // is taller than a title and the pull put it under the Add and Clear
          // buttons. At the bottom -20 against the 15 its children carry left
          // the row five pixels inside the list, so the search field sat on the
          // first contact; -10 leaves five between them instead.
          style={{
            marginTop: 8,
            marginBottom: -10,
            ...(hasVisibleContacts ? undefined : { justifyContent: "center" }),
          }}
        >
          {hasVisibleContacts && <div style={{ marginLeft: 40, marginBottom: 15 }}>Label</div>}
          <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 15 }}>
            {hasVisibleContacts && (
              <div className={cstyles.fieldrow} style={{ width: 240 }}>
                <input
                  type="search"
                  aria-label="Search contacts"
                  className={cstyles.fieldinput}
                  style={{ fontSize: 14 }}
                  value={contactQuery}
                  onChange={(e) => setContactQuery(e.target.value)}
                  placeholder="Search by name or address"
                />
              </div>
            )}
            <input
              type="checkbox"
              aria-label="Show contacts from all networks"
              checked={showAllNetworks}
              onChange={(e) => setShowAllNetworks(e.target.checked)}
              style={{
                width: 18,
                height: 18,
                cursor: "pointer",
                accentColor: "var(--color-primary)",
              }}
            />
            <span className={cstyles.small}>Show contacts from all networks</span>
          </div>
          {hasVisibleContacts && <div style={{ marginRight: 100, marginBottom: 15 }}>Address</div>}
        </div>

        {/* The form above this is not a fixed height: each field's validation
            line appears and disappears, the chain select exists only for an
            address that could belong to more than one, and the column header
            only while there is something under it. */}
        <div ref={paneRef}>
          <ScrollPaneTop offsetHeight={paneOffset}>
            <div className={styles.addressbooklist}>
              {hasVisibleContacts && contactsShown.length === 0 && (
                <div className={`${cstyles.center} ${cstyles.sublight} ${cstyles.margintoplarge}`}>
                  No contacts match that.
                </div>
              )}
              {contactsShown.length > 0 && (
                <Accordion>
                  {contactsShown.map((item: AddressBookEntryClass) => (
                    <AddressBookItem
                      key={item.label}
                      item={item}
                      removeAddressBookEntry={props.removeAddressBookEntry}
                      showChain={showAllNetworks}
                    />
                  ))}
                </Accordion>
              )}
            </div>
          </ScrollPaneTop>
        </div>
      </div>
    </div>
  );
};

export default AddressBook;
