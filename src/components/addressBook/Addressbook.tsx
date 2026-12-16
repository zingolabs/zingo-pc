import React, { useContext, useEffect, useMemo, useState } from "react";
import { BookUserIcon, QrCodeIcon, SearchXIcon } from "lucide-react";
import styles from "./Addressbook.module.css";
import { AddressBookEntryClass, AddressKindEnum, ServerChainNameEnum, ZEC_SWAP_CHAIN } from "../appstate";
import Utils from "../../utils/utils";
import { ContextApp } from "../../context/ContextAppState";
import { useI18n } from "../../i18n/i18n";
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
import { matchesAllWords } from "../../utils/textSearch";
import { parseZcashURITargets } from "../../utils/uris";
import { useSwapAddresses } from "../swap/useSwapAddresses";
import Screen from "../ui/Screen";
import { Card } from "../ui/Card";
import SearchField from "../ui/SearchField";
import Segmented from "../ui/Segmented";
import { Switch } from "../ui/Choice";
import TextField from "../ui/TextField";
import Select from "../ui/Select";
import Button from "../ui/Button";
import IconButton from "../ui/IconButton";
import { Badge } from "../ui/Badge";
import AlertBanner from "../ui/AlertBanner";
import { EmptyState } from "../ui/EmptyState";
import { Modal } from "../ui/Modal";
import ContactRow from "./components/ContactRow";
import ContactQrModal from "./components/ContactQrModal";
import { zcashAddressType } from "./contactKind";

type Filter = "all" | "zcash" | "swap";

type AddressBookProps = {
  addAddressBookEntry: (
    label: string,
    address: string,
    chain: ServerChainNameEnum,
    swapChain?: string,
    znsAlias?: string,
  ) => void;
  /** Rewrites the contact saved as `oldLabel`. */
  editAddressBookEntry: (
    oldLabel: string,
    label: string,
    address: string,
    chain: ServerChainNameEnum,
    swapChain?: string,
    znsAlias?: string,
  ) => void;
  removeAddressBookEntry: (label: string) => void;
};

const KIND_KEY: Partial<Record<AddressKindEnum, string>> = {
  [AddressKindEnum.unified]: "addressbook.type-unified",
  [AddressKindEnum.sapling]: "addressbook.type-sapling",
  [AddressKindEnum.transparent]: "addressbook.type-transparent",
  [AddressKindEnum.tex]: "addressbook.type-tex",
};

