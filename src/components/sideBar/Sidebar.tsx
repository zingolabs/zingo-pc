import React, { ReactElement, useContext, useEffect, useRef, useState } from "react";
import { useNavigate, useLocation } from "react-router-dom";
import styles from "./Sidebar.module.css";
import cstyles from "../common/Common.module.css";
import routes from "../../constants/routes.json";
import { SyncAllContext, syncAllOrder } from "../../syncAll";
import { SyncAllNotice } from "../syncAllWallets";
import { parseZcashURITargets, ZcashURITarget } from "../../utils/uris";
import PayURIModal from "./components/PayURIModal";
import SidebarMenuItem from "./components/SidebarMenuItem";
import { ContextApp } from "../../context/ContextAppState";
import { MixnetView } from "../../rpc/components/mixnetPresenter";
import MixnetModal from "./components/MixnetModal";
import logo from "../../assets/img/logobig.png";
import { WalletSwitcher } from "../walletBar";
import { ServerHealthLine } from "../serverHealthLine";
import IconButton from "../ui/IconButton";
import { useI18n } from "../../i18n/i18n";
import APP_VERSION from "../../version";
import { ServerChainNameEnum, WalletType } from "../appstate";
import { onMenuAction } from "./menuBridge";
import { useCopy } from "../common/useCopy";

