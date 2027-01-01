import React, { useContext, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useLocation } from "react-router-dom";
import { useUnseenCount } from "./useUnseenCount";
import styles from "./Sidebar.module.css";
import cstyles from "../common/Common.module.css";
import routes from "../../constants/routes.json";
import { SyncAllContext } from "../../syncAll";
import { parseZcashURITargets, ZcashURITarget } from "../../utils/uris";
import PayURIModal from "./components/PayURIModal";
import SidebarMenuItem from "./components/SidebarMenuItem";
import { ContextApp } from "../../context/ContextAppState";
import MixnetModal from "./components/MixnetModal";
import { VersionDot, VersionStatus } from "./components/VersionStatus";
import logo from "../../assets/img/logobig.png";
import { WalletSwitcher } from "../walletBar";
import { ServerHealthLine } from "../serverHealthLine";
import IconButton from "../ui/IconButton";
import MixnetIcon, { MixnetPhase, mixnetPhase } from "../ui/MixnetIcon";
import { isOffline } from "../../utils/isOffline";
import { useI18n } from "../../i18n/i18n";
import APP_VERSION from "../../version";
import { ServerChainNameEnum, WalletType } from "../appstate";
import { onMenuAction, runMenuAction, takeAfterSwitch } from "./menuBridge";
import { ironwoodReady } from "../../constants/ironwood";
import { SeedPhraseModal } from "../seedBackup";

import { ipcRenderer } from "../../electronBridge";
import { migrationOffered } from "../orchardMigration/migrationOffered";
import { LockIcon, PanelLeftCloseIcon, PanelLeftOpenIcon } from "lucide-react";
import {
  ZingoContacts,
  ZingoHistory,
  ZingoHome,
  ZingoMessages,
  ZingoReceive,
  ZingoSend,
  ZingoSettings,
  ZingoSwap,
} from "./SidebarIcons";

type SidebarProps = {
  doRescan: () => void;
  navigateToLoadingScreenChangingWallet: () => void;
  renameWallet: (id: number, alias: string) => Promise<void>;
  /** Stores the order of one network's wallets, by id. */
  orderWallets: (ids: number[]) => Promise<void>;
  /** Absent where the system has no authentication to unlock with. */
  lockApp?: () => void;
};

const NYM_TONE: Record<MixnetPhase, string> = {
  ready: styles.toneNym,
  connecting: styles.toneConnecting,
  retrying: styles.toneWarn,
  lost: styles.toneErr,
};

/** The keys of settings.nym-status. */
const NYM_STATUS_KEYS = ["ready", "bootstrapping", "retrying", "unattached", "died", "off"];

/** A shortcut as this system writes it: Ctrl+Shift, or the Mac's symbols. */
const shortcut = (key: string): string =>
  navigator.platform.toLowerCase().includes("mac") ? `\u2318\u21e7${key}` : `Ctrl+Shift+${key}`;

