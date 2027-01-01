import React, { useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";
import {
  ArrowDownIcon,
  ArrowUpDownIcon,
  ArrowUpIcon,
  CheckIcon,
  ChevronsUpDownIcon,
  EllipsisIcon,
  GripVerticalIcon,
  PlusIcon,
  SnowflakeIcon,
} from "lucide-react";
import { ContextApp } from "../../context/ContextAppState";
import { CreationTypeEnum, ServerChainNameEnum, TotalBalanceClass, WalletType } from "../appstate";
import { SyncAllContext } from "../../syncAll";
import { useDiscreet } from "../common/useDiscreet";
import { contactTone } from "../addressBook/contactKind";
import Utils from "../../utils/utils";
import { ipcRenderer } from "../../electronBridge";
import { useI18n } from "../../i18n/i18n";
import routes from "../../constants/routes.json";
import Avatar from "../ui/Avatar";
import { Badge } from "../ui/Badge";
import { isOffline } from "../../utils/isOffline";
import Icon from "../ui/Icon";
import IconButton from "../ui/IconButton";
import RenameWalletModal from "./RenameWalletModal";
import { runAfterSwitch, runMenuAction, WalletAction } from "../sideBar/menuBridge";
import { compareWalletOrder, placedIds, reorderedIds } from "../../utils/walletOrder";
import styles from "./WalletSwitcher.module.css";

/** Past this many wallets the list gets a filter. */
const FILTER_FROM = 6;

const NETWORKS: readonly { chain: ServerChainNameEnum; key: string }[] = [
  { chain: ServerChainNameEnum.mainChainName, key: "settings.value-chainname-main" },
  { chain: ServerChainNameEnum.testChainName, key: "settings.value-chainname-test" },
  { chain: ServerChainNameEnum.regtestChainName, key: "settings.value-chainname-regtest" },
];

/** What the menu of a wallet in the list offers besides renaming it, in its order; text only. */
const ACTIONS: readonly { action: WalletAction; key: string }[] = [
  { action: "settingswallet", key: "wallets.settings" },
  { action: "seed", key: "wallets.seed" },
  { action: "rescan", key: "wallets.rescan" },
];

/** Where the floating menu of a wallet opens: at the pointer for a right click, beside the ⋯ button otherwise. */
type MenuAt = { id: number; x: number; y: number };
const MENU_MARGIN = 8;

type WalletSwitcherProps = {
  navigateToLoadingScreenChangingWallet: () => void;
  renameWallet: (id: number, alias: string) => Promise<void>;
  /** Stores the order of one network's wallets, by id. */
  orderWallets: (ids: number[]) => Promise<void>;
  /** The collapsed sidebar shows the avatar only. */
  compact?: boolean;
};

/** The current wallet at the top of the sidebar; it opens the list of wallets to switch to or add one. */
const WalletSwitcher = ({
  navigateToLoadingScreenChangingWallet,
  renameWallet,
  orderWallets,
  compact = false,
}: WalletSwitcherProps) => {
  const { currentWallet, wallets, readOnly, openConfirmModal, totalBalance, info } = useContext(ContextApp);
  const syncAll = useContext(SyncAllContext);
  const { hide } = useDiscreet();
  const { t } = useI18n();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState("");
  /** The wallet whose menu floats over the list. */
  const [menuFor, setMenuFor] = useState<MenuAt | null>(null);
  const menu = useRef<HTMLDivElement>(null);
  const [renaming, setRenaming] = useState<WalletType | null>(null);
  /** The list is being ordered: arrows and a grip on each row instead of switching. */
  const [ordering, setOrdering] = useState(false);
  const [dragging, setDragging] = useState<number | null>(null);
  const [dropOn, setDropOn] = useState<number | null>(null);

  useEffect(() => {
    if (open) return;
    setMenuFor(null);
    setOrdering(false);
  }, [open]);

  // Kept inside the window once its size is known.
  useLayoutEffect(() => {
    const box = menu.current?.getBoundingClientRect();
    if (!menuFor || !box) return;
    const x = Math.max(MENU_MARGIN, Math.min(menuFor.x, window.innerWidth - box.width - MENU_MARGIN));
    const y = Math.max(MENU_MARGIN, Math.min(menuFor.y, window.innerHeight - box.height - MENU_MARGIN));
    if (x !== menuFor.x || y !== menuFor.y) setMenuFor({ ...menuFor, x, y });
  }, [menuFor]);

  useEffect(() => {
    if (!menuFor) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setMenuFor(null);
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [menuFor]);

  const openMenu = (id: number, e: React.MouseEvent<HTMLElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.type === "contextmenu") {
      setMenuFor({ id, x: e.clientX + 4, y: e.clientY + 4 });
      return;
    }
    if (menuFor?.id === id) {
      setMenuFor(null);
      return;
    }
    const button = e.currentTarget.getBoundingClientRect();
    setMenuFor({ id, x: button.right + 6, y: button.top - 4 });
  };
  const root = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  /** Where the panel floats: under the head, in the window, over the sidebar's edge and the screen beside it. */
  const [at, setAt] = useState<{ top: number; left: number; minWidth: number } | null>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (menu.current?.contains(target)) return;
      if (root.current?.contains(target) || panel.current?.contains(target)) {
        setMenuFor(null);
        return;
      }
      setOpen(false);
    };
    // Placed once on open; a resize would leave it behind, so it closes instead.
    const onResize = () => setOpen(false);
    const head = root.current?.getBoundingClientRect();
    if (head) setAt({ top: head.bottom + 4, left: head.left, minWidth: head.width });
    document.addEventListener("mousedown", onDown);
    window.addEventListener("resize", onResize);
    return () => {
      document.removeEventListener("mousedown", onDown);
      window.removeEventListener("resize", onResize);
    };
  }, [open]);

  const groups = useMemo(() => {
    // Ordering moves a wallet among all of its network, so all of it is shown.
    const needle = ordering ? "" : filter.trim().toLowerCase();
    return NETWORKS.map((n) => ({
      ...n,
      wallets: [...wallets]
        .filter((w: WalletType) => w.chain_name === n.chain)
        .filter((w: WalletType) => !needle || w.alias.toLowerCase().includes(needle))
        .sort(compareWalletOrder),
    })).filter((g) => g.wallets.length > 0);
  }, [wallets, filter, ordering]);
  const canOrder = NETWORKS.some((n) => wallets.filter((w: WalletType) => w.chain_name === n.chain).length > 1);

  const reorder = (ids: number[] | null) => {
    if (ids) orderWallets(ids).catch((e: unknown) => console.error("could not order the wallets", e));
  };
  const endDrag = () => {
    setDragging(null);
    setDropOn(null);
  };

  if (!currentWallet?.id) return null;

  const network = NETWORKS.find((n) => n.chain === currentWallet.chain_name);

  const choose = async (w: WalletType) => {
    setOpen(false);
    if (w.id === currentWallet.id) return;
    await ipcRenderer.invoke("saveSettings", { key: "currentwalletid", value: w.id });
    navigateToLoadingScreenChangingWallet();
  };

  // The open wallet's balance is live; the others show the one they last read.
  const rowBalance = (w: WalletType): string | undefined => {
    const total = w.id === currentWallet.id ? TotalBalanceClass.total(totalBalance) : w.savedBalance;
    return total === undefined ? undefined : hide(`${Utils.maxPrecisionTrimmed(total)} ${info.currencyName}`);
  };

  // How the wallet's last Sync all went, or how it was made when it has not reached it.
  const rowSub = (w: WalletType): string => {
    const state = syncAll.progress[w.id];
    if (state?.kind === "syncing") {
      return state.percent === null
        ? t("wallets.row-syncing")
        : t("wallets.row-syncing-percent", { percent: state.percent.toFixed(0) });
    }
    if (state?.kind === "synced") return t("wallets.row-synced");
    if (state?.kind === "failed") return t("wallets.row-failed");
    return w.creationType;
  };

  // Those actions work on the open wallet. On another one the user is asked
  // first: the switch closes this wallet and reopens the screens.
  const act = (w: WalletType, action: WalletAction, label: string) => {
    setOpen(false);
    if (w.id === currentWallet.id) {
      runMenuAction(action);
      return;
    }
    openConfirmModal(
      t("wallets.switch-first-title", { name: w.alias }),
      t("wallets.switch-first-body", { name: w.alias, action: label }),
      () => {
        runAfterSwitch(w.id, action);
        choose(w);
      },
      undefined,
      { label: t("wallets.switch-first-go") },
    );
  };

  return (
    <div className={styles.root} ref={root} onKeyDown={(e) => e.key === "Escape" && setOpen(false)}>
      <button
        type="button"
        className={`${styles.head} ${compact ? styles.compact : ""}`}
        aria-haspopup="true"
        aria-expanded={open}
        aria-label={compact ? `${t("wallets.switch")}: ${currentWallet.alias}` : undefined}
        title={compact ? currentWallet.alias : undefined}
        onClick={() => setOpen((o) => !o)}
      >
        <Avatar tone={contactTone(currentWallet.alias)} name={currentWallet.alias} />
        {!compact && (
          <>
            <span className={styles.meta}>
              <span className={styles.name}>{currentWallet.alias}</span>
              <span className={styles.sub}>
                {network ? t(network.key) : currentWallet.chain_name} · {currentWallet.creationType}
                {readOnly && (
                  <span className={styles.viewOnly}>
                    <Icon icon={SnowflakeIcon} size="sm" />
                    {t("wallets.view-only")}
                  </span>
                )}
              </span>
            </span>
            <Icon icon={ChevronsUpDownIcon} size="md" className={styles.chevron} />
          </>
        )}
      </button>
      {open &&
        createPortal(
          <div
            ref={panel}
            className={styles.panel}
            role="group"
            aria-label={t("wallets.title")}
            style={at ?? undefined}
          >
            {ordering && <div className={styles.orderHint}>{t("wallets.reorder-hint")}</div>}
            {!ordering && wallets.length > FILTER_FROM && (
              <input
                className={styles.filter}
                type="search"
                placeholder={t("messages.search-placeholder")}
                aria-label={t("messages.search-placeholder")}
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                autoFocus
              />
            )}
            <div className={styles.list}>
              {groups.length === 0 && <div className={styles.none}>{t("wallets.no-match")}</div>}
              {groups.map((g) => (
                <div key={g.chain} role="group" aria-label={t(g.key)}>
                  <div className={styles.group}>{t(g.key)}</div>
                  {g.wallets.map((w) => (
                    <React.Fragment key={w.id}>
                      {ordering ? (
                        <div
                          className={[
                            styles.row,
                            styles.orderRow,
                            dragging === w.id ? styles.dragging : "",
                            dropOn === w.id ? styles.dropTarget : "",
                          ].join(" ")}
                          draggable
                          onDragStart={(e) => {
                            e.dataTransfer.effectAllowed = "move";
                            e.dataTransfer.setData("text/plain", String(w.id));
                            setDragging(w.id);
                          }}
                          onDragOver={(e) => {
                            if (dragging === null || !placedIds(wallets, dragging, w.id)) return;
                            e.preventDefault();
                            setDropOn(w.id);
                          }}
                          onDragLeave={() => setDropOn((d) => (d === w.id ? null : d))}
                          onDrop={(e) => {
                            e.preventDefault();
                            if (dragging !== null) reorder(placedIds(wallets, dragging, w.id));
                            endDrag();
                          }}
                          onDragEnd={endDrag}
                        >
                          <Icon icon={GripVerticalIcon} size="sm" className={styles.grip} />
                          <Avatar tone={contactTone(w.alias)} name={w.alias} />
                          <span className={styles.optionText}>
                            <span className={styles.optionName}>{w.alias}</span>
                          </span>
                          <IconButton
                            icon={ArrowUpIcon}
                            label={t("wallets.move-up", { name: w.alias })}
                            disabled={!reorderedIds(wallets, w.id, "up")}
                            onClick={() => reorder(reorderedIds(wallets, w.id, "up"))}
                          />
                          <IconButton
                            icon={ArrowDownIcon}
                            label={t("wallets.move-down", { name: w.alias })}
                            disabled={!reorderedIds(wallets, w.id, "down")}
                            onClick={() => reorder(reorderedIds(wallets, w.id, "down"))}
                          />
                        </div>
                      ) : (
                        <div className={styles.row} onContextMenu={(e) => openMenu(w.id, e)}>
                          <button
                            type="button"
                            className={styles.option}
                            aria-current={w.id === currentWallet.id ? "true" : undefined}
                            onClick={() => choose(w)}
                          >
                            <Avatar tone={contactTone(w.alias)} name={w.alias} />
                            <span className={styles.optionText}>
                              <span className={styles.optionName}>{w.alias}</span>
                              <span className={styles.optionSub}>
                                {rowBalance(w) !== undefined && (
                                  <>
                                    <span>{rowBalance(w)}</span>
                                    <span aria-hidden="true">·</span>
                                  </>
                                )}
                                <span className={styles.optionState}>{rowSub(w)}</span>
                                {w.creationType === CreationTypeEnum.Ufvk && (
                                  <span className={styles.viewOnly}>
                                    <Icon icon={SnowflakeIcon} size="sm" />
                                    {t("wallets.view-only")}
                                  </span>
                                )}
                                {w.creationType !== CreationTypeEnum.Ufvk && w.backedUp === false && (
                                  <Badge tone="warning">{t("wallets.not-backed-up")}</Badge>
                                )}
                                {isOffline(w) && <Badge tone="muted">{t("server.offline")}</Badge>}
                              </span>
                            </span>
                            {w.id === currentWallet.id && <Icon icon={CheckIcon} size="md" className={styles.check} />}
                          </button>
                          <button
                            type="button"
                            className={styles.more}
                            aria-label={t("wallets.options", { name: w.alias })}
                            aria-haspopup="menu"
                            aria-expanded={menuFor?.id === w.id}
                            onClick={(e) => openMenu(w.id, e)}
                          >
                            <Icon icon={EllipsisIcon} size="sm" />
                          </button>
                        </div>
                      )}
                    </React.Fragment>
                  ))}
                </div>
              ))}
            </div>
            {menuFor &&
              wallets.some((w: WalletType) => w.id === menuFor.id) &&
              createPortal(
                <WalletMenu
                  ref={menu}
                  at={menuFor}
                  wallet={wallets.find((w: WalletType) => w.id === menuFor.id) as WalletType}
                  onRename={(w) => {
                    setOpen(false);
                    setRenaming(w);
                  }}
                  onAction={act}
                />,
                document.body,
              )}
            <div className={styles.footer}>
              {ordering ? (
                <button type="button" className={styles.add} onClick={() => setOrdering(false)}>
                  <Icon icon={CheckIcon} size="md" />
                  {t("wallets.reorder-done")}
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    className={styles.add}
                    onClick={() => {
                      setOpen(false);
                      navigate(routes.ADDNEWWALLET, { state: { mode: "addnew" } });
                    }}
                  >
                    <Icon icon={PlusIcon} size="md" />
                    {t("wallets.add")}
                  </button>
                  {canOrder && (
                    <button
                      type="button"
                      className={`${styles.add} ${styles.reorder}`}
                      onClick={() => {
                        setMenuFor(null);
                        setOrdering(true);
                      }}
                    >
                      <Icon icon={ArrowUpDownIcon} size="md" />
                      {t("wallets.reorder")}
                    </button>
                  )}
                </>
              )}
            </div>
          </div>,
          document.body,
        )}
      {renaming && (
        <RenameWalletModal
          wallet={renaming}
          onClose={() => setRenaming(null)}
          onSave={async (alias) => {
            await renameWallet(renaming.id, alias);
            setRenaming(null);
          }}
        />
      )}
    </div>
  );
};

