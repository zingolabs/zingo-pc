import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import ReactModal from "react-modal";
import { Routes, Route, useNavigate, useLocation } from "react-router-dom";
import { ErrorModal } from "../components/errorModal";
import styles from "./Routes.module.css";
import routes from "../constants/routes.json";
import { NO_WALLET_KEY, nextSwapProviderKey } from "./swapProviderKey";
import { Dashboard } from "../components/dashboard";
import { Insight } from "../components/insight";
import { Send, SendManyJsonType } from "../components/send";
import { Receive } from "../components/receive";
import { LoadingScreen } from "../components/loadingScreen";
import {
  AppState,
  TotalBalanceClass,
  ValueTransferClass,
  SendPageStateClass,
  ToAddrClass,
  InfoClass,
  FetchErrorTypeClass,
  UnifiedAddressClass,
  TransparentAddressClass,
  SyncStatusType,
  ConfirmModalClass,
  ErrorModalClass,
  WalletType,
  ServerChainNameEnum,
  ServerSelectionEnum,
  BlockExplorerEnum,
} from "../components/appstate";
import type { AddressBookEntryClass, AddressTags, SwapToType } from "../components/appstate";
import RPC from "../rpc/rpc";
import { ZcashURITarget } from "../utils/uris";
import pickRotationTarget from "../utils/pickRotationTarget";
import { defaultServerUri } from "../utils/recommendedServers";
import { isOffline } from "../utils/isOffline";
import { useI18n } from "../i18n/i18n";
import Utils from "../utils/utils";
import { serverChainOf } from "../utils/serverChainOf";
import { AddNewWallet } from "../components/addNewWallet";
import { AddressBook, AddressbookImpl } from "../components/addressBook";
import { bookWithTags, readAddressTags, writeAddressTags } from "../components/addressBook/AddressbookImpl";
import OwnSwapTags from "../components/swap/OwnSwapTags";
import SavedAddress from "../components/swap/SavedAddress";
import UpdateCheck from "../updates/UpdateCheck";
import { Sidebar } from "../components/sideBar";
import { SyncAllBanner, SyncAllWallets } from "../components/syncAllWallets";
import { SeedBackup } from "../components/seedBackup";
import { SyncAllContext, SyncAllRun, useAutoSyncAll, useSyncAllRun } from "../syncAll";
import { History } from "../components/history";
import { Swap } from "../components/swap";
import { removeSwapAndTag } from "../components/swap/removeSwapAndTag";
import type { SwapRecordType } from "../swap";
import { ContextAppProvider, defaultAppState } from "../context/ContextAppState";
import { SwapServiceProvider } from "../context/ContextSwapService";
import SwapExpiryNotice from "../components/swap/SwapExpiryNotice";

import { native } from "../electronBridge";
import { userFacingError } from "../utils/userFacingError";
import { shieldQuoteSaysNotYet } from "../utils/shieldQuote";
import { Messages } from "../components/messages";
import { OrchardMigration } from "../components/orchardMigration";
import { RPCIronwoodDrainType } from "../rpc/components/RPCIronwoodDrainType";
import { MixnetView, OFFLINE_MIXNET_VIEW, deriveMixnetView } from "../rpc/components/mixnetPresenter";
import { ServerHealthState } from "../rpc/components/serverHealth";
import { RPCMixnetStatusType } from "../rpc/components/RPCMixnetStatusType";
import { ConfirmModal } from "../components/confirmModal";
import ShieldModal from "../components/shieldBalance/ShieldModal";
import LockScreen from "../components/lockScreen/LockScreen";
import AppLock from "../components/lockScreen/AppLock";
import Settings from "../components/settings";
import { DEFAULT_FIAT, FiatCode, FiatValue, isFiatCode, regionFiats } from "../price/fiatCurrencies";

const { ipcRenderer } = window.electronAPI;

