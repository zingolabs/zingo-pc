import React, { useCallback, useContext, useMemo, useState } from "react";
import { MessagesSquareIcon, SearchXIcon } from "lucide-react";
import styles from "./Messages.module.css";
import { ValueTransferClass, ValueTransferKindEnum } from "../appstate";
import { ContextApp } from "../../context/ContextAppState";
import { addressNames } from "../addressBook/AddressbookImpl";
import { useI18n } from "../../i18n/i18n";
import { formatMonth } from "../../utils/dates";
import { messageMatches } from "../../utils/messageSearch";
import { useRecipientNames } from "../../utils/reverseNames";
import TransferDrawer from "../history/components/TransferDrawer";
import Screen from "../ui/Screen";
import Segmented from "../ui/Segmented";
import SearchField from "../ui/SearchField";
import Button from "../ui/Button";
import AlertBanner from "../ui/AlertBanner";
import { Card } from "../ui/Card";
import { EmptyState } from "../ui/EmptyState";
import MessageCard from "./components/MessageCard";
import { useFreshTxids } from "../sideBar/freshRows";

/** How many memos a page holds; Load more adds another. */
const PAGE = 100;

type Filter = "all" | "received" | "sent";

/** The transfers that carry a memo with something in it. */
export const withMemo = (vts: ValueTransferClass[]): ValueTransferClass[] =>
  vts.filter((vt) => !!vt.memos && vt.memos.join("") !== "");

/** Every memo the wallet sent or received, newest first, under its month. */
const Messages: React.FC = () => {
  const { t, language } = useI18n();
  const { messages, addressBook, currentWallet, fetchError } = useContext(ContextApp);

  const [query, setQuery] = useState<string>("");
  const [filter, setFilter] = useState<Filter>("all");
  const [shownCount, setShownCount] = useState<number>(PAGE);
  const [openIndex, setOpenIndex] = useState<number>(-1);
  const freshTxids = useFreshTxids("messages");

  const contactOf = useMemo(() => addressNames(addressBook), [addressBook]);

  const allMemos: ValueTransferClass[] = useMemo(
    () => withMemo(messages).sort((a, b) => (b.time ?? 0) - (a.time ?? 0)),
    [messages],
  );
  const networkNames = useRecipientNames(allMemos, contactOf, currentWallet?.chain_name);
  const nameOf = useCallback(
    (address: string | undefined): string | undefined =>
      address ? contactOf.get(address) || networkNames.get(address) : undefined,
    [contactOf, networkNames],
  );

  // Searched and filtered before the page is cut, so both reach every memo.
  const kept: ValueTransferClass[] = useMemo(
    () =>
      allMemos.filter((vt) => {
        const incoming = vt.type === ValueTransferKindEnum.received;
        if (filter === "received" && !incoming) return false;
        if (filter === "sent" && incoming) return false;
        return messageMatches(vt, query, nameOf(vt.address));
      }),
    [allMemos, filter, query, nameOf],
  );

  const shown: ValueTransferClass[] = useMemo(() => kept.slice(0, shownCount), [kept, shownCount]);
  const remaining: number = kept.length - shown.length;
  const open: ValueTransferClass | undefined = openIndex >= 0 ? shown[openIndex] : undefined;

  const close = useCallback(() => setOpenIndex(-1), []);
  const move = useCallback(
    (delta: number) =>
      setOpenIndex((current) => {
        const next = current + delta;
        return current < 0 || next < 0 || next >= shown.length ? current : next;
      }),
    [shown.length],
  );

  const resetPage = () => {
    setShownCount(PAGE);
    setOpenIndex(-1);
  };

  const feed: React.ReactNode[] = [];
  let lastMonth = "";
  shown.forEach((vt, index) => {
    const month = vt.time ? formatMonth(vt.time, language) : "";
    if (month !== lastMonth) {
      feed.push(
        <div key={`month-${month}-${index}`} className={styles.month}>
          {month}
        </div>,
      );
      lastMonth = month;
    }
    feed.push(
      <MessageCard
        key={`${index}-${vt.type}-${vt.txid}`}
        vt={vt}
        contact={nameOf(vt.address)}
        onOpen={() => setOpenIndex(index)}
        fresh={freshTxids.has(vt.txid)}
      />,
    );
  });

  return (
    <Screen title={t("messages.title")}>
      {!!fetchError?.error && <AlertBanner tone="danger">{`${fetchError.command}: ${fetchError.error}`}</AlertBanner>}
      <div className={styles.toolbar}>
        <SearchField
          className={styles.search}
          label={t("messages.search")}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            resetPage();
          }}
        />
        <Segmented<Filter>
          label={t("dashboard.filters")}
          value={filter}
          onChange={(next) => {
            setFilter(next);
            resetPage();
          }}
          options={[
            { value: "all", label: t("history.filter-all") },
            { value: "received", label: t("dashboard.filter-received") },
            { value: "sent", label: t("dashboard.filter-sent") },
          ]}
        />
        <span className={styles.count}>
          {kept.length === 1 ? t("messages.count-one") : t("messages.count-other", { n: kept.length })}
        </span>
      </div>

      {allMemos.length === 0 ? (
        <Card>
          <EmptyState icon={MessagesSquareIcon} title={t("messages.empty-title")}>
            {t("messages.empty-text")}
          </EmptyState>
        </Card>
      ) : kept.length === 0 ? (
        <Card>
          <EmptyState
            icon={SearchXIcon}
            title={t("messages.no-match")}
            action={
              <Button
                variant="secondary"
                size="small"
                onClick={() => {
                  setQuery("");
                  setFilter("all");
                  resetPage();
                }}
              >
                {t("history.clear-search")}
              </Button>
            }
          >
            {t("messages.empty-text")}
          </EmptyState>
        </Card>
      ) : (
        <div className={styles.feed}>
          {feed}
          {remaining > 0 && (
            <div className={styles.loadMore}>
              <Button variant="secondary" size="small" onClick={() => setShownCount((n) => n + PAGE)}>
                {t("history.load-more", { n: remaining })}
              </Button>
            </div>
          )}
        </div>
      )}

      {!!open && (
        <TransferDrawer
          item={{ key: `${open.type}-${open.txid}`, vt: open }}
          index={openIndex}
          length={shown.length}
          move={move}
          onClose={close}
          contactOf={contactOf}
          networkNames={networkNames}
        />
      )}
    </Screen>
  );
};

export default Messages;