const Sidebar: React.FC<SidebarProps> = ({
  doRescan,
  navigateToLoadingScreenChangingWallet,
  renameWallet,
  orderWallets,
  lockApp,
}) => {
  const { t } = useI18n();
  /** Collapsed to icons; for this session only. */
  const [rail, setRail] = useState<boolean>(false);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === "b") {
        e.preventDefault();
        setRail((r) => !r);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  useEffect(() => {
    if (!lockApp) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === "l") {
        e.preventDefault();
        lockApp();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [lockApp]);
  const navigate = useNavigate();
  const location = useLocation();
  const context = useContext(ContextApp);
  const {
    readOnly,
    birthday,
    setSendTo,
    openErrorModal,
    currentWallet,
    currentWalletOpenError,
    wallets,
    mixnetView,
    messages,
    valueTransfers,
    info,
  } = context;
  /** Counted only once the wallet is open: the lists empty while one loads. */
  const badgeWallet =
    currentWallet && !currentWalletOpenError && location.pathname !== routes.LOADING ? currentWallet.id : undefined;
  const memos = useMemo(() => messages.filter((vt) => !!vt.memos && vt.memos.join("") !== ""), [messages]);
  const newMemos = useUnseenCount("messages", badgeWallet, memos, location.pathname === routes.MESSAGES);
  const newTransfers = useUnseenCount("history", badgeWallet, valueTransfers, location.pathname === routes.HISTORY);
  const offline: boolean = isOffline(currentWallet);
  const nymPhase = mixnetPhase(mixnetView.statusKey);
  const nymStatusKey = mixnetView.statusKey.replace("mixnet.status.", "");
  const nymStatus: string = t(
    `settings.nym-status.${NYM_STATUS_KEYS.includes(nymStatusKey) ? nymStatusKey : "unknown"}`,
  );

  // Taken Offline while on a screen that spends: there is nothing to do there.
  useEffect(() => {
    if (offline && (location.pathname === routes.SEND || location.pathname === routes.SWAP)) {
      navigate(routes.DASHBOARD);
    }
  }, [offline, location.pathname, navigate]);

  const [payURIModalIsOpen, setPayURIModalIsOpen] = useState<boolean>(false);
  const [payURIModalInputValue, setPayURIModalInputValue] = useState<string | undefined>(undefined);

  const [mixnetModalIsOpen, setMixnetModalIsOpen] = useState<boolean>(false);
  const [seedModalIsOpen, setSeedModalIsOpen] = useState<boolean>(false);

  const currentWalletRef = useRef<WalletType | null>(null);
  const currentWalletOpenErrorRef = useRef<string>("");
  const walletsRef = useRef<WalletType[]>([]);
  const syncAll = useContext(SyncAllContext);
  const syncAllRef = useRef(syncAll);
  syncAllRef.current = syncAll;
  const readOnlyRef = useRef<boolean>(false);
  const birthdayRef = useRef<number>(birthday);
  const doRescanRef = useRef<() => void>(doRescan);
  const infoRef = useRef(info);
  infoRef.current = info;
  const payURIRef = useRef<(uri: string) => Promise<void>>(async () => {});
  // Stores a zcash: URI that arrived via IPC before the wallet was ready.
  const pendingUriRef = useRef<string | null>(null);

  useEffect(() => {
    currentWalletRef.current = currentWallet;
  }, [currentWallet]);
  useEffect(() => {
    currentWalletOpenErrorRef.current = currentWalletOpenError;
  }, [currentWalletOpenError]);
  useEffect(() => {
    walletsRef.current = wallets;
  }, [wallets]);
  useEffect(() => {
    readOnlyRef.current = readOnly;
  }, [readOnly]);
  // The menu's Migration entry follows the open wallet.
  const migrationInMenu: boolean = !currentWalletOpenError && migrationOffered(info, readOnly);
  useEffect(() => {
    ipcRenderer
      .invoke("menu:migration", migrationInMenu)
      .catch((error: unknown) => console.log(`Sidebar: menu:migration failed: ${error}`));
  }, [migrationInMenu]);
  useEffect(() => {
    birthdayRef.current = birthday;
  }, [birthday]);
  useEffect(() => {
    doRescanRef.current = doRescan;
  }, [doRescan]);

  // Consume any pending zcash: URI once the app knows its wallet state.
  // Fires when: wallet finishes loading (go to Send) or no wallets configured (show error).
  useEffect(() => {
    // currentWallet starts as `{} as WalletType`; a real wallet always has an id.
    const walletReady = !!currentWallet?.id && !currentWalletOpenError && !readOnly;
    const noWallets = currentWallet === null && wallets.length === 0;
    const readOnlyWallet = !!currentWallet?.id && !currentWalletOpenError && readOnly;

    if (!walletReady && !noWallets && !readOnlyWallet) return;

    const consumePending = async () => {
      // Claim the URI: local ref first, then main process (cold start).
      const uri: string | null = pendingUriRef.current ?? (await ipcRenderer.invoke("get-pending-uri"));
      pendingUriRef.current = null;

      if (!uri) return;

      if (noWallets) {
        openErrorModal("Pay URI", "No wallet configured. Please add a wallet before using a payment link.");
        return;
      }

      if (readOnlyWallet) {
        openErrorModal("Pay URI", "This is a watch-only wallet. It cannot send transactions.");
        return;
      }

      payURIRef.current(uri);
    };

    consumePending();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentWallet, currentWalletOpenError, wallets]);

  // Handle menu items
  useEffect(() => {
    // `on` hands back the disposer, which is the only thing that can cancel
    // the subscription: contextBridge proxies every function on the way across,
    // so nothing named from here would be recognised on the other side.
    //
    // Until it did, removal silently removed nothing and a flag was kept so
    // that listeners which could not be unregistered would at least no-op.
    // They are unregistered now, so there is nothing left to silence.

    // About
    const about = (_event: any) => {
      openErrorModal(
        "Zingo PC",
        <div className={cstyles.verticalflex}>
          <div className={cstyles.margintoplarge}>Zingo PC v{APP_VERSION}</div>
          <div className={cstyles.margintoplarge}>Built with Electron. Copyright (c) 2026, ZingoLabs.</div>
          <div className={cstyles.margintoplarge}>
            The MIT License (MIT) Copyright (c) 2026 ZingoLabs
            <br />
            <br />
            Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated
            documentation files (the &quot;Software&quot;), to deal in the Software without restriction, including
            without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
            copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the
            following conditions:
            <br />
            <br />
            The above copyright notice and this permission notice shall be included in all copies or substantial
            portions of the Software.
            <br />
            <br />
            THE SOFTWARE IS PROVIDED &quot;AS IS&quot;, WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT
            NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN
            NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER
            IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE
            USE OR OTHER DEALINGS IN THE SOFTWARE.
          </div>
        </div>,
      );
    };

    const payuri = (_event: any, uri: string) => {
      if (!uri) {
        // Manual path (menu / Settings): open modal so the user can type the URI.
        openPayURIModal("");
        return;
      }
      // External link path: go directly to Send, no intermediate modal.
      if (currentWalletRef.current === null && walletsRef.current.length === 0) {
        openErrorModal("Pay URI", "No wallet configured. Please add a wallet before using a payment link.");
      } else if (readOnlyRef.current) {
        openErrorModal("Pay URI", "This is a watch-only wallet. It cannot send transactions.");
      } else if (currentWalletRef.current?.id && !currentWalletOpenErrorRef.current) {
        payURIRef.current(uri);
      } else {
        // Wallet still loading: park until ready.
        pendingUriRef.current = uri;
      }
    };

    const blockexplorer = (_event: any) => {
      navigate(routes.SETTINGS, { state: { tab: "explorers" } });
    };

    const fiatcurrency = (_event: any) => {
      navigate(routes.SETTINGS, { state: { tab: "general" } });
    };

    // Export Seed
    const seed = async (_event: any) => {
      if (!currentWalletRef.current || !!currentWalletOpenErrorRef.current) {
        openErrorModal("Wallet Seed Phrase/Viewing Key", "There is not an active Wallet to perform the action.");
        return;
      }

      // A wallet whose seed was never checked goes through the backup, which shows it too.
      if (!readOnlyRef.current && currentWalletRef.current.backedUp === false) {
        navigate(routes.SEEDBACKUP);
        return;
      }
      setSeedModalIsOpen(true);
    };

    const rescan = async (_event: any) => {
      if (!currentWalletRef.current || !!currentWalletOpenErrorRef.current) {
        openErrorModal("Rescan Wallet", "There is not an active Wallet to perform the action.");
      } else {
        doRescanRef.current();
      }
    };

    const syncallwallets = (_event: any) => {
      // A run already going, or finished and not yet put away, is shown
      // rather than asked about again.
      if (syncAllRef.current.phase !== "idle") {
        navigate(routes.SYNCALL);
        return;
      }
      if (walletsRef.current.length === 0) {
        openErrorModal("Sync all Wallets", "There are no wallets to sync.");
        return;
      }
      // The dialog asks first; once started, the banner takes it from here,
      // on whichever screen the user is.
      navigate(routes.SYNCALL, { state: { confirm: true } });
    };

    const addnewwallet = (_event: any) => {
      navigate(routes.ADDNEWWALLET, { state: { mode: "addnew" } });
    };

    const settingswallet = (_event: any) => {
      if (!currentWalletRef.current || !!currentWalletOpenErrorRef.current) {
        openErrorModal("Wallet Settings", "There is not an active Wallet to perform the action.");
      } else {
        navigate(routes.ADDNEWWALLET, { state: { mode: "settings" } });
      }
    };

    const insight = (_event: any) => {
      if (!currentWalletRef.current || !!currentWalletOpenErrorRef.current) {
        openErrorModal("Financial Insight", "There is not an active Wallet to perform the action.");
      } else {
        navigate(routes.INSIGHT);
      }
    };

    const deletewallet = (_event: any) => {
      if (!currentWalletRef.current) {
        openErrorModal("Delete Wallet", "There is not an active Wallet to perform the action.");
      } else {
        navigate(routes.ADDNEWWALLET, { state: { mode: "delete" } });
      }
    };

    const mixnetsettings = (_event: any) => {
      setMixnetModalIsOpen(true);
    };

    // A viewing-key wallet has no seed to write down and cannot spend, so it cannot migrate.
    const spendingWallet = (title: string): boolean => {
      if (!currentWalletRef.current || !!currentWalletOpenErrorRef.current) {
        openErrorModal(title, "There is not an active Wallet to perform the action.");
        return false;
      }
      if (readOnlyRef.current) {
        openErrorModal(title, "This is a watch-only wallet. It cannot perform this action.");
        return false;
      }
      return true;
    };

    const backupseed = (_event: any) => {
      if (spendingWallet("Back up seed phrase")) navigate(routes.SEEDBACKUP);
    };

    // Before NU6.3 the wizard only simulates.
    const migration = (_event: any) => {
      if (!spendingWallet("Ironwood migration")) return;
      const { nu63ActivationHeight, walletHeight } = infoRef.current;
      navigate(routes.MIGRATION, {
        state: ironwoodReady(nu63ActivationHeight, walletHeight) ? {} : { simulation: true },
      });
    };

    const subscriptions = [
      ipcRenderer.on("about", about),
      ipcRenderer.on("payuri", payuri),
      ipcRenderer.on("blockexplorer", blockexplorer),
      ipcRenderer.on("fiatcurrency", fiatcurrency),
      ipcRenderer.on("seed", seed),
      ipcRenderer.on("rescan", rescan),
      ipcRenderer.on("syncallwallets", syncallwallets),
      ipcRenderer.on("addnewwallet", addnewwallet),
      ipcRenderer.on("settingswallet", settingswallet),
      ipcRenderer.on("deletewallet", deletewallet),
      ipcRenderer.on("mixnet-settings", mixnetsettings),
      ipcRenderer.on("insight", insight),
      ipcRenderer.on("backupseed", backupseed),
      ipcRenderer.on("migration", migration),
    ];

    // The same actions, started from a screen: Settings' tools.
    const fromScreens = {
      about,
      payuri: () => payuri(null, ""),
      seed,
      "mixnet-settings": mixnetsettings,
      insight,
      syncallwallets,
      rescan,
      settingswallet,
      deletewallet,
      backupseed,
      migration,
    };
    subscriptions.push(onMenuAction((action) => fromScreens[action](null)));

    return () => subscriptions.forEach((cancel) => cancel());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // An action asked for on another wallet runs once the switch has opened it,
  // or failed to: deleting a wallet that will not open is still possible.
  const landedWallet = location.pathname !== routes.LOADING ? currentWallet?.id : undefined;
  useEffect(() => {
    if (landedWallet === undefined) return;
    const action = takeAfterSwitch(landedWallet);
    if (action) runMenuAction(action);
  }, [landedWallet]);

  const openPayURIModal = (defaultValue: string | null) => {
    setPayURIModalInputValue(defaultValue || "");
    setPayURIModalIsOpen(true);
  };

  const closePayURIModal = () => {
    setPayURIModalIsOpen(false);
  };

  /** Loads a request into Send and opens it; answers with what is wrong with it, or "". */
  const payURI = async (uri: string): Promise<string> => {
    if (!uri || uri === "") {
      return "URI was not found or invalid";
    }

    // Every recipient the request names: a ZIP 321 URI may carry several, and
    // the Send screen takes them as one batch.
    const parsedUri: string | ZcashURITarget[] = await parseZcashURITargets(
      uri,
      currentWallet ? currentWallet.chain_name : "",
    );
    if (typeof parsedUri === "string") {
      if (!parsedUri || parsedUri.toLowerCase().startsWith("error")) {
        return parsedUri || "URI was not found or invalid";
      }
      setSendTo({ address: parsedUri });
    } else {
      setSendTo(parsedUri);
    }

    // Offline has no Send to open: the request waits there for a server.
    if (offline) return t("server.offline-link");
    navigate(routes.SEND);
    return "";
  };

  // A link from outside has no dialog to answer in.
  const payURIFromLink = async (uri: string) => {
    const problem = await payURI(uri);
    if (problem) openErrorModal("URI Error", problem);
  };

  // Keep the ref pointing at the latest closure so the IPC handler never goes stale.
  payURIRef.current = payURIFromLink;

  const walletReady = currentWallet !== null && !currentWalletOpenError;

  return (
    <aside className={`${styles.sidebar} ${rail ? styles.rail : ""}`} aria-label={t("sidebar.main")}>
      <PayURIModal
        initialValue={payURIModalInputValue}
        isOpen={payURIModalIsOpen}
        onClose={closePayURIModal}
        onSubmit={payURI}
      />

      <MixnetModal modalIsOpen={mixnetModalIsOpen} closeModal={() => setMixnetModalIsOpen(false)} />
      {seedModalIsOpen && (
        <SeedPhraseModal
          onClose={() => setSeedModalIsOpen(false)}
          withSeed={!readOnly}
          birthday={birthday}
          backedUp={currentWallet?.backedUp === true}
          onVerifyAgain={() => {
            setSeedModalIsOpen(false);
            navigate(routes.SEEDBACKUP, { state: { step: "confirm" } });
          }}
          onBackUp={() => {
            setSeedModalIsOpen(false);
            navigate(routes.SEEDBACKUP);
          }}
        />
      )}

      <div className={styles.header}>
        <div className={styles.brand}>
          <span className={styles.brandMarkWrap}>
            <img src={logo} alt="" className={styles.brandMark} />
            {rail && <VersionDot />}
          </span>
          {!rail && (
            <span className={styles.brandText}>
              <span className={styles.brandWord}>Zingo PC</span>
              <span className={styles.brandVersion}>
                v{APP_VERSION}
                <VersionStatus />
              </span>
            </span>
          )}
        </div>
        <IconButton
          icon={rail ? PanelLeftOpenIcon : PanelLeftCloseIcon}
          label={`${rail ? t("sidebar.expand") : t("sidebar.collapse")} (${shortcut("B")})`}
          onClick={() => setRail((r) => !r)}
        />
      </div>

      <WalletSwitcher
        compact={rail}
        navigateToLoadingScreenChangingWallet={navigateToLoadingScreenChangingWallet}
        renameWallet={renameWallet}
        orderWallets={orderWallets}
      />

      <nav className={styles.nav}>
        <SidebarMenuItem
          name={t("dashboard.title")}
          routeName={routes.DASHBOARD}
          currentRoute={location.pathname}
          iconname={ZingoHome}
          compact={rail}
        />
        {!readOnly && walletReady && !offline && (
          <SidebarMenuItem
            name={t("send.title")}
            routeName={routes.SEND}
            currentRoute={location.pathname}
            iconname={ZingoSend}
            compact={rail}
          />
        )}
        {walletReady && (
          <SidebarMenuItem
            name={t("receive.title")}
            routeName={routes.RECEIVE}
            currentRoute={location.pathname}
            iconname={ZingoReceive}
            compact={rail}
          />
        )}
        {/* Two reasons the entry can be absent rather than dead. SwapKit routes
            none of our providers off mainnet, and a swap's deposit is a spend,
            which a viewing-key wallet cannot make. */}
        {walletReady && !readOnly && !offline && currentWallet.chain_name === ServerChainNameEnum.mainChainName && (
          <SidebarMenuItem
            name={t("swap.title")}
            routeName={routes.SWAP}
            currentRoute={location.pathname}
            iconname={ZingoSwap}
            compact={rail}
          />
        )}
        {walletReady && (
          <SidebarMenuItem
            name={t("history.title")}
            routeName={routes.HISTORY}
            currentRoute={location.pathname}
            iconname={ZingoHistory}
            compact={rail}
            badge={newTransfers}
          />
        )}
        {walletReady && (
          <SidebarMenuItem
            name={t("messages.title")}
            routeName={routes.MESSAGES}
            currentRoute={location.pathname}
            iconname={ZingoMessages}
            compact={rail}
            badge={newMemos}
          />
        )}
        <SidebarMenuItem
          name={t("addressbook.title")}
          routeName={routes.ADDRESSBOOK}
          currentRoute={location.pathname}
          iconname={ZingoContacts}
          compact={rail}
        />
      </nav>

      <div className={styles.bottom}>
        {currentWallet && (
          <div className={styles.tiles}>
            {/* The health of a server this wallet never reached is not a fact worth asserting. */}
            {!!currentWallet.id && !currentWalletOpenError && <ServerHealthLine compact={rail} />}
            <button
              type="button"
              className={`${styles.tile} ${offline ? "" : NYM_TONE[nymPhase]}`}
              onClick={() => setMixnetModalIsOpen(true)}
              title={[`Nym Mixnet \u2014 ${nymStatus}`, mixnetView.narration].filter(Boolean).join("\n")}
              aria-label="Nym mixnet settings"
            >
              <MixnetIcon phase={offline ? "off" : nymPhase} />
              {!rail && (
                <span className={styles.tileText}>
                  <span className={styles.tileTitle}>Nym</span>
                  <span className={styles.tileSub}>{t(offline ? "sidebar.nym-off" : `sidebar.nym-${nymPhase}`)}</span>
                </span>
              )}
            </button>
          </div>
        )}
        <div className={styles.settingsLine}>
          <SidebarMenuItem
            name={t("settings.title")}
            routeName={routes.SETTINGS}
            currentRoute={location.pathname}
            iconname={ZingoSettings}
            compact={rail}
          />
          {lockApp && (
            <IconButton
              icon={LockIcon}
              label={`${t("sidebar.lock")} (${shortcut("L")})`}
              className={styles.lock}
              onClick={lockApp}
            />
          )}
        </div>
      </div>
    </aside>
  );
};

export default Sidebar;