function deepEqual(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

const AppRoutes: React.FC = () => {
  const navigate = useNavigate();
  const { t } = useI18n();
  // For the menu listeners, subscribed once: navigate changes with the location.
  const navigateRef = useRef(navigate);
  navigateRef.current = navigate;
  const location = useLocation();

  // --- state ---
  const [totalBalance, setTotalBalanceState] = useState(defaultAppState.totalBalance);
  const [addressesUnified, setAddressesUnifiedState] = useState(defaultAppState.addressesUnified);
  const [addressesTransparent, setAddressesTransparentState] = useState(defaultAppState.addressesTransparent);
  const [addressBook, setAddressBookState] = useState(defaultAppState.addressBook);
  const [addressTags, setAddressTags] = useState<AddressTags>({});
  const [valueTransfers, setValueTransfersState] = useState(defaultAppState.valueTransfers);
  const [messages, setMessagesState] = useState(defaultAppState.messages);
  const [sendPageState, setSendPageStateState] = useState(defaultAppState.sendPageState);
  const [info, setInfoState] = useState(defaultAppState.info);
  const [syncingStatus, setSyncingStatusState] = useState(defaultAppState.syncingStatus);
  const [verificationProgress, setVerificationProgressState] = useState(defaultAppState.verificationProgress);
  const [readOnly, setReadOnlyState] = useState(defaultAppState.readOnly);
  const [fetchError, setFetchErrorState] = useState(defaultAppState.fetchError);
  const [currentWallet, setCurrentWalletState] = useState(defaultAppState.currentWallet);
  // The run of "sync all wallets". Held here, above the screens, because it
  // goes on in the background whichever of them is up.
  const syncAllRun = useSyncAllRun(currentWallet?.id);
  // For the listeners registered once, which would otherwise read the run as
  // it was when the app started.
  const syncAllRunningRef = useRef<boolean>(false);
  syncAllRunningRef.current = syncAllRun.phase === "running";
  const [currentWalletOpenError, setCurrentWalletOpenErrorState] = useState(defaultAppState.currentWalletOpenError);
  const [wallets, setWalletsState] = useState(defaultAppState.wallets);
  // The app starting runs by itself, once it has a wallet open and is past
  // the loading screen: that is the first moment there is anything behind the
  // wallet on screen to sync.
  const autoSyncAll = useAutoSyncAll(
    syncAllRun,
    wallets,
    currentWallet?.id,
    location.pathname !== routes.LOADING && !!currentWallet?.id,
  );
  const syncAll: SyncAllRun = useMemo(
    () => ({
      ...syncAllRun,
      autoEnabled: autoSyncAll.enabled,
      setAutoEnabled: autoSyncAll.setEnabled,
      nextAutoRunAt: autoSyncAll.nextRunAt,
    }),
    [syncAllRun, autoSyncAll.enabled, autoSyncAll.setEnabled, autoSyncAll.nextRunAt],
  );
  const [birthday, setBirthdayState] = useState(defaultAppState.birthday);
  const [orchardPool, setOrchardPoolState] = useState(defaultAppState.orchardPool);
  const [saplingPool, setSaplingPoolState] = useState(defaultAppState.saplingPool);
  const [transparentPool, setTransparentPoolState] = useState(defaultAppState.transparentPool);
  const [errorModal, setErrorModalState] = useState(defaultAppState.errorModal);
  const [confirmModal, setConfirmModalState] = useState(defaultAppState.confirmModal);
  const [locked, setLocked] = useState(false);
  /** Locked from the sidebar, over an app that stays mounted. */
  const [appLocked, setAppLocked] = useState(false);
  const [canLock, setCanLock] = useState(false);
  const lockApp = useCallback(() => setAppLocked(true), []);
  const unlockApp = useCallback(() => setAppLocked(false), []);
  const [lockChecked, setLockChecked] = useState(false);
  // Servers the user rotated away from this session. Kept here, not persisted:
  // rotating reopens the wallet but leaves this component mounted, so the memory
  // outlives the reopen and dies with the app.
  const [avoidedServers, setAvoidedServers] = useState<string[]>([]);

  // --- timers ---
  const fetchErrorTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // --- setters (stable, with deepEqual guards) ---
  const setTotalBalance = useCallback((val: TotalBalanceClass) => {
    setTotalBalanceState((prev) => (deepEqual(prev, val) ? prev : val));
  }, []);

  const setAddressesUnified = useCallback((val: UnifiedAddressClass[]) => {
    setAddressesUnifiedState((prev) => (deepEqual(prev, val) ? prev : val));
  }, []);

  const setAddressesTransparent = useCallback((val: TransparentAddressClass[]) => {
    setAddressesTransparentState((prev) => (deepEqual(prev, val) ? prev : val));
  }, []);

  const setValueTransferList = useCallback((val: ValueTransferClass[]) => {
    setValueTransfersState((prev) => (deepEqual(prev, val) ? prev : val));
  }, []);

  const setMessagesList = useCallback((val: ValueTransferClass[]) => {
    setMessagesState((prev) => (deepEqual(prev, val) ? prev : val));
  }, []);

  const setInfo = useCallback((newInfo: InfoClass) => {
    setInfoState((prev) => {
      if (deepEqual(prev, newInfo)) return prev;
      return newInfo;
    });
  }, []);

  const setSyncStatus = useCallback((val: SyncStatusType) => {
    setSyncingStatusState((prev) => (deepEqual(prev, val) ? prev : val));
  }, []);

  const setVerificationProgress = useCallback((val: number | null) => {
    setVerificationProgressState(val);
  }, []);

  const setFetchError = useCallback((command: string, error: string) => {
    // Same failure as the one already showing: keep the state object, so a
    // failure republished every poll does not re-render the screen beneath it.
    // The timer still restarts, which is what holds the banner up.
    setFetchErrorState((prev) => (prev.command === command && prev.error === error ? prev : { command, error }));
    if (fetchErrorTimer.current) clearTimeout(fetchErrorTimer.current);
    // Longer than the 5s task cycle that republishes it. At exactly 5s a
    // persistent failure raced its own refresh and blinked.
    fetchErrorTimer.current = setTimeout(() => {
      fetchErrorTimer.current = null;
      setFetchErrorState({} as FetchErrorTypeClass);
    }, 12000);
  }, []);

  // ZEC price. Lives at the top level (NOT inside InfoClass) because the
  // periodic info-refresh rebuilds InfoClass and would otherwise clobber it
  // every 5s cycle. Fetched by RPC.getZecPrice over the mixnet only
  // (ADR 0024 arc 6): until Mixnet Mode wiring lands the fetch refuses,
  // the price stays 0, and the UI renders its `USD --` fallback.
  const [zecPrice, setZecPriceState] = useState<number>(0);
  const setZecPrice = useCallback((price?: number) => {
    if (typeof price === "number") setZecPriceState(price);
  }, []);

  const [fiatCurrency, setFiatCurrencyState] = useState<FiatCode>(DEFAULT_FIAT);
  const [fiatPrice, setFiatPriceState] = useState<FiatValue>({ currency: DEFAULT_FIAT, price: 0 });
  const setFiatPrice = useCallback((currency: FiatCode, price: number) => setFiatPriceState({ currency, price }), []);
  const fiat = useMemo<FiatValue>(
    () =>
      fiatCurrency === "USD"
        ? { currency: "USD", price: zecPrice }
        : { currency: fiatCurrency, price: fiatPrice.currency === fiatCurrency ? fiatPrice.price : 0 },
    [fiatCurrency, fiatPrice, zecPrice],
  );

  const [mixnetView, setMixnetViewState] = useState<MixnetView>(defaultAppState.mixnetView);

  // Contacts saved as a ZNS alias move to the address it resolves to, so the
  // screens that label transactions by address recognise them. ZNS goes over
  // Nym, which needs an open wallet: this waits for the first ready mixnet of
  // the session. The result is applied to the book as it is by then, so a
  // contact added in the meantime is kept; a name that does not resolve is
  // tried next session.
  const znsMigrationStarted = useRef<boolean>(false);
  useEffect(() => {
    if (znsMigrationStarted.current || mixnetView.statusKey !== "mixnet.status.ready") return;
    znsMigrationStarted.current = true;
    AddressbookImpl.resolveStoredZnsAliases(addressBook)
      .then((resolved) => {
        if (resolved.size === 0) return;
        setAddressBookState((prev) => {
          const { migrated, changed } = AddressbookImpl.migrateZnsAliases(prev, resolved);
          if (!changed) return prev;
          AddressbookImpl.writeAddressBook(migrated).catch((err) =>
            console.error("address book ZNS migration write failed", err),
          );
          return migrated;
        });
      })
      .catch((err) => console.log("address book ZNS migration failed", err));
  }, [mixnetView.statusKey, addressBook]);
  const [serverHealth, setServerHealthState] = useState<ServerHealthState>(defaultAppState.serverHealth);
  const setMixnetView = useCallback((view: MixnetView) => setMixnetViewState(view), []);
  const setServerHealth = useCallback((health: ServerHealthState) => setServerHealthState(health), []);

  // Main pushes the Mixnet Mode status on every transition (bootstrapping,
  // narration, ready, died); project it to the view instantly so
  // the indicator never lags the transport.
  useEffect(() => {
    return ipcRenderer.on("mixnet-status", (_event: unknown, status: RPCMixnetStatusType) =>
      setMixnetView(deriveMixnetView(status)),
    );
  }, [setMixnetView]);

  // Pushed to the RPC instance as well as into context, the same way
  // `setCurrentWallet` does above: the info path is static and reads no
  // context, and it runs on the task loop where nothing else would tell it.
  const setReadOnly = useCallback((val: boolean) => {
    setReadOnlyState(val);
    rpcRef.current?.setReadOnly(val);
  }, []);
  const setWallets = useCallback((val: WalletType[]) => setWalletsState(val), []);
  const setBirthday = useCallback((val: number) => setBirthdayState(val), []);

  const setCurrentWallet = useCallback((val: WalletType | null) => {
    if (val !== null) rpcRef.current?.setCurrentWallet(val);
    setCurrentWalletState(val);
  }, []);

  const setCurrentWalletOpenError = useCallback((val: string) => setCurrentWalletOpenErrorState(val), []);

  const setPools = useCallback((orchard: boolean, sapling: boolean, transparent: boolean) => {
    setOrchardPoolState(orchard);
    setSaplingPoolState(sapling);
    setTransparentPoolState(transparent);
  }, []);

  const setSendPageState = useCallback((val: SendPageStateClass) => setSendPageStateState(val), []);

  // Block explorer config. Source of truth is electron-settings (`blockexplorer`
  // key); the React state mirrors it for context consumers. The setter writes
  // both atomically. Loaded at boot inside the existing `loadSettings` effect
  // below, so consumers (Settings, the explorer links) read it directly from
  // context with no prop drilling.
  const setBlockExplorer = useCallback(async (blockExplorer: any) => {
    setBlockExplorerState(blockExplorer);
    try {
      await ipcRenderer.invoke("saveSettings", { key: "blockexplorer", value: blockExplorer });
    } catch (e) {
      console.warn("setBlockExplorer: could not persist setting", e);
    }
  }, []);

  // Block explorer fields kept in a single object to avoid 8 useState
  const [blockExplorerConfig, setBlockExplorerState] = useState({
    blockExplorerMainnetAddress: defaultAppState.blockExplorerMainnetAddress,
    blockExplorerMainnetAddressCustom: defaultAppState.blockExplorerMainnetAddressCustom,
    blockExplorerMainnetTransaction: defaultAppState.blockExplorerMainnetTransaction,
    blockExplorerMainnetTransactionCustom: defaultAppState.blockExplorerMainnetTransactionCustom,
    blockExplorerTestnetAddress: defaultAppState.blockExplorerTestnetAddress,
    blockExplorerTestnetAddressCustom: defaultAppState.blockExplorerTestnetAddressCustom,
    blockExplorerTestnetTransaction: defaultAppState.blockExplorerTestnetTransaction,
    blockExplorerTestnetTransactionCustom: defaultAppState.blockExplorerTestnetTransactionCustom,
  });

  const setFiatCurrency = useCallback(async (currency: FiatCode) => {
    setFiatCurrencyState(currency);
    rpcRef.current?.setFiatCurrency(currency);
    try {
      await ipcRenderer.invoke("saveSettings", { key: "fiatcurrency", value: currency });
    } catch (e) {
      console.warn("setFiatCurrency: could not persist setting", e);
    }
  }, []);

  // --- RPC instance (stable ref, lazy init) ---
  const rpcRef = useRef<RPC | null>(null);
  if (!rpcRef.current) {
    ReactModal.setAppElement("#root");
    rpcRef.current = new RPC(
      setTotalBalance,
      setAddressesUnified,
      setAddressesTransparent,
      setValueTransferList,
      setMessagesList,
      setInfo,
      setZecPrice,
      setFiatPrice,
      setSyncStatus,
      setVerificationProgress,
      setFetchError,
      setMixnetView,
      setServerHealth,
      defaultAppState.currentWallet,
    );
  }

  // --- lifecycle ---
  useEffect(() => {
    (async () => {
      const book = await AddressbookImpl.readAddressBook();
      if (book && book.length > 0) setAddressBookState(book);

      const [allSettings, authAvailability] = await Promise.all([
        ipcRenderer.invoke("loadSettings"),
        ipcRenderer.invoke("auth:check"),
      ]);
      const isLocked = !!(allSettings?.requireDeviceAuth && authAvailability === "available");
      setLocked(isLocked);
      setCanLock(authAvailability === "available");
      setLockChecked(true);
      if (isFiatCode(allSettings?.fiatcurrency)) {
        setFiatCurrencyState(allSettings.fiatcurrency);
        rpcRef.current?.setFiatCurrency(allSettings.fiatcurrency);
      } else if (!allSettings?.currentwalletid && !allSettings?.serveruri) {
        setFiatCurrency(regionFiats(navigator.languages)[0] ?? DEFAULT_FIAT);
      }
      if (allSettings && Object.prototype.hasOwnProperty.call(allSettings, "blockexplorer")) {
        // A previously-selected explorer may have been removed (e.g. Zypherscan)
        // or renamed (Cipherscan became ZecBlock). Map the stored value across
        // the 4 explorer fields: obsolete ones fall back to Zcashexplorer.
        const cfg = allSettings.blockexplorer;
        const fallback = (v: unknown): BlockExplorerEnum => {
          if (v === "Zypherscan") return BlockExplorerEnum.Zcashexplorer;
          if (v === "Cipherscan") return BlockExplorerEnum.ZecBlock;
          return v as BlockExplorerEnum;
        };
        setBlockExplorerState({
          ...cfg,
          blockExplorerMainnetTransaction: fallback(cfg?.blockExplorerMainnetTransaction),
          blockExplorerTestnetTransaction: fallback(cfg?.blockExplorerTestnetTransaction),
          blockExplorerMainnetAddress: fallback(cfg?.blockExplorerMainnetAddress),
          blockExplorerTestnetAddress: fallback(cfg?.blockExplorerTestnetAddress),
        });
      }
    })();

    const openSettings = (tab: string, more: object = {}) =>
      navigateRef.current(routes.SETTINGS, { state: { tab, ...more } });
    const subscriptions = [ipcRenderer.on("appsecurity", () => openSettings("security"))];
    subscriptions.push(ipcRenderer.on("syncall-settings", () => openSettings("sync")));
    subscriptions.push(ipcRenderer.on("opensettings", () => openSettings("general")));
    subscriptions.push(ipcRenderer.on("language", () => openSettings("general")));

    // Change wallet folder location — main process handles the dialog, picker, and restart.
    // Not while every wallet is being synced: the run is reading that folder.
    const changeWalletDirListener = () => {
      if (syncAllRunningRef.current) return;
      ipcRenderer.invoke("wallet-dir:change");
    };
    subscriptions.push(ipcRenderer.on("change-wallet-dir", changeWalletDirListener));

    // Import data from another installation: Settings opens the folder picker.
    subscriptions.push(ipcRenderer.on("import-data", () => openSettings("import", { pickFolder: true })));

    const appquittingListener = async () => {
      // Best-effort wallet save on shutdown. The wallet is already saved
      // continuously during the session, so this is a paranoia flush — we
      // don't block the close on it for more than ~800ms. Whichever finishes
      // first (the save or the cap) lets us send `appquitdone` and have the
      // main process exit instantly.
      // The wallet being synced in the background, when there is one, is
      // flushed the same way.
      const savePromise = Promise.all([
        native.save_wallet_file().catch(() => {}),
        native.background_save().catch(() => {}),
      ]);
      const cap = new Promise<void>((resolve) => setTimeout(resolve, 800));
      await Promise.race([savePromise, cap]);
      ipcRenderer.send("appquitdone");
    };
    subscriptions.push(ipcRenderer.on("appquitting", appquittingListener));

    return () => {
      if (fetchErrorTimer.current) clearTimeout(fetchErrorTimer.current);
      subscriptions.forEach((cancel) => cancel());
    };
  }, [setFiatCurrency]);

  // --- modals ---
  const openErrorModal = useCallback((title: string, body: string | JSX.Element) => {
    const modal = new ErrorModalClass();
    modal.modalIsOpen = true;
    modal.title = title;
    modal.body = body;
    setErrorModalState(modal);
  }, []);

  const closeErrorModal = useCallback(() => {
    const modal = new ErrorModalClass();
    modal.modalIsOpen = false;
    setErrorModalState(modal);
  }, []);

  const openConfirmModal = useCallback(
    (
      title: string,
      body: string | JSX.Element,
      runAction: () => void,
      alternate?: { label: string; action: () => void },
      action?: { label: string; danger?: boolean },
    ) => {
      const modal = new ConfirmModalClass();
      modal.modalIsOpen = true;
      modal.title = title;
      modal.body = body;
      modal.runAction = runAction;
      modal.alternate = alternate;
      modal.action = action;
      setConfirmModalState(modal);
    },
    [],
  );

  const closeConfirmModal = useCallback(() => {
    const modal = new ConfirmModalClass();
    modal.modalIsOpen = false;
    setConfirmModalState(modal);
  }, []);

  // --- navigation ---
  const navigateToDashboard = useCallback(() => {
    navigate(routes.DASHBOARD, { replace: true, state: {} });
  }, [navigate]);

  // The wallet passed the three-word check. Read back from the store, so the
  // write keeps whatever else changed there since this list was loaded.
  const markBackedUp = useCallback(async (walletId: number) => {
    const stored: WalletType[] = await ipcRenderer.invoke("wallets:all");
    const wallet = stored.find((w) => w.id === walletId);
    if (!wallet) return;
    await ipcRenderer.invoke("wallets:update", { ...wallet, backedUp: true });
    setWalletsState(await ipcRenderer.invoke("wallets:all"));
    setCurrentWalletState((current) => (current && current.id === walletId ? { ...current, backedUp: true } : current));
  }, []);

  const navigateToHistory = useCallback(() => {
    navigate(routes.HISTORY, { replace: true, state: {} });
  }, [navigate]);

  const navigateToLoadingScreen = useCallback(() => {
    navigate(routes.LOADING, { replace: true });
  }, [navigate]);

  const navigateToLoadingScreenChangingWallet = useCallback(async () => {
    setTotalBalance(new TotalBalanceClass());
    setAddressesUnified([]);
    setAddressesTransparent([]);
    setValueTransferList([]);
    setMessagesList([]);
    setInfo(new InfoClass());
    setZecPrice(0);
    setFiatPriceState((prev) => ({ ...prev, price: 0 }));
    setSyncStatus({} as SyncStatusType);
    setVerificationProgress(null);
    setFetchError("", "");
    setCurrentWalletOpenError("");
    setSendPageState(new SendPageStateClass());

    await rpcRef.current?.clearTimers();

    navigateToLoadingScreen();
  }, [
    navigateToLoadingScreen,
    setTotalBalance,
    setAddressesUnified,
    setAddressesTransparent,
    setValueTransferList,
    setMessagesList,
    setInfo,
    setZecPrice,
    setSyncStatus,
    setVerificationProgress,
    setFetchError,
    setCurrentWalletOpenError,
    setSendPageState,
  ]);

  // The open wallet moves to the server in place: zingolib connects to it
  // first and only then leaves the old one, restarting the sync there. A
  // server that does not answer changes nothing, except under Automatic,
  // which takes ours answering or not and so reopens the wallet on it.
  // `selection` is what the caller means by the move, and only the caller
  // knows. A hand pick from the list is the `list` mode by definition; a
  // rotation is auto doing exactly what auto is for and must stay on it.
  // Omitted, the mode is left alone — this function moves a server, and
  // deciding the mode on its behalf turned every rotation into a hand pick.
  // Offline is the empty target: the wallet lets go of its server, and a
  // wallet that is Offline has none to leave.
  const switchServer = useCallback(
    async (target: string, selection?: ServerSelectionEnum) => {
      const wallet: WalletType | null = currentWallet;
      if (!wallet || target === wallet.uri || (!wallet.uri && !isOffline(wallet))) {
        return;
      }
      if (!target && selection !== ServerSelectionEnum.offline) {
        return;
      }
      // A typed server is the one choice no list vetted, and zingolib
      // connects to a server of any network: the wallet would move there and
      // then fail to sync.
      if (selection === ServerSelectionEnum.custom) {
        const theirs: string | null = await serverChainOf(target);
        if (theirs && theirs !== wallet.chain_name) {
          openErrorModal(
            "Change Server",
            `${target} is on ${Utils.chainDisplayName(theirs as ServerChainNameEnum) || theirs}, and this wallet is on ${Utils.chainDisplayName(wallet.chain_name)}. Staying on the current server.`,
          );
          return;
        }
      }
      let movedInPlace = true;
      try {
        await native.change_server(target);
      } catch (error) {
        console.error(`Error changing server ${error}`);
        if (selection !== ServerSelectionEnum.auto) {
          openErrorModal("Change Server", `${target} is not responding. Staying on the current server.`);
          return;
        }
        movedInPlace = false;
      }
      // A named selection is the user deciding, and it wipes what rotation
      // had been remembering. Those exclusions are auto's own bookkeeping —
      // "I already moved away from these" — and they mean nothing once the
      // user says which server they want, or says to start choosing again.
      // Left in place they would haunt the next rotation with rejections from
      // before the decision, and the wallet would run out of servers to move
      // to without ever having tried them under the new mode.
      //
      // A rotation names no selection and so clears nothing: it is the thing
      // doing the remembering.
      if (selection) {
        setAvoidedServers([]);
      }
      const moved: WalletType = { ...wallet, uri: target, ...(selection ? { selection } : {}) };
      await ipcRenderer.invoke("wallets:update", moved);
      await ipcRenderer.invoke("saveSettings", { key: "serveruri", value: target });
      if (selection) {
        await ipcRenderer.invoke("saveSettings", { key: "serverselection", value: selection });
      }
      setCurrentWallet(moved);
      setWallets(await ipcRenderer.invoke("wallets:all"));
      if (movedInPlace) {
        // The new server's record starts over, and its info is read now.
        await rpcRef.current?.configure();
      } else {
        navigateToLoadingScreenChangingWallet();
      }
    },
    [currentWallet, openErrorModal, setCurrentWallet, setWallets, navigateToLoadingScreenChangingWallet],
  );

  // Only the name changes, so the wallet is not reopened, open or not.
  const renameWallet = useCallback(
    async (id: number, alias: string) => {
      const stored: WalletType | undefined = wallets.find((w) => w.id === id);
      if (!stored) return;
      await ipcRenderer.invoke("wallets:update", { ...stored, alias });
      if (currentWallet?.id === id) setCurrentWallet({ ...currentWallet, alias });
      setWallets(await ipcRenderer.invoke("wallets:all"));
    },
    [wallets, currentWallet, setCurrentWallet, setWallets],
  );

  const orderWallets = useCallback(
    async (ids: number[]) => {
      await ipcRenderer.invoke("wallets:setOrder", ids);
      setWallets(await ipcRenderer.invoke("wallets:all"));
    },
    [setWallets],
  );

  const reloadWallets = useCallback(async () => {
    setWallets(await ipcRenderer.invoke("wallets:all"));
  }, [setWallets]);

  // Sets Automatic on a wallet that already uses our server: the mode changes,
  // the server does not, and nothing reopens.
  const delegateServerChoice = useCallback(async () => {
    const wallet: WalletType | null = currentWallet;
    if (!wallet || wallet.selection === ServerSelectionEnum.auto) {
      return;
    }
    // Same clean slate as a named switch: this is the same decision, taken
    // where the server happens to already be the one auto would pick.
    setAvoidedServers([]);
    const relaxed: WalletType = { ...wallet, selection: ServerSelectionEnum.auto };
    await ipcRenderer.invoke("wallets:update", relaxed);
    await ipcRenderer.invoke("saveSettings", { key: "serverselection", value: ServerSelectionEnum.auto });
    setCurrentWallet(relaxed);
    setWallets(await ipcRenderer.invoke("wallets:all"));
  }, [currentWallet, setCurrentWallet, setWallets]);

  const rotateServer = useCallback(async () => {
    const wallet: WalletType | null = currentWallet;
    if (!wallet?.uri) {
      return;
    }
    const rejected: string[] = [...avoidedServers, wallet.uri];
    const target: string | null = await pickRotationTarget(wallet.chain_name, rejected, serverHealth.height);
    if (!target) {
      openErrorModal("Change Server", "No other server is available for this network.");
      return;
    }
    // Remembered before the switch: reopening the wallet in `auto` takes our
    // server again unless the session has rejected it.
    setAvoidedServers(rejected);
    await switchServer(target);
  }, [avoidedServers, currentWallet, openErrorModal, serverHealth.height, switchServer]);

  const returnToOurServer = useCallback(() => {
    const ours: string | undefined = currentWallet ? defaultServerUri(currentWallet.chain_name) : undefined;
    if (ours) switchServer(ours, ServerSelectionEnum.auto);
  }, [currentWallet, switchServer]);

  const stayOnServer = useCallback(() => rpcRef.current?.declineReturn(), []);

  // --- address book ---
  const addAddressBookEntry = useCallback(
    (label: string, address: string, chain: ServerChainNameEnum, swapChain?: string, znsAlias?: string) => {
      setAddressBookState((prev) => AddressbookImpl.addEntry(prev, label, address, chain, swapChain, znsAlias));
    },
    [],
  );

  const followZnsAlias = useCallback((chain: ServerChainNameEnum, alias: string, address: string) => {
    setAddressBookState((prev) => AddressbookImpl.followZnsAlias(prev, chain, alias, address));
  }, []);

  const removeAddresses = useCallback((addresses: string[]) => {
    setAddressBookState((prev) => AddressbookImpl.removeAddresses(prev, addresses));
  }, []);

  const walletId = currentWallet?.id;
  useEffect(() => {
    setAddressTags({});
    if (walletId === undefined) return;
    let current = true;
    readAddressTags(walletId)
      .then((tags) => current && setAddressTags(tags))
      .catch((err) => console.error("address tags read failed", err));
    return () => {
      current = false;
    };
  }, [walletId]);

  /** Writes the open wallet's tags after `change`, from the tags as stored. */
  const changeAddressTags = useCallback(
    async (change: (tags: AddressTags) => AddressTags) => {
      if (walletId === undefined) return;
      setAddressTags(await writeAddressTags(walletId, change(await readAddressTags(walletId))));
    },
    [walletId],
  );

  const tagSwapAddress = useCallback(
    (label: string, address: string) => {
      changeAddressTags((tags) => ({ ...tags, [address]: { label } })).catch((err) =>
        console.error("swap tag write failed", err),
      );
    },
    [changeAddressTags],
  );

  /** Names one of the open wallet's addresses; an empty label removes its tag. */
  const tagOwnAddress = useCallback(
    (address: string, label: string) => {
      changeAddressTags((tags) => {
        const rest = Object.fromEntries(Object.entries(tags).filter(([a]) => a !== address));
        return label ? { ...rest, [address]: { label } } : rest;
      }).catch((err) => console.error("address tag write failed", err));
    },
    [changeAddressTags],
  );

  /** Moves swap tags an older version kept in the shared book to the open wallet. */
  const claimSwapTags = useCallback(
    (entries: AddressBookEntryClass[]) => {
      changeAddressTags((tags) => ({
        ...Object.fromEntries(entries.map((e) => [e.address, { label: e.label }])),
        ...tags,
      }))
        .then(() => removeAddresses(entries.map((e) => e.address)))
        .catch((err) => console.error("swap tag claim failed", err));
    },
    [changeAddressTags, removeAddresses],
  );

  const removeSwapRecord = useCallback(
    (record: SwapRecordType) =>
      removeSwapAndTag(record, (addresses) => {
        removeAddresses(addresses);
        changeAddressTags((tags) =>
          Object.fromEntries(Object.entries(tags).filter(([address]) => !addresses.includes(address))),
        ).catch((err) => console.error("swap tag removal failed", err));
      }),
    [removeAddresses, changeAddressTags],
  );

  const bookShown = useMemo(
    () => bookWithTags(addressBook, addressTags, currentWallet?.chain_name ?? ServerChainNameEnum.mainChainName),
    [addressBook, addressTags, currentWallet?.chain_name],
  );

  const editAddressBookEntry = useCallback(
    (
      oldLabel: string,
      label: string,
      address: string,
      chain: ServerChainNameEnum,
      swapChain?: string,
      znsAlias?: string,
    ) => {
      setAddressBookState((prev) =>
        AddressbookImpl.replaceEntry(prev, oldLabel, label, address, chain, swapChain, znsAlias),
      );
    },
    [],
  );

  const removeAddressBookEntry = useCallback((label: string) => {
    setAddressBookState((prev) => AddressbookImpl.removeEntry(prev, label));
  }, []);

  // --- context actions ---
  // Fills the Send screen from outside it: the Address Book, History, a payment
  // URI. A form nobody has started is replaced; one that already holds
  // recipients is added to, so a batch can be built by going back to the
  // Address Book between rows without losing the rows already written. Nothing
  // is dropped to respect the recipient cap: the screen asks for the extra ones
  // to be removed.
  const setSendTo = useCallback((target: ZcashURITarget | ZcashURITarget[]): void => {
    const incoming: ToAddrClass[] = (Array.isArray(target) ? target : [target]).map((t: ZcashURITarget) =>
      ToAddrClass.fromTarget(t),
    );
    setSendPageStateState((previous: SendPageStateClass) => {
      const newState = new SendPageStateClass();
      const toaddrs: ToAddrClass[] = [...previous.toaddrs.filter(ToAddrClass.hasContent), ...incoming];
      newState.toaddrs = toaddrs.length > 0 ? toaddrs : [new ToAddrClass()];
      return newState;
    });
  }, []);

  // Handed to the Swap screen by the Address Book. Cleared by the screen once
  // read, so it prefills the field on arrival and never again.
  const [swapToState, setSwapToState] = useState<SwapToType | null>(null);
  const [discreet, setDiscreet] = useState<boolean>(false);
  const setSwapTo = useCallback((t: SwapToType | null): void => {
    setSwapToState(t);
  }, []);

  // A zero fee hides the Shield button (`ShieldBalance` requires one above
  // zero), so every failure here used to remove the button with no reason
  // given — transparent funds the wallet could not shield and a wallet that
  // simply refused to quote looked identical. The reason goes to the banner;
  // the number still says "no button".
  const [shieldQuoteReason, setShieldQuoteReason] = useState<string>("");

  const calculateShieldFee = useCallback(async (): Promise<number> => {
    try {
      // A preview: no proposal is stored and sync keeps running.
      const result: string = await native.preview_shield();
      if (!result) {
        setFetchError("Shield", "the wallet returned no shielding quote");
        setShieldQuoteReason("the wallet returned no shielding quote");
        return 0;
      }
      const resultJSON = JSON.parse(result);
      setShieldQuoteReason("");
      return resultJSON.fee ? resultJSON.fee / 10 ** 8 : 0;
    } catch (error) {
      // A quote the wallet cannot give yet is an answer, not a fault: see
      // `shieldQuoteSaysNotYet`. No fee means no button, which is the right
      // screen either way.
      const reason: string = userFacingError(error);
      // Said in three places, because each answers a different question: the
      // log for a report, the banner for a fault, and the shield block for
      // the user looking at transparent funds and no button. The refusals
      // kept off the banner are ordinary states rather than faults — and
      // they are precisely the ones that used to leave the screen silent.
      console.log(`Shield quote refused: ${reason}`);
      setShieldQuoteReason(reason);
      if (!shieldQuoteSaysNotYet(reason)) setFetchError("Shield", reason);
      return 0;
    }
  }, [setFetchError]);

  const runRPCShieldTransparentBalanceToOrchard = useCallback(async (): Promise<string> => {
    return rpcRef.current!.shieldTransparentBalanceToIronwood();
  }, []);

  const [shieldModalOpen, setShieldModalOpen] = useState<boolean>(false);
  const handleShieldButton = useCallback(() => setShieldModalOpen(true), []);

  // The menu's Shield: only a wallet that is open and can spend.
  const shieldReadyRef = useRef<boolean>(false);
  shieldReadyRef.current = !!currentWallet?.id && !currentWalletOpenError && !readOnly && !isOffline(currentWallet);
  useEffect(
    () =>
      ipcRenderer.on("shield", () => {
        if (shieldReadyRef.current) setShieldModalOpen(true);
        else openErrorModal("Shield", "There is not an active Wallet that can spend to perform the action.");
      }),
    [openErrorModal],
  );

  const runRPCRescan = useCallback(() => {
    if (isOffline(currentWallet)) {
      openErrorModal("Rescan Wallet", t("server.offline-needs-server"));
      return;
    }
    openConfirmModal(
      "Rescan Wallet",
      "Please confirm the Action",
      async () => {
        await rpcRef.current?.refreshSync(true);
      },
      undefined,
      { label: "Rescan" },
    );
  }, [openConfirmModal, openErrorModal, currentWallet, t]);

  const runRPCSendTransaction = useCallback(
    async (sendJson: SendManyJsonType[], sendsAll?: boolean): Promise<string> => {
      try {
        const result: string = await rpcRef.current!.sendTransaction(sendJson, sendsAll);
        if (!result) throw result;
        return result;
      } catch (err) {
        console.error("route sendtx error", err);
        throw err;
      }
    },
    [],
  );

  const runRPCSendSwapDeposit = useCallback(
    async (args: {
      depositAddress: string;
      amountAtomic: number;
      memoBytes?: Uint8Array;
      viaSourceAddress?: boolean;
      shieldedMemoAddress?: string;
    }): Promise<string[]> => {
      return rpcRef.current!.sendSwapDeposit(args);
    },
    [],
  );

  const runRPCResumeSwapDeposit = useCallback(
    async (opReturnTxId?: string): Promise<string[]> => rpcRef.current!.resumeSwapDeposit(opReturnTxId),
    [],
  );

  const runRPCDrainToIronwood = useCallback(async (): Promise<{
    result: RPCIronwoodDrainType | null;
    error: string;
  }> => {
    return rpcRef.current!.drainOrchardToIronwood();
  }, []);

  // --- P4: memoized context value ---
  // Offline has no mixnet to report on, whatever main last pushed.
  const shownMixnetView: MixnetView = isOffline(currentWallet) ? OFFLINE_MIXNET_VIEW : mixnetView;

  const contextAppState = useMemo<AppState>(
    () => ({
      totalBalance,
      addressesUnified,
      addressesTransparent,
      addressBook: bookShown,
      valueTransfers,
      messages,
      sendPageState,
      info,
      syncingStatus,
      verificationProgress,
      readOnly,
      fetchError,
      currentWallet,
      currentWalletOpenError,
      wallets,
      birthday,
      orchardPool,
      saplingPool,
      transparentPool,
      swapToState,
      errorModal,
      confirmModal,
      openErrorModal,
      closeErrorModal,
      openConfirmModal,
      closeConfirmModal,
      setSendTo,
      setSwapTo,
      discreet,
      setDiscreet,
      calculateShieldFee,
      shieldQuoteReason,
      handleShieldButton,
      addAddressBookEntry,
      removeSwapRecord,
      zecPrice,
      fiat,
      setFiatCurrency,
      mixnetView: shownMixnetView,
      serverHealth,
      rotateServer,
      switchServer,
      delegateServerChoice,
      reopenWallet: navigateToLoadingScreenChangingWallet,
      avoidedServers,
      returnToOurServer,
      stayOnServer,
      blockExplorerMainnetAddress: blockExplorerConfig.blockExplorerMainnetAddress,
      blockExplorerMainnetAddressCustom: blockExplorerConfig.blockExplorerMainnetAddressCustom,
      blockExplorerMainnetTransaction: blockExplorerConfig.blockExplorerMainnetTransaction,
      blockExplorerMainnetTransactionCustom: blockExplorerConfig.blockExplorerMainnetTransactionCustom,
      blockExplorerTestnetAddress: blockExplorerConfig.blockExplorerTestnetAddress,
      blockExplorerTestnetAddressCustom: blockExplorerConfig.blockExplorerTestnetAddressCustom,
      blockExplorerTestnetTransaction: blockExplorerConfig.blockExplorerTestnetTransaction,
      blockExplorerTestnetTransactionCustom: blockExplorerConfig.blockExplorerTestnetTransactionCustom,
      setBlockExplorer,
    }),
    [
      totalBalance,
      addressesUnified,
      addressesTransparent,
      bookShown,
      valueTransfers,
      messages,
      sendPageState,
      info,
      syncingStatus,
      verificationProgress,
      readOnly,
      fetchError,
      currentWallet,
      currentWalletOpenError,
      wallets,
      birthday,
      orchardPool,
      saplingPool,
      transparentPool,
      swapToState,
      errorModal,
      confirmModal,
      openErrorModal,
      closeErrorModal,
      openConfirmModal,
      closeConfirmModal,
      setSendTo,
      setSwapTo,
      discreet,
      calculateShieldFee,
      shieldQuoteReason,
      handleShieldButton,
      addAddressBookEntry,
      removeSwapRecord,
      zecPrice,
      fiat,
      setFiatCurrency,
      shownMixnetView,
      serverHealth,
      rotateServer,
      switchServer,
      delegateServerChoice,
      navigateToLoadingScreenChangingWallet,
      avoidedServers,
      returnToOurServer,
      stayOnServer,
      blockExplorerConfig,
      setBlockExplorer,
    ],
  );

  // The key the swap provider is rendered under, which must not move while the
  // loading screen is working: see `nextSwapProviderKey`.
  const swapWalletKey = useRef<string | number>(NO_WALLET_KEY);
  swapWalletKey.current = nextSwapProviderKey(swapWalletKey.current, location.pathname, currentWallet?.id);

  if (!lockChecked) return null;

  if (locked) {
    return (
      <ContextAppProvider value={contextAppState}>
        <LockScreen onUnlock={() => setLocked(false)} />
      </ContextAppProvider>
    );
  }

  return (
    <ContextAppProvider value={contextAppState}>
      <SyncAllContext.Provider value={syncAll}>
        {appLocked && <AppLock onUnlock={unlockApp} />}
        {confirmModal.modalIsOpen && <ConfirmModal closeModal={closeConfirmModal} />}
        {shieldModalOpen && (
          <ShieldModal onClose={() => setShieldModalOpen(false)} shield={runRPCShieldTransparentBalanceToOrchard} />
        )}
        {errorModal.modalIsOpen && <ErrorModal closeModal={closeErrorModal} />}

        {/* The swap store binds against the loaded wallet's UFVK, which needs the
          lightclient up. `currentWallet` is set while the loading screen is
          still opening the wallet, so it is not that signal: leaving the
          loading route is. Keyed by the wallet, held still while that route is
          on screen, so a switch rebinds the store and re-arms the poller
          against the new one. */}
        <SwapServiceProvider
          key={swapWalletKey.current}
          chainName={currentWallet?.chain_name ?? ServerChainNameEnum.mainChainName}
          enabled={!!currentWallet && !currentWalletOpenError && location.pathname !== routes.LOADING}
          offline={isOffline(currentWallet)}
        >
          <SwapExpiryNotice />
          <OwnSwapTags claim={claimSwapTags} />
          <SavedAddress
            enabled={!!currentWallet && !currentWalletOpenError && location.pathname !== routes.LOADING}
            onSaved={reloadWallets}
          />
          <UpdateCheck />
          <div className={styles.frame}>
            {location.pathname !== "/" && !location.pathname.toLowerCase().includes("zingo") && (
              <Sidebar
                doRescan={runRPCRescan}
                navigateToLoadingScreenChangingWallet={navigateToLoadingScreenChangingWallet}
                renameWallet={renameWallet}
                orderWallets={orderWallets}
                lockApp={canLock ? lockApp : undefined}
              />
            )}

            <div className={styles.mainColumn}>
              {/* Over every screen, so a run in the background is in sight wherever
                  the user is. Not on its own detail screen, which says all of it
                  and more. */}
              {location.pathname !== routes.LOADING && location.pathname !== routes.SYNCALL && <SyncAllBanner />}
              <main className={styles.main}>
                <Routes>
                  <Route
                    path={routes.SEND}
                    element={
                      <Send
                        sendTransaction={runRPCSendTransaction}
                        setSendPageState={setSendPageState}
                        addAddressBookEntry={addAddressBookEntry}
                        followZnsAlias={followZnsAlias}
                      />
                    }
                  />
                  <Route path={routes.RECEIVE} element={<Receive tagOwnAddress={tagOwnAddress} />} />
                  <Route
                    path={routes.ADDRESSBOOK}
                    element={
                      <AddressBook
                        addAddressBookEntry={addAddressBookEntry}
                        editAddressBookEntry={editAddressBookEntry}
                        removeAddressBookEntry={removeAddressBookEntry}
                      />
                    }
                  />
                  <Route
                    path={routes.DASHBOARD}
                    element={
                      <Dashboard
                        navigateToHistory={navigateToHistory}
                        sendTransaction={runRPCSendTransaction}
                        followZnsAlias={followZnsAlias}
                        doRescan={runRPCRescan}
                        resumeSwapDeposit={runRPCResumeSwapDeposit}
                      />
                    }
                  />
                  <Route path={routes.INSIGHT} element={<Insight />} />
                  <Route path={routes.HISTORY} element={<History resumeSwapDeposit={runRPCResumeSwapDeposit} />} />
                  <Route
                    path={routes.SWAP}
                    element={
                      <Swap
                        sendSwapDeposit={runRPCSendSwapDeposit}
                        resumeSwapDeposit={runRPCResumeSwapDeposit}
                        addAddressBookEntry={addAddressBookEntry}
                        tagSwapAddress={tagSwapAddress}
                      />
                    }
                  />
                  <Route path={routes.MESSAGES} element={<Messages />} />
                  <Route
                    path={routes.MIGRATION}
                    element={<OrchardMigration drainToIronwood={runRPCDrainToIronwood} />}
                  />
                  <Route
                    path={routes.ADDNEWWALLET}
                    element={
                      <AddNewWallet
                        closeModal={navigateToDashboard}
                        setWallets={setWallets}
                        removeAddresses={removeAddresses}
                        setCurrentWallet={setCurrentWallet}
                        navigateToLoadingScreenChangingWallet={navigateToLoadingScreenChangingWallet}
                        doSaveWallet={() => RPC.doSave()}
                        clearTimers={() => rpcRef.current?.clearTimers() ?? Promise.resolve()}
                        serverMoved={() => rpcRef.current?.configure()}
                      />
                    }
                  />
                  <Route path={routes.SYNCALL} element={<SyncAllWallets onClose={navigateToDashboard} />} />
                  <Route
                    path={routes.SEEDBACKUP}
                    element={<SeedBackup onClose={navigateToDashboard} markBackedUp={markBackedUp} />}
                  />
                  <Route path={routes.SETTINGS} element={<Settings />} />
                  <Route
                    path={routes.LOADING}
                    element={
                      <LoadingScreen
                        runRPCConfigure={() => rpcRef.current?.configure()}
                        setInfo={setInfo}
                        setReadOnly={setReadOnly}
                        navigateToDashboard={navigateToDashboard}
                        setBirthday={setBirthday}
                        setPools={setPools}
                        setWallets={setWallets}
                        setCurrentWallet={setCurrentWallet}
                        setCurrentWalletOpenError={setCurrentWalletOpenError}
                        setFetchError={setFetchError}
                        releaseForScreen={syncAll.releaseForScreen}
                      />
                    }
                  />
                </Routes>
              </main>
            </div>
          </div>
        </SwapServiceProvider>
      </SyncAllContext.Provider>
    </ContextAppProvider>
  );
};

export default AppRoutes;