const AddressBook: React.FC<AddressBookProps> = ({
  addAddressBookEntry,
  editAddressBookEntry,
  removeAddressBookEntry,
}) => {
  const { t } = useI18n();
  const { addressBook, currentWallet, openConfirmModal, addressesUnified, addressesTransparent } =
    useContext(ContextApp);
  // A contact on an address of the open wallet is listed in the other wallets only.
  const ownAddresses = useMemo(
    () => new Set([...addressesUnified, ...addressesTransparent].map((a) => a.encoded_address)),
    [addressesUnified, addressesTransparent],
  );

  /** The refusal for an address on chains that do not swap with ZEC, naming them. */
  const unswappableMessage = (chains: string[]): string =>
    t("addressbook.unswappable", {
      chains: Array.from(new Set(chains.map((chain) => chainDisplayName(chain) || chain))).join(" / "),
    });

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
  // The contact being edited, or null while the form adds one.
  const [editing, setEditing] = useState<AddressBookEntryClass | null>(null);
  // The asset chain the address belongs to, narrowed from the address itself.
  const [swapChain, setSwapChain] = useState<string>(ZEC_SWAP_CHAIN);
  const [possibleChains, setPossibleChains] = useState<string[]>([ZEC_SWAP_CHAIN]);

  const [query, setQuery] = useState<string>("");
  const [filter, setFilter] = useState<Filter>("all");
  const [showAllNetworks, setShowAllNetworks] = useState<boolean>(false);
  const [qrFor, setQrFor] = useState<AddressBookEntryClass | null>(null);
  const [deleting, setDeleting] = useState<AddressBookEntryClass | null>(null);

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

  // The contacts the form is checked against: all of them but the one edited.
  // Tags of this wallet never block a contact on the same label or address.
  const others: AddressBookEntryClass[] = addressBook.filter(
    (entry) => !entry.own && (!editing || entry.label !== editing.label),
  );

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const _labelError = validateLabel(currentLabel);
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
      setAddButtonEnabled(!_labelError && !_addressError && currentLabel.trim() !== "" && currentAddress !== "");
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentLabel, currentAddress, swapChain, editing]);

  // Which chains this address could belong to, recomputed as it is typed. The
  // delay keeps a half-typed address from being probed on every keystroke.
  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(async () => {
      const chains = await possibleChainsForAddress(currentAddress, currentChain);
      if (cancelled) return;
      // A chain SwapKit does not route against ZEC is not offered, and an
      // address only such chains accept is refused by name.
      const routable = swappableWithZec(chains);
      setUnswappableChains(chains.length > 0 && routable.length === 0 ? chains : []);
      setPossibleChains(routable.length > 0 ? routable : [ZEC_SWAP_CHAIN]);
      // An address that cannot be the chain selected moves the selection.
      if (routable.length > 0 && !routable.includes(swapChain)) setSwapChain(routable[0]);
    }, 350);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentAddress, currentChain, routableChains]);

  // The network switch is about Zcash networks, so it only has authority over
  // Zcash contacts: a Bitcoin address has no network of ours to belong to.
  // A swap's own address is reserved for that swap and used once: not a contact.
  const swapAddresses = useSwapAddresses();
  const contactsShown: AddressBookEntryClass[] = useMemo(
    () =>
      addressBook
        .filter((entry) => !entry.own && !swapAddresses.has(entry.address) && !ownAddresses.has(entry.address))
        .filter((entry) => {
          const isZec = (entry.swapChain ?? ZEC_SWAP_CHAIN) === ZEC_SWAP_CHAIN;
          if (!showAllNetworks && isZec && entry.chain !== currentChain) return false;
          if (filter === "zcash" && !isZec) return false;
          if (filter === "swap" && isZec) return false;
          const chain = entry.swapChain ?? ZEC_SWAP_CHAIN;
          return matchesAllWords(
            [entry.label, entry.address, entry.znsAlias ?? "", chain, chainDisplayName(chain)].join(" "),
            query,
          );
        })
        .sort((a, b) => a.label.localeCompare(b.label)),
    [addressBook, swapAddresses, ownAddresses, showAllNetworks, currentChain, filter, query],
  );

  // Scanning fills only the address: nothing a payment request carries
  // (amount, memo, its own label) belongs to a contact. A Zcash request naming
  // several recipients gives its first, and says so. A code for another asset
  // gives its address, and its chain when the URI names it for certain.
  const [scanOpen, setScanOpen] = useState<boolean>(false);
  const [scanNotice, setScanNotice] = useState<string>("");
  const takeScannedAddress = async (text: string) => {
    setScanNotice("");
    const parsed = await parseZcashURITargets(text, currentChain);
    if (Array.isArray(parsed)) {
      setSwapChain(ZEC_SWAP_CHAIN);
      setCurrentAddress(parsed.find((target) => !!target.address)?.address ?? "");
      if (parsed.length > 1) setScanNotice(t("addressbook.scan-several", { n: parsed.length }));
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

  // A pasted payment URI (`bitcoin:…`, `zcash:…`) is unwrapped to its address.
  const updateAddress = (value: string) => {
    setScanNotice("");
    setCurrentAddress(extractPlainAddress(value).replace(/\s+/g, ""));
  };

  const clearFields = () => {
    setEditing(null);
    setCurrentLabel("");
    setCurrentAddress("");
    setAddButtonEnabled(false);
    setLabelError(null);
    setAddressError(null);
    setAddressKind(undefined);
    setIsZns(false);
    setResolvedAlias(null);
    setScanNotice("");
    setSwapChain(ZEC_SWAP_CHAIN);
    setPossibleChains([ZEC_SWAP_CHAIN]);
  };

  const startEdit = (entry: AddressBookEntryClass) => {
    clearFields();
    setEditing(entry);
    setCurrentLabel(entry.label);
    setCurrentAddress(entry.address);
    setSwapChain(entry.swapChain ?? ZEC_SWAP_CHAIN);
    if (entry.znsAlias) setResolvedAlias({ alias: entry.znsAlias, address: entry.address });
  };

  const saveClicked = () => {
    // `swapChain` is which asset the address belongs to; `chain` is which
    // Zcash network the entry lives in. A non-ZEC contact has no network of
    // ours, and swaps only happen on mainnet, so it is filed there.
    const entryChain = swapChain === ZEC_SWAP_CHAIN ? currentChain : ServerChainNameEnum.mainChainName;
    const label = currentLabel.trim();
    const address = canonicalChainAddress(swapChain, currentAddress.replace(/ /g, ""));
    const alias = resolvedAlias && resolvedAlias.address === currentAddress ? resolvedAlias.alias : undefined;
    const commit = () => {
      if (editing) editAddressBookEntry(editing.label, label, address, entryChain, swapChain, alias);
      else addAddressBookEntry(label, address, entryChain, swapChain, alias);
      clearFields();
    };

    // A Zcash address was parsed, so its chain is known rather than guessed.
    if (swapChain === ZEC_SWAP_CHAIN) {
      commit();
      return;
    }

    // Other chains are recognised by shape, and shapes are shared: every EVM
    // chain uses the same 0x form. A contact filed under the wrong one becomes
    // a swap sent to the wrong network, so the detected chain is confirmed.
    openConfirmModal(
      editing ? t("addressbook.form-edit") : t("addressbook.add"),
      (swapChain === "NEAR" && nearAccountNeedsConfirm(currentAddress)
        ? t("addressbook.confirm-near")
        : t("addressbook.confirm-shape")) +
        " " +
        t("addressbook.confirm-chain", { chain: chainDisplayName(swapChain) || swapChain, address: currentAddress }),
      commit,
      undefined,
      { label: t("save") },
    );
  };

  // A duplicate hidden here because it is on an address of this wallet is named.
  const duplicateError = (dup: AddressBookEntryClass | undefined): string | null =>
    !dup
      ? null
      : ownAddresses.has(dup.address)
        ? t("addressbook.dup-address-hidden", { label: dup.label })
        : t("addressbook.dup-address");

  const validateLabel = (label: string): string | null => {
    if (label.trim().length > 20) return t("addressbook.label-long");
    if (others.find((entry) => entry.label === label.trim())) return t("addressbook.dup-label");
    return null;
  };

  const validateAddress = async (address: string) => {
    // A non-ZEC contact: its address is checked against its own chain's rules.
    if (swapChain !== ZEC_SWAP_CHAIN) {
      if (address === "") return { _addressError: null, _addressKind: undefined, _isZns: false };
      const valid = await validateAddressForChain(swapChain, address, currentChain);
      if (!valid) {
        return {
          _addressError: t("addressbook.invalid-chain-address", { chain: chainDisplayName(swapChain) || swapChain }),
          _addressKind: undefined,
          _isZns: false,
        };
      }
      const canonical = canonicalChainAddress(swapChain, address);
      const dup = others.find((entry) => entry.address === canonical);
      return { _addressError: duplicateError(dup), _addressKind: undefined, _isZns: false };
    }

    // A ZNS alias: accepted when it resolves on the current network. The field
    // then takes the address it resolves to.
    if (isZnsAlias(address)) {
      const result = await resolveZnsAlias(address, currentChain);
      if (!result.ok) {
        const error =
          result.reason === "not-found"
            ? t("addressbook.zns-not-found")
            : result.reason === "network"
              ? t("addressbook.zns-failed")
              : result.reason === "unsupported-chain"
                ? t("addressbook.zns-unsupported")
                : t("addressbook.zns-invalid");
        return { _addressError: error, _addressKind: undefined, _isZns: false };
      }
      // By the name, not the text: the same registration through the other suffix is the same contact.
      const dup = others.find(
        (entry) =>
          isSameZnsAlias(entry.znsAlias ?? entry.address, address) ||
          (entry.address === result.address && entry.chain === currentChain),
      );
      return {
        _addressError: duplicateError(dup),
        _addressKind: undefined,
        _isZns: true,
        _resolvedAddress: result.address,
      };
    }

    // A plain Zcash address, checked against the current network.
    const info = await Utils.getAddressInfo(address, currentChain);
    const _addressKind: AddressKindEnum | undefined = info?.kind;
    const saplingOnly: boolean =
      _addressKind === AddressKindEnum.sapling ||
      (_addressKind === AddressKindEnum.unified && info?.receivers.length === 1 && info.receivers[0] === "sapling");
    let _addressError: string | null =
      address === "" || _addressKind !== undefined ? null : t("addressbook.invalid-address");
    if (!_addressError && saplingOnly) _addressError = t("addressbook.no-sapling");
    if (!_addressError) _addressError = duplicateError(others.find((entry) => entry.address === address));
    return { _addressError, _addressKind, _isZns: false };
  };

  const addressProblem: string | null =
    unswappableChains.length > 0 ? unswappableMessage(unswappableChains) : addressError;
  const kindKey: string | undefined = addressKind !== undefined ? KIND_KEY[addressKind] : undefined;
  const detected: string | null =
    currentAddress === "" || addressProblem
      ? null
      : swapChain !== ZEC_SWAP_CHAIN
        ? chainDisplayName(swapChain) || swapChain
        : isZns || resolvedAlias
          ? `Zcash · ${t("addressbook.type-zns")}`
          : kindKey
            ? `Zcash · ${t(kindKey)}`
            : null;
  const formHasContent = currentLabel !== "" || currentAddress !== "";

  const deleteChain = (entry: AddressBookEntryClass): string => {
    const chain = entry.swapChain ?? ZEC_SWAP_CHAIN;
    return chainDisplayName(chain) || chain;
  };

  return (
    <Screen title={t("addressbook.title")}>
      <div className={styles.layout}>
        <div className={styles.listColumn}>
          <div className={styles.toolbar}>
            <SearchField
              className={styles.search}
              label={t("addressbook.search")}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <Segmented<Filter>
              label={t("dashboard.filters")}
              value={filter}
              onChange={setFilter}
              options={[
                { value: "all", label: t("history.filter-all") },
                { value: "zcash", label: t("addressbook.filter-zcash") },
                { value: "swap", label: t("addressbook.filter-swap") },
              ]}
            />
            <label className={styles.networksSwitch} title={t("addressbook.all-networks-hint")}>
              <span>{t("addressbook.all-networks")}</span>
              <Switch
                checked={showAllNetworks}
                onChange={setShowAllNetworks}
                label={t("addressbook.all-networks-label")}
              />
            </label>
          </div>

          <Card className={styles.listCard}>
            {contactsShown.length > 0 ? (
              contactsShown.map((entry) => (
                <ContactRow
                  key={entry.label}
                  item={entry}
                  showNetwork={showAllNetworks}
                  onShowQr={() => setQrFor(entry)}
                  onEdit={() => startEdit(entry)}
                  onDelete={() => setDeleting(entry)}
                />
              ))
            ) : (
              <EmptyState
                icon={query || filter !== "all" ? SearchXIcon : BookUserIcon}
                title={
                  showAllNetworks || query
                    ? t("addressbook.empty-search")
                    : t("addressbook.empty-network", { network: Utils.chainDisplayName(currentChain) })
                }
              >
                {showAllNetworks ? t("addressbook.empty-text") : t("addressbook.empty-text-networks")}
              </EmptyState>
            )}
          </Card>
        </div>

        <Card className={styles.formCard}>
          <div className={styles.formHead}>
            <div className={styles.formTitle}>{editing ? t("addressbook.form-edit") : t("addressbook.form-add")}</div>
            {(editing || formHasContent) && (
              <Button variant="text" size="small" onClick={clearFields}>
                {editing ? t("cancel") : t("addressbook.clear")}
              </Button>
            )}
          </div>
          <TextField
            label={t("addressbook.name")}
            placeholder={t("addressbook.name-placeholder")}
            value={currentLabel}
            tone={labelError ? "invalid" : "neutral"}
            help={labelError ?? undefined}
            onChange={(e) => setCurrentLabel(e.target.value)}
          />
          {/* Always here and always changeable: which chain a contact is filed
              under decides where a swap to it goes. The address narrows it. */}
          <Select
            label={t("addressbook.chain")}
            value={swapChain}
            onChange={(e) => setSwapChain(e.target.value)}
            options={possibleChains.map((chain) => ({ value: chain, label: chainDisplayName(chain) || chain }))}
          />
          <TextField
            label={t("addressbook.address")}
            labelAside={detected && <Badge tone="accent">{detected}</Badge>}
            placeholder={t("addressbook.address-placeholder")}
            spellCheck={false}
            mono
            value={currentAddress}
            tone={currentAddress === "" ? "neutral" : addressProblem ? "invalid" : "valid"}
            help={addressProblem ?? t("addressbook.address-help")}
            onChange={(e) => updateAddress(e.target.value)}
            trailing={<IconButton icon={QrCodeIcon} label={t("addressbook.scan")} onClick={() => setScanOpen(true)} />}
          />
          {!!scanNotice && <AlertBanner tone="warning">{scanNotice}</AlertBanner>}
          <Button variant="primary" disabled={!addButtonEnabled} onClick={saveClicked} className={styles.saveButton}>
            {editing ? t("addressbook.save") : t("addressbook.add")}
          </Button>
        </Card>
      </div>

      {scanOpen && (
        <ScanQrModal
          modalIsOpen={scanOpen}
          closeModal={() => setScanOpen(false)}
          onScanned={(text) => void takeScannedAddress(text)}
          // Any asset a contact can hold: a Zcash address or request, or an
          // address one of the other chains accepts.
          validate={async (text) => {
            const parsed = await parseZcashURITargets(text, currentChain);
            if (typeof parsed !== "string" || !parsed.toLowerCase().startsWith("error")) return null;
            const chains = await possibleChainsForAddress(extractPlainAddress(text), currentChain);
            if (swappableWithZec(chains).length > 0) return null;
            return chains.length > 0 ? unswappableMessage(chains) : t("addressbook.scan-none");
          }}
        />
      )}

      {!!qrFor && (
        <ContactQrModal
          label={qrFor.label}
          address={qrFor.address}
          chainLabel={
            (qrFor.swapChain ?? ZEC_SWAP_CHAIN) === ZEC_SWAP_CHAIN
              ? [
                  "Zcash",
                  zcashAddressType(qrFor.address) && t(`addressbook.type-${zcashAddressType(qrFor.address)}`),
                  qrFor.chain ? Utils.chainDisplayName(qrFor.chain) : "",
                ]
                  .filter(Boolean)
                  .join(" · ")
              : deleteChain(qrFor)
          }
          modalIsOpen
          closeModal={() => setQrFor(null)}
        />
      )}

      {!!deleting && (
        <Modal
          isOpen
          onClose={() => setDeleting(null)}
          title={t("addressbook.delete")}
          footer={
            <>
              <Button variant="quiet" onClick={() => setDeleting(null)}>
                {t("cancel")}
              </Button>
              <Button
                variant="danger"
                onClick={() => {
                  if (editing?.label === deleting.label) clearFields();
                  removeAddressBookEntry(deleting.label);
                  setDeleting(null);
                }}
              >
                {t("addressbook.delete")}
              </Button>
            </>
          }
        >
          <p className={styles.deleteText}>
            {t("addressbook.delete-body", { name: deleting.label, chain: deleteChain(deleting) })}
          </p>
        </Modal>
      )}
    </Screen>
  );
};

export default AddressBook;
