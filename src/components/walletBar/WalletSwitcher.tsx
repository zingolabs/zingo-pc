import React, { useContext, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";
import { CheckIcon, ChevronsUpDownIcon, PlusIcon, SnowflakeIcon } from "lucide-react";
import { ContextApp } from "../../context/ContextAppState";
import { ServerChainNameEnum, WalletType } from "../appstate";
import { ipcRenderer } from "../../electronBridge";
import { useI18n } from "../../i18n/i18n";
import routes from "../../constants/routes.json";
import Avatar from "../ui/Avatar";
import Icon from "../ui/Icon";
import styles from "./WalletSwitcher.module.css";

/** Past this many wallets the list gets a filter. */
const FILTER_FROM = 6;

const NETWORKS: readonly { chain: ServerChainNameEnum; key: string }[] = [
  { chain: ServerChainNameEnum.mainChainName, key: "settings.value-chainname-main" },
  { chain: ServerChainNameEnum.testChainName, key: "settings.value-chainname-test" },
  { chain: ServerChainNameEnum.regtestChainName, key: "settings.value-chainname-regtest" },
];

type WalletSwitcherProps = {
  navigateToLoadingScreenChangingWallet: () => void;
  /** The collapsed sidebar shows the avatar only. */
  compact?: boolean;
};

/** The current wallet at the top of the sidebar; it opens the list of wallets to switch to or add one. */
const WalletSwitcher = ({ navigateToLoadingScreenChangingWallet, compact = false }: WalletSwitcherProps) => {
  const { currentWallet, wallets, readOnly, openErrorModal } = useContext(ContextApp);
  const { t } = useI18n();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState("");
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
    openErrorModal("Change Wallet", "Opening the new active Wallet selected");
    await ipcRenderer.invoke("saveSettings", { key: "currentwalletid", value: w.id });
    navigateToLoadingScreenChangingWallet();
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
        <Avatar tone={2} name={currentWallet.alias} />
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
                    <button
                      key={w.id}
                      type="button"
                      className={styles.option}
                      aria-current={w.id === currentWallet.id ? "true" : undefined}
                      onClick={() => choose(w)}
                    >
                      <span className={styles.optionName}>{w.alias}</span>
                      <span className={styles.optionSub}>{w.creationType}</span>
                      {w.id === currentWallet.id && <Icon icon={CheckIcon} size="md" className={styles.check} />}
                    </button>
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
    </div>
  );
};

export default WalletSwitcher;
