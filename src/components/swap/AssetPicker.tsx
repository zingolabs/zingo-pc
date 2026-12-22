import React, { useEffect, useMemo, useState } from "react";
import { ArrowLeftIcon, CheckIcon, ChevronRightIcon } from "lucide-react";

import styles from "./AssetPicker.module.css";
import type { TokenEntryType } from "../../swap";
import { useI18n } from "../../i18n/i18n";
import { Modal } from "../ui/Modal";
import AlertBanner from "../ui/AlertBanner";
import Icon from "../ui/Icon";
import IconButton from "../ui/IconButton";
import SearchField from "../ui/SearchField";
import TokenLogo from "./TokenLogo";
import { shortContract } from "./swapAssets";
import { chainDisplayName } from "./chainDisplayName";
import { getChainIcon } from "./chainIcons";

type AssetPickerProps = {
  tokens: TokenEntryType[];
  selected: TokenEntryType | null;
  modalIsOpen: boolean;
  closeModal: () => void;
  onSelect: (token: TokenEntryType) => void;
};

/** One coin and every network the catalog carries it on. */
type CoinGroup = { ticker: string; name: string; tokens: TokenEntryType[] };

/** Listed first, in this order, when nothing is typed. */
const POPULAR = ["BTC", "ETH", "SOL", "USDC", "USDT"];

/**
 * Rows mounted at a time. The catalog runs to hundreds of coins, and mounting
 * them all at once stalls the dialog's opening slide.
 */
const ROWS_PER_PAGE = 40;

/** How close to the bottom of the list the next rows are mounted. */
const LOAD_AHEAD_PX = 240;

/**
 * `TokenEntryType` declares `ticker`, `name` and `chain` as present, and the
 * live catalog ships entries missing them, so every read goes through here.
 */
const lower = (value: string | undefined): string => (value ?? "").toLowerCase();

const tickerOf = (token: TokenEntryType): string => (token.ticker || token.symbol || "").toUpperCase();

function groupByTicker(tokens: TokenEntryType[]): CoinGroup[] {
  const groups = new Map<string, CoinGroup>();
  for (const token of tokens) {
    const ticker = tickerOf(token);
    const group = groups.get(ticker) ?? { ticker, name: token.name || ticker, tokens: [] };
    group.tokens.push(token);
    groups.set(ticker, group);
  }
  return [...groups.values()];
}

/** A chain's bundled logo, or its initial where none is bundled. */
const ChainMark = ({ chain, size }: { chain: string; size: number }) => {
  const icon = getChainIcon(chain);
  return icon ? (
    <img className={styles.chainMark} src={icon} alt="" width={size} height={size} />
  ) : (
    <span className={styles.chainMark} style={{ width: size, height: size, fontSize: size / 2 }} aria-hidden>
      {chain.charAt(0)}
    </span>
  );
};

/**
 * The asset picker: coins grouped by ticker, a coin on several networks opening
 * a second step to choose the network. Typing searches coins first, then the
 * networks, so "Arbitrum" lists every coin on Arbitrum.
 */