type WalletMenuProps = {
  at: MenuAt;
  wallet: WalletType;
  onRename: (w: WalletType) => void;
  onAction: (w: WalletType, action: WalletAction, label: string) => void;
};

/** A wallet's floating menu, words only: rename, its settings, seed, rescan, and delete apart in red. */
const WalletMenu = React.forwardRef<HTMLDivElement, WalletMenuProps>(({ at, wallet, onRename, onAction }, ref) => {
  const { t } = useI18n();
  const item = (action: WalletAction, key: string, danger = false) => (
    <button
      key={action}
      type="button"
      role="menuitem"
      className={`${styles.menuItem} ${danger ? styles.menuDanger : ""}`}
      onClick={() => onAction(wallet, action, t(key))}
    >
      {t(key)}
    </button>
  );
  return (
    <div
      ref={ref}
      className={styles.menu}
      role="menu"
      aria-label={t("wallets.options", { name: wallet.alias })}
      style={{ left: at.x, top: at.y }}
    >
      <button type="button" role="menuitem" className={styles.menuItem} onClick={() => onRename(wallet)}>
        {t("wallets.rename")}
      </button>
      {ACTIONS.map((a) =>
        // A viewing-key wallet has a viewing key and no seed.
        item(
          a.action,
          a.action === "seed" && wallet.creationType === CreationTypeEnum.Ufvk ? "wallets.viewing-key" : a.key,
        ),
      )}
      <div className={styles.menuRule} role="separator" />
      {item("deletewallet", "wallets.delete", true)}
    </div>
  );
});
WalletMenu.displayName = "WalletMenu";

export default WalletSwitcher;
