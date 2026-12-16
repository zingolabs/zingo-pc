import React, { useContext, useMemo, useState } from "react";
import { ArrowLeftRightIcon, EyeIcon, ShieldCheckIcon, ShieldIcon, type LucideIcon } from "lucide-react";
import styles from "./Receive.module.css";
import { AddressScopeEnum, ServerChainNameEnum, TransparentAddressClass } from "../appstate";
import AddressDetail, { type AddressKind } from "./components/AddressDetail";
import NewAddressButton from "./components/NewAddressButton";
import VerifyAddressModal from "./components/VerifyAddressModal";
import Button from "../ui/Button";
import { ContextApp } from "../../context/ContextAppState";
import { addressNames } from "../addressBook/AddressbookImpl";
import Utils from "../../utils/utils";
import { matchesAllWords } from "../../utils/textSearch";
import { useI18n } from "../../i18n/i18n";
import { useSwapAddresses } from "../swap/useSwapAddresses";
import SwapDetailModal from "../swap/SwapDetailModal";
import { swapPair, type SwapRecordType } from "../../swap";
import Screen from "../ui/Screen";
import { Card } from "../ui/Card";
import Segmented from "../ui/Segmented";
import Icon from "../ui/Icon";
import AlertBanner from "../ui/AlertBanner";
import SearchField from "../ui/SearchField";
import { Badge } from "../ui/Badge";

/** One address as the list and the detail show it. */
type Entry = {
  address: string;
  name: string;
  receivers: string[];
  /** The swap that made it, on the Swaps tab. */
  record?: SwapRecordType;
};

const ROW_ICON: Record<AddressKind, LucideIcon> = {
  unified: ShieldIcon,
  transparent: EyeIcon,
  swaps: ArrowLeftRightIcon,
};

const SUB_KEY: Record<AddressKind, string> = {
  unified: "receive.sub-unified",
  transparent: "receive.sub-transparent",
  swaps: "receive.sub-swap",
};

const TAB_KEY: Record<AddressKind, string> = {
  unified: "receive.tab-unified",
  transparent: "receive.tab-transparent",
  swaps: "receive.tab-swaps",
};

type ReceiveProps = {
  /** Writes the open wallet's own tag for an address; an empty label removes it. */
  tagOwnAddress?: (address: string, label: string) => void;
};