const AssetPicker: React.FC<AssetPickerProps> = ({ tokens, selected, modalIsOpen, closeModal, onSelect }) => {
  const { t } = useI18n();
  const [query, setQuery] = useState<string>("");
  const [openTicker, setOpenTicker] = useState<string | null>(null);
  const [rowLimit, setRowLimit] = useState<number>(ROWS_PER_PAGE);

  const groups = useMemo(() => groupByTicker(tokens), [tokens]);
  const openGroup = openTicker ? groups.find((group) => group.ticker === openTicker) : undefined;
  const isSelected = (token: TokenEntryType): boolean => token.identifier === selected?.identifier;

  const pick = (token: TokenEntryType) => {
    onSelect(token);
    closeModal();
  };

  const q = query.trim().toLowerCase();
  useEffect(() => setRowLimit(ROWS_PER_PAGE), [q]);
  const loadMoreNearBottom = (e: React.UIEvent<HTMLDivElement>) => {
    const list = e.currentTarget;
    if (list.scrollTop + list.clientHeight >= list.scrollHeight - LOAD_AHEAD_PX) {
      setRowLimit((limit) => limit + ROWS_PER_PAGE);
    }
  };
  const { direct, onNetwork } = useMemo(() => {
    if (!q) return { direct: [], onNetwork: [] };
    // Closest first: an exact ticker, then tickers starting with the query,
    // then names starting with it, then the rest.
    const rank = (group: CoinGroup): number => {
      const ticker = group.ticker.toLowerCase();
      if (ticker === q) return 0;
      if (ticker.startsWith(q)) return 1;
      if (lower(group.name).startsWith(q)) return 2;
      return 3;
    };
    const matched = groups
      .filter((group) => group.ticker.toLowerCase().includes(q) || lower(group.name).includes(q))
      .sort((a, b) => rank(a) - rank(b));
    const networkHit = (token: TokenEntryType): boolean =>
      lower(token.chain).includes(q) || lower(chainDisplayName(token.chain)).includes(q);
    return {
      direct: matched,
      onNetwork: groups.filter((group) => !matched.includes(group)).flatMap((group) => group.tokens.filter(networkHit)),
    };
  }, [groups, q]);

  const groupRow = (group: CoinGroup) => {
    const several = group.tokens.length > 1;
    const active = group.tokens.some(isSelected);
    return (
      <button
        key={group.ticker}
        type="button"
        className={`${styles.row} ${active ? styles.active : ""}`}
        onClick={() => (several ? setOpenTicker(group.ticker) : pick(group.tokens[0]))}
      >
        <TokenLogo token={group.tokens[0]} size={32} surfaceColor="var(--bg-surface)" forceBadge={!several} lazy />
        <span className={styles.rowText}>
          <span className={styles.rowTitle}>{group.ticker}</span>
          <span className={styles.rowSub}>{group.name}</span>
        </span>
        {several ? (
          <span className={styles.rowEnd}>
            <span className={styles.chainStack}>
              {group.tokens.slice(0, 4).map((token) => (
                <ChainMark key={token.identifier} chain={token.chain} size={16} />
              ))}
            </span>
            {t("swap.assets-networks", { n: group.tokens.length })}
            <Icon icon={ChevronRightIcon} size="sm" />
          </span>
        ) : active ? (
          <Icon icon={CheckIcon} size="md" />
        ) : (
          <span className={styles.rowEnd}>{chainDisplayName(group.tokens[0].chain)}</span>
        )}
      </button>
    );
  };

  const networkRow = (token: TokenEntryType) => (
    <button
      key={token.identifier}
      type="button"
      className={`${styles.row} ${isSelected(token) ? styles.active : ""}`}
      onClick={() => pick(token)}
    >
      <TokenLogo token={token} size={32} surfaceColor="var(--bg-surface)" forceBadge lazy />
      <span className={styles.rowText}>
        <span className={styles.rowTitle}>{tickerOf(token)}</span>
        <span className={styles.rowSub}>
          {t("swap.assets-on", { name: token.name || tickerOf(token), chain: chainDisplayName(token.chain) })}
          {!!token.address && ` · ${shortContract(token.address)}`}
        </span>
      </span>
      {isSelected(token) && <Icon icon={CheckIcon} size="md" />}
    </button>
  );

  if (openGroup) {
    return (
      <Modal
        isOpen={modalIsOpen}
        onClose={closeModal}
        label={t("swap.assets-network-title", { ticker: openGroup.ticker })}
        headStart={
          <div className={styles.headStart}>
            <IconButton icon={ArrowLeftIcon} label={t("swap.assets-back")} onClick={() => setOpenTicker(null)} />
            <h2 className={styles.headTitle}>{t("swap.assets-network-title", { ticker: openGroup.ticker })}</h2>
          </div>
        }
      >
        <AlertBanner tone="warning">{t("swap.assets-network-warning", { ticker: openGroup.ticker })}</AlertBanner>
        <div className={styles.list}>
          {openGroup.tokens.map((token) => (
            <button
              key={token.identifier}
              type="button"
              className={`${styles.row} ${isSelected(token) ? styles.active : ""}`}
              onClick={() => pick(token)}
            >
              <ChainMark chain={token.chain} size={30} />
              <span className={styles.rowText}>
                <span className={styles.rowTitle}>{chainDisplayName(token.chain)}</span>
                {!!token.address && (
                  <span className={`${styles.rowSub} ${styles.mono}`} title={token.address}>
                    {shortContract(token.address)}
                  </span>
                )}
              </span>
              {isSelected(token) && <Icon icon={CheckIcon} size="md" />}
            </button>
          ))}
        </div>
      </Modal>
    );
  }

  const popular = POPULAR.map((ticker) => groups.find((group) => group.ticker === ticker)).filter(
    (group): group is CoinGroup => !!group,
  );
  const rest = groups
    .filter((group) => !POPULAR.includes(group.ticker))
    .sort((a, b) => a.ticker.localeCompare(b.ticker));

  const section = (key: string) => (
    <div key={key} className={styles.section}>
      {t(key)}
    </div>
  );
  const entries: React.ReactNode[] = !q
    ? [
        ...(popular.length > 0 ? [section("swap.assets-popular"), ...popular.map(groupRow)] : []),
        ...(rest.length > 0 ? [section("swap.assets-more"), ...rest.map(groupRow)] : []),
      ]
    : [
        ...direct.map(groupRow),
        ...(onNetwork.length > 0 ? [section("swap.assets-on-networks"), ...onNetwork.map(networkRow)] : []),
      ];

  return (
    <Modal isOpen={modalIsOpen} onClose={closeModal} title={t("swap.assets-title")}>
      <SearchField label={t("swap.assets-search")} value={query} autoFocus onChange={(e) => setQuery(e.target.value)} />
      <div className={styles.list} onScroll={loadMoreNearBottom} data-testid="asset-list">
        {q && direct.length === 0 && onNetwork.length === 0 ? (
          <div className={styles.empty}>{t("swap.assets-empty", { query: query.trim() })}</div>
        ) : (
          entries.slice(0, rowLimit)
        )}
      </div>
    </Modal>
  );
};

export default AssetPicker;