import { ipcRenderer } from "../../electronBridge";
import {
  ArrowRightLeftIcon,
  BookUserIcon,
  CheckIcon,
  CircleXIcon,
  DownloadIcon,
  HouseIcon,
  ListIcon,
  MessagesSquareIcon,
  PanelLeftCloseIcon,
  PanelLeftOpenIcon,
  RefreshCwIcon,
  SendIcon,
  SettingsIcon,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";

type SeedUfvkModalContentProps = {
  withSeed: boolean;
  birthday: number | undefined;
};

type RevealAnswer = { revealed: boolean; seed?: string; ufvk?: string };

/**
 * Opens with nothing on screen. The seed and the viewing key are read only when
 * the person presses the button (the main process asks first), and they live in
 * this component's state alone: closing the modal unmounts it and drops them.
 */
const SeedUfvkModalContent: React.FC<SeedUfvkModalContentProps> = ({ withSeed, birthday }) => {
  const [secrets, setSecrets] = useState<{ seed: string; ufvk: string } | null>(null);
  const [busy, setBusy] = useState<boolean>(false);
  const [error, setError] = useState<string>("");
  const mounted = useRef<boolean>(true);
  useEffect(
    () => () => {
      mounted.current = false;
    },
    [],
  );

  const reveal = async () => {
    setBusy(true);
    setError("");
    try {
      const answer: RevealAnswer = await ipcRenderer.invoke("secrets:reveal", withSeed);
      if (mounted.current && answer?.revealed) setSecrets({ seed: answer.seed ?? "", ufvk: answer.ufvk ?? "" });
    } catch (e) {
      if (mounted.current) setError(`${e}`);
    } finally {
      if (mounted.current) setBusy(false);
    }
  };

  if (!secrets) {
    return (
      <div className={cstyles.verticalflex} style={{ alignItems: "center", gap: 12 }}>
        <div style={{ textAlign: "center" }}>
          {withSeed
            ? "Anyone who sees the seed phrase can spend your funds. Make sure nobody is looking at your screen."
            : "Anyone who sees the viewing key can see all your transactions and balance."}
        </div>
        {!!error && <div style={{ color: "#ff6b6b" }}>{error}</div>}
        <button type="button" className={cstyles.primarybutton} disabled={busy} onClick={reveal}>
          {withSeed ? "Show seed phrase / viewing key" : "Show viewing key"}
        </button>
      </div>
    );
  }

  return <SeedUfvkDetails seedStr={secrets.seed} ufvkStr={secrets.ufvk} birthday={birthday} />;
};

// The revealed values, in their own component because the inline copy feedback
// for UFVK / birthday relies on useCopy() hooks. Seed phrase is intentionally
// NOT copyable to the clipboard — see the note in the JSX.
type SeedUfvkDetailsProps = {
  seedStr: string;
  ufvkStr: string;
  birthday: number | undefined;
};

const SeedUfvkDetails: React.FC<SeedUfvkDetailsProps> = ({ seedStr, ufvkStr, birthday }) => {
  const { copied: ufvkCopied, copy: copyUfvk } = useCopy(1500);
  const { copied: birthdayCopied, copy: copyBirthday } = useCopy(1500);
  const birthdayStr = String(birthday ?? "");

  // Each sensitive value (seed, UFVK, birthday) lives inside this card so it's
  // visually distinct from the surrounding explanatory text. Thin accent border
  // and a slightly smaller font keep the data legible without dominating.
  // The box each of these three values sits in: the seed phrase, the viewing
  // key and the birthday.
  //
  // Little space above, plenty below. The label belongs to the box under it and
  // should read as attached to it; what needs the room is the gap to whatever
  // comes next, so the three do not run together into one column of boxes.
  const dataBoxStyle: React.CSSProperties = {
    border: "1px solid var(--color-primary)",
    borderRadius: 4,
    padding: 12,
    marginTop: 2,
    marginBottom: 16,
    fontSize: "0.85em",
  };

  return (
    <div className={cstyles.verticalflex}>
      {!!seedStr && (
        <>
          <div style={{ textAlign: "center" }}>
            This is your wallet&rsquo;s seed phrase. It can be used to recover your entire wallet. PLEASE KEEP IT SAFE!
          </div>
          {/* Seed phrase is intentionally NOT copyable to the system clipboard:
              any other process running as this user can read the clipboard,
              which would expose spend authority. */}
          <div style={{ textAlign: "center", color: "#ff6b6b", fontWeight: "bolder", marginTop: 6 }}>
            Write this seed phrase down by hand. Do not copy it to the clipboard.
          </div>
          <div
            style={{
              ...dataBoxStyle,
              textAlign: "center",
              wordBreak: "break-word",
              fontFamily: "var(--font-mono)",
              fontWeight: "bolder",
            }}
          >
            {seedStr}
          </div>
        </>
      )}
      {!!ufvkStr && (
        <>
          <div style={{ textAlign: "center" }}>
            This is your wallet&rsquo;s unified full viewing key. It can be used to recover your entire wallet. PLEASE
            KEEP IT SAFE!
          </div>
          <div
            style={{
              display: "flex",
              justifyContent: "center",
              gap: 8,
              alignItems: "baseline",
              marginTop: 10,
            }}
          >
            <span style={{ color: "white", fontWeight: "bolder" }}>Unified Full Viewing Key</span>
            {ufvkCopied && <span className={cstyles.highlight}>Copied!</span>}
          </div>

          <button
            type="button"
            aria-label="Copy viewing key"
            style={{
              ...dataBoxStyle,
              background: "none",
              border: "none",
              font: "inherit",
              // A button inherits neither, and the platform default for both is
              // meant for a grey chrome button rather than this dark panel.
              color: "inherit",
              cursor: "pointer",
              textAlign: "center",
              wordBreak: "break-word",
              fontFamily: "var(--font-mono)",
              fontWeight: "bolder",
            }}
            onClick={() => copyUfvk(ufvkStr)}
          >
            {ufvkStr}
          </button>
        </>
      )}
      <div
        style={{
          display: "flex",
          justifyContent: "center",
          gap: 8,
          alignItems: "baseline",
        }}
      >
        <span style={{ color: "white", fontWeight: "bolder" }}>Birthday</span>
        {birthdayCopied && <span className={cstyles.highlight}>Copied!</span>}
      </div>
      <button
        type="button"
        aria-label="Copy birthday"
        style={{
          ...dataBoxStyle,
          background: "none",
          border: "none",
          font: "inherit",
          color: "inherit",
          marginBottom: 0,
          alignSelf: "center",
          minWidth: 120,
          cursor: "pointer",
          textAlign: "center",
          fontFamily: "var(--font-mono)",
          fontWeight: "bolder",
        }}
        onClick={() => copyBirthday(birthdayStr)}
      >
        {birthdayStr}
      </button>
    </div>
  );
};

type SidebarProps = {
  doRescan: () => void;
  navigateToLoadingScreenChangingWallet: () => void;
};

type StatusTone = "ok" | "warn" | "err";

const toneClass: Record<StatusTone, string> = { ok: styles.ok, warn: styles.warn, err: styles.err };

// The Sidebar's compact Mixnet Mode line: colour, icon, and label for the
// current view. Mirrors the sync-status blocks it sits beside.
function mixnetIndicator(view: MixnetView): {
  tone: StatusTone;
  icon: LucideIcon;
  label: string;
  hint?: string;
} {
  switch (view.statusKey) {
    case "mixnet.status.ready":
      return { tone: "ok", icon: CheckIcon, label: "Mixnet ready" };
    case "mixnet.status.bootstrapping":
      return { tone: "warn", icon: RefreshCwIcon, label: "Mixnet connecting" };
    case "mixnet.status.retrying":
      return { tone: "err", icon: RefreshCwIcon, label: "Mixnet unreachable, retrying" };
    case "mixnet.status.off":
      return { tone: "warn", icon: CircleXIcon, label: "Mixnet off (clearnet)" };
    case "mixnet.status.died":
      return {
        tone: "err",
        icon: CircleXIcon,
        label: "Mixnet died",
        hint: "Click to restart",
      };
    default:
      return { tone: "err", icon: CircleXIcon, label: "Mixnet unavailable" };
  }
}

const Sidebar: React.FC<SidebarProps> = ({ doRescan, navigateToLoadingScreenChangingWallet }) => {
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
  const navigate = useNavigate();
  const location = useLocation();
  const context = useContext(ContextApp);
  const {
    info,
    verificationProgress,
    syncingStatus,
    readOnly,
    birthday,
    setSendTo,
    openErrorModal,
    currentWallet,
    currentWalletOpenError,
    wallets,
    mixnetView,
    messages,
  } = context;
  const memoCount: number = messages.filter((vt) => !!vt.memos && vt.memos.join("") !== "").length;
  const mixnetInd = mixnetIndicator(mixnetView);

  const [payURIModalIsOpen, setPayURIModalIsOpen] = useState<boolean>(false);
  const [payURIModalInputValue, setPayURIModalInputValue] = useState<string | undefined>(undefined);

  const [mixnetModalIsOpen, setMixnetModalIsOpen] = useState<boolean>(false);

  const currentWalletRef = useRef<WalletType | null>(null);
  const currentWalletOpenErrorRef = useRef<string>("");
  const walletsRef = useRef<WalletType[]>([]);
  const syncAll = useContext(SyncAllContext);
  const syncAllRef = useRef(syncAll);
  syncAllRef.current = syncAll;
  const openConfirmModalRef = useRef(context.openConfirmModal);
  openConfirmModalRef.current = context.openConfirmModal;
  const readOnlyRef = useRef<boolean>(false);
  const birthdayRef = useRef<number>(birthday);
  const doRescanRef = useRef<() => void>(doRescan);
  const payURIRef = useRef<(uri: string) => Promise<void>>(async () => {});
  // Stores a zcash: URI that arrived via IPC before the wallet was ready.
  const pendingUriRef = useRef<string | null>(null);

  let stateSync: string = "";
  let progress: string = "";
  if (info.latestBlock) {
    if (syncingStatus.stopped) {
      // No session is running and none is being started: the heights below are
      // the last a session reached, and the tick beside them would be claiming
      // the wallet is level with a chain it has stopped following.
      stateSync = "STOPPED";
    } else if (verificationProgress) {
      if (verificationProgress === 100) {
        stateSync = "CONNECTED";
        progress = "100";
      } else {
        stateSync = "SYNCING";
        progress = verificationProgress.toString();
      }
    } else {
      // no verification progress fetched
      stateSync = "CONNECTING";
    }
  } else {
    // no server latest block
    stateSync = "DISCONNECTED";
  }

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
        // Manual path (menu / Ctrl+P): open modal so the user can type the URI.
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

      openErrorModal(
        "Wallet Seed Phrase / Viewing Key",
        <SeedUfvkModalContent withSeed={!readOnlyRef.current} birthday={birthdayRef.current} />,
      );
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
      // The banner under the wallet bar takes it from here, on whichever
      // screen the user is.
      openConfirmModalRef.current("Sync all Wallets", <SyncAllNotice />, () => {
        syncAllRef.current.start(syncAllOrder(walletsRef.current));
      });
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
    ];

    // The same actions, started from a screen: Settings' tools.
    const fromScreens = {
      about,
      payuri: () => payuri(null, ""),
      seed,
      "mixnet-settings": mixnetsettings,
      insight,
      syncallwallets,
    };
    subscriptions.push(onMenuAction((action) => fromScreens[action](null)));

    return () => subscriptions.forEach((cancel) => cancel());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const openPayURIModal = (defaultValue: string | null) => {
    const _uriModalInputValue: string = defaultValue || "";
    setPayURIModalIsOpen(true);
    setPayURIModalInputValue(_uriModalInputValue);
  };

  const setPayURIInputValue = (_uriModalInputValue: string) => {
    setPayURIModalInputValue(_uriModalInputValue);
  };

  const closePayURIModal = () => {
    setPayURIModalIsOpen(false);
  };

  const payURI = async (uri: string) => {
    const errTitle: string = "URI Error";
    const getErrorBody = (explain: string): ReactElement => {
      return (
        <div>
          <span>{explain}</span>
          <br />
        </div>
      );
    };

    if (!uri || uri === "") {
      openErrorModal(errTitle, getErrorBody("URI was not found or invalid"));
      return;
    }

    // Every recipient the request names: a ZIP 321 URI may carry several, and
    // the Send screen takes them as one batch.
    const parsedUri: string | ZcashURITarget[] = await parseZcashURITargets(
      uri,
      currentWallet ? currentWallet.chain_name : "",
    );
    if (typeof parsedUri === "string") {
      if (!parsedUri || parsedUri.toLowerCase().startsWith("error")) {
        openErrorModal(errTitle, getErrorBody(parsedUri));
        return;
      } else {
        setSendTo({ address: parsedUri });
      }
    } else {
      setSendTo(parsedUri);
    }

    navigate(routes.SEND);
  };

  // Keep the ref pointing at the latest closure so the IPC handler never goes stale.
  payURIRef.current = payURI;

  const syncLine: { tone: StatusTone; title: React.ReactNode; detail?: React.ReactNode } | undefined =
    stateSync === "CONNECTED"
      ? {
          tone: info.latestBlock === info.walletHeight ? "ok" : "warn",
          title: info.walletHeight,
          detail:
            info.latestBlock > info.walletHeight
              ? `(${info.latestBlock - info.walletHeight} blocks behind)`
              : undefined,
        }
      : stateSync === "STOPPED"
        ? { tone: "warn", title: "Not syncing", detail: info.walletHeight }
        : stateSync === "SYNCING"
          ? { tone: "warn", title: "Syncing", detail: `${progress}%` }
          : stateSync === "DISCONNECTED"
            ? { tone: "err", title: "Not Connected" }
            : stateSync === "CONNECTING"
              ? { tone: "warn", title: "Connecting..." }
              : undefined;

  const walletReady = currentWallet !== null && !currentWalletOpenError;

  return (
    <aside className={`${styles.sidebar} ${rail ? styles.rail : ""}`} aria-label={t("sidebar.main")}>
      <PayURIModal
        modalInput={payURIModalInputValue}
        setModalInput={setPayURIInputValue}
        modalIsOpen={payURIModalIsOpen}
        closeModal={closePayURIModal}
        modalTitle="Pay URI"
        actionButtonName="Pay URI"
        actionCallback={payURI}
      />

      <MixnetModal modalIsOpen={mixnetModalIsOpen} closeModal={() => setMixnetModalIsOpen(false)} />

      <div className={styles.header}>
        <div className={styles.brand}>
          <img src={logo} alt="" className={styles.brandMark} />
          {!rail && (
            <span className={styles.brandText}>
              <span className={styles.brandWord}>Zingo PC</span>
              <span className={styles.brandVersion}>v{APP_VERSION}</span>
            </span>
          )}
        </div>
        <IconButton
          icon={rail ? PanelLeftOpenIcon : PanelLeftCloseIcon}
          label={`${rail ? t("sidebar.expand") : t("sidebar.collapse")} (${railShortcut})`}
          onClick={() => setRail((r) => !r)}
        />
      </div>

      <WalletSwitcher compact={rail} navigateToLoadingScreenChangingWallet={navigateToLoadingScreenChangingWallet} />

      <nav className={styles.nav}>
        <SidebarMenuItem
          name={t("dashboard.title")}
          routeName={routes.DASHBOARD}
          currentRoute={location.pathname}
          iconname={HouseIcon}
          compact={rail}
        />
        {!readOnly && walletReady && (
          <SidebarMenuItem
            name={t("send.title")}
            routeName={routes.SEND}
            currentRoute={location.pathname}
            iconname={SendIcon}
            compact={rail}
          />
        )}
        {walletReady && (
          <SidebarMenuItem
            name={t("receive.title")}
            routeName={routes.RECEIVE}
            currentRoute={location.pathname}
            iconname={DownloadIcon}
            compact={rail}
          />
        )}
        {/* Two reasons the entry can be absent rather than dead. SwapKit routes
            none of our providers off mainnet, and a swap's deposit is a spend,
            which a viewing-key wallet cannot make. */}
        {walletReady && !readOnly && currentWallet.chain_name === ServerChainNameEnum.mainChainName && (
          <SidebarMenuItem
            name={t("swap.title")}
            routeName={routes.SWAP}
            currentRoute={location.pathname}
            iconname={ArrowRightLeftIcon}
            compact={rail}
          />
        )}
        {walletReady && (
          <SidebarMenuItem
            name={t("history.title")}
            routeName={routes.HISTORY}
            currentRoute={location.pathname}
            iconname={ListIcon}
            compact={rail}
          />
        )}
        {walletReady && (
          <SidebarMenuItem
            name={t("messages.title")}
            routeName={routes.MESSAGES}
            currentRoute={location.pathname}
            iconname={MessagesSquareIcon}
            compact={rail}
            badge={memoCount}
          />
        )}
        <SidebarMenuItem
          name={t("addressbook.title")}
          routeName={routes.ADDRESSBOOK}
          currentRoute={location.pathname}
          iconname={BookUserIcon}
          compact={rail}
        />
      </nav>

      <div className={styles.bottom}>
        {syncLine && (
          <div
            className={`${styles.status} ${toneClass[syncLine.tone]}`}
            title={rail ? String(syncLine.title) : undefined}
          >
            <span className={styles.dot} aria-hidden="true" />
            {!rail && (
              <span className={styles.statusText}>
                <span className={styles.statusTitle}>{syncLine.title}</span>
                {syncLine.detail !== undefined && <span className={styles.statusSub}>{syncLine.detail}</span>}
              </span>
            )}
          </div>
        )}
        {/* The health of a server this wallet never reached is not a fact worth asserting. */}
        {!!currentWallet?.id && !currentWalletOpenError && <ServerHealthLine compact={rail} />}
        {currentWallet && (
          <button
            type="button"
            className={`${styles.status} ${styles.statusButton} ${styles.nymButton} ${toneClass[mixnetInd.tone]}`}
            onClick={() => setMixnetModalIsOpen(true)}
            title="Nym mixnet settings"
            aria-label="Nym mixnet settings"
          >
            <span className={`${styles.dot} ${styles.nymDot}`} aria-hidden="true" />
            {!rail && (
              <span className={styles.statusText}>
                <span className={styles.statusTitle}>{mixnetInd.label}</span>
                {mixnetView.narration ? (
                  <span className={styles.statusSub}>{mixnetView.narration}</span>
                ) : (
                  !!mixnetInd.hint && <span className={styles.statusSub}>{mixnetInd.hint}</span>
                )}
              </span>
            )}
          </button>
        )}
        <SidebarMenuItem
          name={t("settings.title")}
          routeName={routes.SETTINGS}
          currentRoute={location.pathname}
          iconname={SettingsIcon}
          compact={rail}
        />
      </div>
    </aside>
  );
};

const railShortcut = navigator.platform.toLowerCase().includes("mac") ? "\u2318\u21e7B" : "Ctrl+Shift+B";

export default Sidebar;