const Receive: React.FC<ReceiveProps> = ({ tagOwnAddress }) => {
  const { t } = useI18n();
  const context = useContext(ContextApp);
  const {
    addressesUnified,
    addressesTransparent,
    addressBook,
    info,
    orchardPool,
    saplingPool,
    transparentPool,
    fetchError,
    removeSwapRecord,
    readOnly,
    currentWallet,
  } = context;
  /** Same gate as the Swap entry: none off mainnet, none for a viewing-key wallet. */
  const swapsOn = !readOnly && currentWallet?.chain_name === ServerChainNameEnum.mainChainName;

  const [shownSwap, setShownSwap] = useState<SwapRecordType | null>(null);
  const [verifyOpen, setVerifyOpen] = useState<boolean>(false);
  /** The addresses a swap made, with their swap: a tab of their own. */
  const swapRecords = useSwapAddresses();
  const swapByAddress = useMemo(
    () => (swapsOn ? swapRecords : new Map<string, SwapRecordType>()),
    [swapsOn, swapRecords],
  );

  const contactOf = useMemo(() => addressNames(addressBook), [addressBook]);

  // Newest first. An address is numbered by when it was made, so its number
  // stays put as new ones arrive on top.
  const lists: Record<AddressKind, Entry[]> = useMemo(() => {
    const own = addressesUnified.filter((a) => !swapByAddress.has(a.encoded_address));
    const unified: Entry[] = own
      .map((a, i) => ({
        address: a.encoded_address,
        name: contactOf.get(a.encoded_address) ?? t("receive.name-unified", { n: i + 1 }),
        receivers: Utils.getReceivers(a),
      }))
      .reverse();
    const transparent: Entry[] = addressesTransparent
      .filter((a: TransparentAddressClass) => a.scope === AddressScopeEnum.external)
      .map((a, i) => ({
        address: a.encoded_address,
        name: contactOf.get(a.encoded_address) ?? t("receive.name-transparent", { n: i + 1 }),
        receivers: ["Transparent"],
      }))
      .reverse();
    const swaps: Entry[] = addressesUnified
      .flatMap((a) => {
        const record = swapByAddress.get(a.encoded_address);
        return record
          ? [
              {
                address: a.encoded_address,
                name: t("receive.name-swap", { pair: swapPair(record) }),
                receivers: Utils.getReceivers(a),
                record,
              },
            ]
          : [];
      })
      .sort((a, b) => b.record.createdAtMs - a.record.createdAtMs);
    return { unified, transparent, swaps };
  }, [addressesUnified, addressesTransparent, swapByAddress, contactOf, t]);

  const tabs: AddressKind[] = [
    ...(orchardPool || saplingPool ? (["unified"] as const) : []),
    ...(transparentPool ? (["transparent"] as const) : []),
    ...(swapsOn ? (["swaps"] as const) : []),
  ];
  const [chosenTab, setChosenTab] = useState<AddressKind>(tabs[0]);
  const tab: AddressKind = tabs.includes(chosenTab) ? chosenTab : tabs[0];
  const [query, setQuery] = useState<string>("");
  const [selected, setSelected] = useState<string | null>(null);

  // The search reads the address and the name it shows by, its contact's included.
  const matching = (entries: Entry[]): Entry[] =>
    entries.filter((e) => matchesAllWords(`${e.address} ${e.name}`, query));
  const list = lists[tab];
  const shown = matching(list);
  // A search that leaves this tab empty says where else it found something.
  const elsewhere = query.trim()
    ? tabs.filter((k) => k !== tab).map((k) => ({ tab: k, hits: matching(lists[k]).length }))
    : [];
  const other = elsewhere.find((o) => o.hits > 0);
  const open: Entry | undefined = shown.find((e) => e.address === selected) ?? shown[0];

  const switchTab = (next: AddressKind) => {
    setChosenTab(next);
    setQuery("");
    setSelected(null);
  };

  const swapNote = (record: SwapRecordType): { onView?: () => void; note?: string } =>
    record.removedAtMs !== undefined
      ? { note: t("receive.swap-removed") }
      : { onView: () => setShownSwap(record), note: record.swapKitInternalId ? undefined : t("receive.swap-no-id") };

  return (
    <Screen
      title={t("receive.title")}
      aside={
        <Button variant="secondary" size="small" icon={ShieldCheckIcon} onClick={() => setVerifyOpen(true)}>
          {t("receive.verify-title")}
        </Button>
      }
    >
      {!!fetchError?.error && <AlertBanner tone="danger">{`${fetchError.command}: ${fetchError.error}`}</AlertBanner>}
      <div className={styles.layout}>
        <Card className={styles.listCard}>
          <Segmented
            fill
            label={t("receive.tabs")}
            value={tab}
            onChange={switchTab}
            options={tabs.map((k) => ({
              value: k,
              label: (
                <>
                  {t(TAB_KEY[k])}
                  <span className={styles.count}>{lists[k].length}</span>
                </>
              ),
            }))}
          />
          <SearchField
            label={t("receive.search")}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setSelected(null);
            }}
          />
          <div className={styles.list}>
            {shown.map((e) => (
              <button
                key={e.address}
                type="button"
                className={`${styles.row} ${e.address === open?.address ? styles.rowOn : ""}`}
                aria-current={e.address === open?.address || undefined}
                onClick={() => setSelected(e.address)}
              >
                <span
                  className={`${styles.rowIcon} ${tab === "transparent" ? styles.poolTransparent : styles.poolIronwood}`}
                >
                  <Icon icon={ROW_ICON[tab]} size="sm" />
                </span>
                <span className={styles.rowMain}>
                  <span className={styles.rowName}>
                    {e.name}
                    {e.receivers.length === 1 && e.receivers[0] === "Sapling" && (
                      <Badge tone="warning" className={styles.legacy}>
                        {t("receive.legacy")}
                      </Badge>
                    )}
                  </span>
                  <span className={styles.rowAddress}>{Utils.trimToSmall(e.address, 9)}</span>
                </span>
              </button>
            ))}
            {shown.length === 0 && !!query.trim() && (
              <div className={styles.noMatch}>
                {t("receive.no-match", { query })}
                {!!other && (
                  <button type="button" className={styles.foundLink} onClick={() => setChosenTab(other.tab)}>
                    {t("receive.found-in", { n: other.hits, tab: t(TAB_KEY[other.tab]) })}
                  </button>
                )}
              </div>
            )}
          </div>
          {tab !== "swaps" && (
            <NewAddressButton
              kind={tab}
              onCreated={() => {
                setQuery("");
                setSelected(null);
              }}
            />
          )}
        </Card>

        {open ? (
          <AddressDetail
            key={open.address}
            address={open.address}
            kind={tab}
            name={open.name}
            sub={t(SUB_KEY[tab], { i: list.indexOf(open) + 1, n: list.length })}
            receivers={open.receivers}
            currencyName={info.currencyName}
            swap={open.record ? swapNote(open.record) : undefined}
            tag={
              tab !== "swaps" && tagOwnAddress
                ? {
                    label: addressBook.find((e) => e.own && e.address === open.address)?.label ?? "",
                    onSave: (label: string) => tagOwnAddress(open.address, label),
                  }
                : undefined
            }
          />
        ) : (
          <Card className={styles.detailEmpty}>{t("receive.nothing")}</Card>
        )}
      </div>
      {verifyOpen && <VerifyAddressModal onClose={() => setVerifyOpen(false)} />}
      {!!shownSwap && (
        <SwapDetailModal
          record={shownSwap}
          index={0}
          length={1}
          moveDetail={() => {}}
          modalIsOpen
          closeModal={() => setShownSwap(null)}
          onRemove={(record) => {
            setShownSwap(null);
            removeSwapRecord(record).catch((e) => console.error(`Receive: removing the swap record failed ${e}`));
          }}
        />
      )}
    </Screen>
  );
};

export default Receive;
