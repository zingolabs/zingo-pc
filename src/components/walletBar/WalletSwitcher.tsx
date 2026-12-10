import React, { useContext, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";
import {
  CheckIcon,
  ChevronsUpDownIcon,
  EllipsisIcon,
  KeyRoundIcon,
  PencilIcon,
  PlusIcon,
  RotateCwIcon,
  SlidersHorizontalIcon,
  SnowflakeIcon,
  Trash2Icon,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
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
import Icon from "../ui/Icon";
import RenameWalletModal from "./RenameWalletModal";
import { runAfterSwitch, runMenuAction, WalletAction } from "../sideBar/menuBridge";
import styles from "./WalletSwitcher.module.css";

/** Past this many wallets the list gets a filter. */
const FILTER_FROM = 6;

const NETWORKS: readonly { chain: ServerChainNameEnum; key: string }[] = [
  { chain: ServerChainNameEnum.mainChainName, key: "settings.value-chainname-main" },
  { chain: ServerChainNameEnum.testChainName, key: "settings.value-chainname-test" },
  { chain: ServerChainNameEnum.regtestChainName, key: "settings.value-chainname-regtest" },
];

/** What the menu of a wallet in the list offers besides renaming it, in its order. */
const ACTIONS: readonly { action: WalletAction; key: string; icon: LucideIcon; danger?: boolean }[] = [
  { action: "settingswallet", key: "wallets.settings", icon: SlidersHorizontalIcon },
  { action: "seed", key: "wallets.seed", icon: KeyRoundIcon },
  { action: "rescan", key: "wallets.rescan", icon: RotateCwIcon },
  { action: "deletewallet", key: "wallets.delete", icon: Trash2Icon, danger: true },
];

type WalletSwitcherProps = {
  navigateToLoadingScreenChangingWallet: () => void;
  renameWallet: (id: number, alias: string) => Promise<void>;
  /** The collapsed sidebar shows the avatar only. */
  compact?: boolean;
};

/** The current wallet at the top of the sidebar; it opens the list of wallets to switch to or add one. */
const WalletSwitcher = ({
  navigateToLoadingScreenChangingWallet,
  renameWallet,
  compact = false,
}: WalletSwitcherProps) => {
  const { currentWallet, wallets, readOnly, openConfirmModal, totalBalance, info } = useContext(ContextApp);
  const syncAll = useContext(SyncAllContext);
  const { hide } = useDiscreet();
  const { t } = useI18n();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState("");
  /** The wallet whose menu is unfolded in the list. */
  const [menuFor, setMenuFor] = useState<number | null>(null);
  const [renaming, setRenaming] = useState<WalletType | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((o) => !o);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (!open) setMenuFor(null);
  }, [open]);
  const root = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  /** Where the panel floats: under the head, in the window, over the sidebar's edge and the screen beside it. */
  const [at, setAt] = useState<{ top: number; left: number; minWidth: number } | null>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (root.current?.contains(target) || panel.current?.contains(target)) return;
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
    const needle = filter.trim().toLowerCase();
    return NETWORKS.map((n) => ({
      ...n,
      wallets: [...wallets]
        .filter((w: WalletType) => w.chain_name === n.chain)
        .filter((w: WalletType) => !needle || w.alias.toLowerCase().includes(needle))
        .sort((a, b) => a.id - b.id),
    })).filter((g) => g.wallets.length > 0);
  }, [wallets, filter]);

  if (!currentWallet?.id) return null;

  const network = NETWORKS.find((n) => n.chain === currentWallet.chain_name);

  const choose = async (w: WalletType) => {
    setOpen(false);
    if (w.id === currentWallet.id) return;
    await ipcRenderer.invoke("saveSettings", { key: "currentwalletid", value: w.id });
    navigateToLoadingScreenChangingWallet();
  };

  // Only the open wallet's balance is known; the others say how their last
  // Sync all went, or how they were made when it has not reached them.
  const rowSub = (w: WalletType): string => {
    if (w.id === currentWallet.id) {
      return hide(`${Utils.maxPrecisionTrimmed(TotalBalanceClass.total(totalBalance))} ${info.currencyName}`);
    }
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
            {wallets.length > FILTER_FROM && (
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
                      <div className={styles.row}>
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
                              {rowSub(w)}
                              {w.creationType === CreationTypeEnum.Ufvk && (
                                <span className={styles.viewOnly}>
                                  <Icon icon={SnowflakeIcon} size="sm" />
                                  {t("wallets.view-only")}
                                </span>
                              )}
                            </span>
                          </span>
                          {w.id === currentWallet.id && <Icon icon={CheckIcon} size="md" className={styles.check} />}
                        </button>
                        <button
                          type="button"
                          className={styles.more}
                          aria-label={t("wallets.options", { name: w.alias })}
                          aria-expanded={menuFor === w.id}
                          onClick={() => setMenuFor((m) => (m === w.id ? null : w.id))}
                        >
                          <Icon icon={EllipsisIcon} size="sm" />
                        </button>
                      </div>
                      {menuFor === w.id && (
                        <div className={styles.menu} role="group" aria-label={t("wallets.options", { name: w.alias })}>
                          <button
                            type="button"
                            className={styles.menuItem}
                            onClick={() => {
                              setOpen(false);
                              setRenaming(w);
                            }}
                          >
                            <Icon icon={PencilIcon} size="sm" />
                            {t("wallets.rename")}
                          </button>
                          {ACTIONS.map((a) => {
                            // A viewing-key wallet has a viewing key and no seed.
                            const key =
                              a.action === "seed" && w.creationType === CreationTypeEnum.Ufvk
                                ? "wallets.viewing-key"
                                : a.key;
                            return (
                              <button
                                key={a.action}
                                type="button"
                                className={[styles.menuItem, a.danger ? styles.menuDanger : ""]
                                  .filter(Boolean)
                                  .join(" ")}
                                onClick={() => act(w, a.action, t(key))}
                              >
                                <Icon icon={a.icon} size="sm" />
                                {t(key)}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </React.Fragment>
                  ))}
                </div>
              ))}
            </div>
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

export default WalletSwitcher;
