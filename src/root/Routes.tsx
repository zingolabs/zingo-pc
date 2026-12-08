import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import ReactModal from "react-modal";
import { Routes, Route, useNavigate, useLocation } from "react-router-dom";
import { ErrorModal } from "../components/errorModal";
import cstyles from "../components/common/Common.module.css";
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
  ServerClass,
  ServerChainNameEnum,
  ServerSelectionEnum,
  BlockExplorerEnum,
} from "../components/appstate";
import type { AddressBookEntryClass, AddressTags, SwapToType } from "../components/appstate";
import RPC from "../rpc/rpc";
import { ZcashURITarget } from "../utils/uris";
import pickRotationTarget from "../utils/pickRotationTarget";
import selectFastestServer from "../utils/selectFastestServer";
import { AddNewWallet } from "../components/addNewWallet";
import { AddressBook, AddressbookImpl } from "../components/addressBook";
import { bookWithTags, readAddressTags, writeAddressTags } from "../components/addressBook/AddressbookImpl";
import OwnSwapTags from "../components/swap/OwnSwapTags";
import { Sidebar } from "../components/sideBar";
import { WalletBar } from "../components/walletBar";
import { SyncAllBanner, SyncAllSettingsModal, SyncAllWallets } from "../components/syncAllWallets";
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
import { MixnetView, deriveMixnetView } from "../rpc/components/mixnetPresenter";
import { ServerHealthState } from "../rpc/components/serverHealth";
import { RPCMixnetStatusType } from "../rpc/components/RPCMixnetStatusType";
import { ConfirmModal } from "../components/confirmModal";
import ShieldResultContent from "./ShieldResultContent";
import LockScreen from "../components/lockScreen/LockScreen";
import AppSecurityModal from "../components/appSecurity/AppSecurityModal";
import ImportDataModal, { ImportScanResult } from "../components/importData/ImportDataModal";
import { DEFAULT_FIAT, FiatCode, FiatValue, isFiatCode, regionFiats } from "../price/fiatCurrencies";

const { ipcRenderer } = window.electronAPI;

function deepEqual(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

const AppRoutes: React.FC = () => {
  const navigate = useNavigate();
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
  const [syncAllSettingsOpen, setSyncAllSettingsOpen] = useState(false);
  const [birthday, setBirthdayState] = useState(defaultAppState.birthday);
  const [orchardPool, setOrchardPoolState] = useState(defaultAppState.orchardPool);
  const [saplingPool, setSaplingPoolState] = useState(defaultAppState.saplingPool);
  const [transparentPool, setTransparentPoolState] = useState(defaultAppState.transparentPool);
  const [errorModal, setErrorModalState] = useState(defaultAppState.errorModal);
  const [confirmModal, setConfirmModalState] = useState(defaultAppState.confirmModal);
  const [locked, setLocked] = useState(false);
  const [lockChecked, setLockChecked] = useState(false);
  const [securityModalOpen, setSecurityModalOpen] = useState(false);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [importScanResult, setImportScanResult] = useState<ImportScanResult | null>(null);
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
  const [serverHealth, setServerHealthState] = useState<ServerHealthState>(defaultAppState.serverHealth);
  const setMixnetView = useCallback((view: MixnetView) => setMixnetViewState(view), []);
  const setServerHealth = useCallback((health: ServerHealthState) => setServerHealthState(health), []);

  // Main pushes the Mixnet Mode status on every transition (bootstrapping,
  // narration, ready, died, switched_off); project it to the view instantly so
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
  // below, so consumers (Sidebar, BlockExplorerModal) read it directly from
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

      // Contacts saved as a ZNS alias move to the address it resolves to, so
      // the screens that label transactions by address recognise them. Not
      // awaited: startup must not wait on a resolver over the network. The
      // result is applied to the book as it is by then, so a contact added in
      // the meantime is kept; a name that does not resolve is tried next start.
      AddressbookImpl.resolveStoredZnsAliases(book)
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

      const [allSettings, authAvailability] = await Promise.all([
        ipcRenderer.invoke("loadSettings"),
        ipcRenderer.invoke("auth:check"),
      ]);
      const isLocked = !!(allSettings?.requireDeviceAuth && authAvailability === "available");
      setLocked(isLocked);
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

    const appsecurityListener = () => setSecurityModalOpen(true);
    const subscriptions = [ipcRenderer.on("appsecurity", appsecurityListener)];
    subscriptions.push(ipcRenderer.on("syncall-settings", () => setSyncAllSettingsOpen(true)));

    // Change wallet folder location — main process handles the dialog, picker, and restart.
    // Not while every wallet is being synced: the run is reading that folder.
    const changeWalletDirListener = () => {
      if (syncAllRunningRef.current) return;
      ipcRenderer.invoke("wallet-dir:change");
    };
    subscriptions.push(ipcRenderer.on("change-wallet-dir", changeWalletDirListener));

    // Import data from another installation — kick off the folder picker, then open the modal.
    const importDataListener = async () => {
      if (syncAllRunningRef.current) return;
      const result = await ipcRenderer.invoke("import:scan");
      if (result?.ok) {
        setImportScanResult(result as ImportScanResult);
        setImportModalOpen(true);
      }
      // Cancellation / no-data / same-folder errors are surfaced by main-process dialogs
      // or simply do nothing here — keep the renderer flow quiet.
    };
    subscriptions.push(ipcRenderer.on("import-data", importDataListener));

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
    ) => {
      const modal = new ConfirmModalClass();
      modal.modalIsOpen = true;
      modal.title = title;
      modal.body = body;
      modal.runAction = runAction;
      modal.alternate = alternate;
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

  // Changing the active server means reopening the wallet, the way the wallet
  // settings screen already does. Swapping the URI on a live client left it
  // unable to reach the new one, so every server picked that way looked dead.
  // `selection` is what the caller means by the move, and only the caller
  // knows. A hand pick from the list is the `list` mode by definition; a
  // rotation is auto doing exactly what auto is for and must stay on it.
  // Omitted, the mode is left alone — this function moves a server, and
  // deciding the mode on its behalf turned every rotation into a hand pick.
  const switchServer = useCallback(
    async (target: string, selection?: ServerSelectionEnum) => {
      const wallet: WalletType | null = currentWallet;
      if (!wallet?.uri || target === wallet.uri) {
        return;
      }
      // Probe before committing: reopening against a dead server would drop the
      // user on the wallet-open error screen instead of on their balances.
      const answered: ServerClass | null = await selectFastestServer([
        { uri: target, chain_name: wallet.chain_name, latency: null, default: false, obsolete: false },
      ]);
      if (!answered) {
        openErrorModal("Change Server", `${target} is not responding. Staying on the current server.`);
        return;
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
      navigateToLoadingScreenChangingWallet();
    },
    [currentWallet, openErrorModal, setCurrentWallet, setWallets, navigateToLoadingScreenChangingWallet],
  );

  // Hand the choice of server back to the wallet.
  //
  // The mode changes and the server does not. Auto means "you may move me",
  // not "move me now": the one in use was reachable a moment ago, and throwing
  // away a working connection to prove the point would cost a reload for
  // nothing. Rotation is what moves it, on its own trigger, when this one
  // stops answering.
  //
  // So no reopen either, unlike `switchServer` — nothing the session is
  // talking to has changed.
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
    const target: string | null = await pickRotationTarget(wallet.chain_name, rejected);
    if (!target) {
      openErrorModal("Change Server", "No other server is available for this network.");
      return;
    }
    // Remembered before the switch: reopening the wallet runs the boot-time
    // `auto` pick again, and without this it would take the registry head
    // straight back to the server just rejected.
    setAvoidedServers(rejected);
    await switchServer(target);
  }, [avoidedServers, currentWallet, openErrorModal, switchServer]);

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
    const incoming: ToAddrClass[] = (Array.isArray(target) ? target : [target]).map((t: ZcashURITarget) => {
      const to = new ToAddrClass();
      if (t.address) to.to = t.address;
      if (t.amount) to.amount = t.amount;
      if (t.memoString) to.memo = t.memoString;
      if (t.label) to.label = t.label;
      if (t.message) to.message = t.message;
      return to;
    });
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
      // Proposing is how the fee is asked for, and zingolib stores the
      // proposal it answers with — see the `clear_proposal` in the finally.
      const result: string = await native.shield();
      if (!result) {
        setFetchError("Shield", "the wallet returned no shielding quote");
        setShieldQuoteReason("the wallet returned no shielding quote");
        return 0;
      }
      const resultJSON = JSON.parse(result);
      if (resultJSON.error) {
        // A quote the wallet cannot give yet is an answer, not a fault: see
        // `shieldQuoteSaysNotYet`. No fee means no button, which is the right
        // screen either way.
        const reason: string = userFacingError(resultJSON.error);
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
      setShieldQuoteReason("");
      return resultJSON.fee ? resultJSON.fee / 10 ** 8 : 0;
    } catch (error) {
      console.error(`Critical Error calculate shield fee ${error}`);
      const reason: string = userFacingError(error);
      setShieldQuoteReason(reason);
      if (!shieldQuoteSaysNotYet(reason)) setFetchError("Shield", reason);
      return 0;
    } finally {
      // The proposal this quote stored, and the sync pause it holds, are
      // dropped as soon as the fee has been read. Nothing here is going to
      // send it: the Shield button proposes again when it is pressed.
      try {
        await native.clear_proposal();
      } catch (error) {
        console.error(`Error clearing the shield quote proposal ${error}`);
      }
    }
  }, [setFetchError]);

  const runRPCShieldTransparentBalanceToOrchard = useCallback(async (): Promise<string> => {
    return rpcRef.current!.shieldTransparentBalanceToIronwood();
  }, []);

  const handleShieldButtonConfirmed = useCallback(async () => {
    openErrorModal("Computing Transaction", "Please wait...This could take a while");
    setTimeout(async () => {
      try {
        // Throws on failure — the catch below surfaces it.
        const txidsResult: string = await runRPCShieldTransparentBalanceToOrchard();
        const txids: string[] = txidsResult.split(", ");
        const isMainnet = currentWallet?.chain_name === ServerChainNameEnum.mainChainName;
        openErrorModal(
          "Successfully Broadcast Transaction",
          <ShieldResultContent
            txids={txids}
            chainName={currentWallet?.chain_name}
            blockExplorerTransaction={
              isMainnet
                ? blockExplorerConfig.blockExplorerMainnetTransaction
                : blockExplorerConfig.blockExplorerTestnetTransaction
            }
            blockExplorerTransactionCustom={
              isMainnet
                ? blockExplorerConfig.blockExplorerMainnetTransactionCustom
                : blockExplorerConfig.blockExplorerTestnetTransactionCustom
            }
          />,
        );
      } catch (err) {
        openErrorModal("Error Shielding Transaction", `${err}`);
      }
    }, 10);
  }, [currentWallet, blockExplorerConfig, openErrorModal, runRPCShieldTransparentBalanceToOrchard]);

  const handleShieldButton = useCallback(() => {
    openConfirmModal("Shield Transparent Funds", "Please confirm the Action", handleShieldButtonConfirmed);
  }, [openConfirmModal, handleShieldButtonConfirmed]);

  const runRPCRescan = useCallback(() => {
    openConfirmModal("Rescan Wallet", "Please confirm the Action", async () => {
      await rpcRef.current?.refreshSync(true);
    });
  }, [openConfirmModal]);

  const runRPCSendTransaction = useCallback(async (sendJson: SendManyJsonType[]): Promise<string> => {
    try {
      const result: string = await rpcRef.current!.sendTransaction(sendJson);
      if (!result) throw result;
      return result;
    } catch (err) {
      console.error("route sendtx error", err);
      throw err;
    }
  }, []);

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
      calculateShieldFee,
      shieldQuoteReason,
      handleShieldButton,
      addAddressBookEntry,
      removeSwapRecord,
      zecPrice,
      fiat,
      setFiatCurrency,
      mixnetView,
      serverHealth,
      rotateServer,
      switchServer,
      delegateServerChoice,
      reopenWallet: navigateToLoadingScreenChangingWallet,
      avoidedServers,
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
      calculateShieldFee,
      shieldQuoteReason,
      handleShieldButton,
      addAddressBookEntry,
      removeSwapRecord,
      zecPrice,
      fiat,
      setFiatCurrency,
      mixnetView,
      serverHealth,
      rotateServer,
      switchServer,
      delegateServerChoice,
      navigateToLoadingScreenChangingWallet,
      avoidedServers,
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
        <AppSecurityModal isOpen={securityModalOpen} onClose={() => setSecurityModalOpen(false)} />
        <SyncAllSettingsModal isOpen={syncAllSettingsOpen} onClose={() => setSyncAllSettingsOpen(false)} />
        <ImportDataModal
          isOpen={importModalOpen}
          scanResult={importScanResult}
          onClose={() => {
            setImportModalOpen(false);
            setImportScanResult(null);
          }}
        />

        {confirmModal.modalIsOpen && <ConfirmModal closeModal={closeConfirmModal} />}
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
        >
          <SwapExpiryNotice />
          <OwnSwapTags claim={claimSwapTags} />
          <div style={{ overflow: "hidden" }}>
            {location.pathname !== "/" && !location.pathname.toLowerCase().includes("zingo") && (
              <div className={cstyles.sidebarcontainer}>
                <Sidebar doRescan={runRPCRescan} />
              </div>
            )}

            <div className={cstyles.contentcontainer}>
              {/* Above the routes rather than inside any of them: the wallet you
                are in and the server it talks to are true of every screen, and
                the server line had already been pasted into five of them
                separately. It hides itself when there is no wallet. */}
              {location.pathname !== routes.LOADING && !location.pathname.toLowerCase().includes("zingo") && (
                <WalletBar navigateToLoadingScreenChangingWallet={navigateToLoadingScreenChangingWallet} />
              )}
              {/* Under the wallet bar on every screen, so a run in the background is
                  in sight wherever the user is. Not on its own detail screen, which
                  says all of it and more. */}
              {location.pathname !== routes.LOADING && location.pathname !== routes.SYNCALL && <SyncAllBanner />}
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
                <Route path={routes.RECEIVE} element={<Receive />} />
                <Route
                  path={routes.ADDRESSBOOK}
                  element={
                    <AddressBook
                      addAddressBookEntry={addAddressBookEntry}
                      removeAddressBookEntry={removeAddressBookEntry}
                    />
                  }
                />
                <Route path={routes.DASHBOARD} element={<Dashboard navigateToHistory={navigateToHistory} />} />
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
                <Route path={routes.MIGRATION} element={<OrchardMigration drainToIronwood={runRPCDrainToIronwood} />} />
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
                    />
                  }
                />
                <Route path={routes.SYNCALL} element={<SyncAllWallets onClose={navigateToDashboard} />} />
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
            </div>
          </div>
        </SwapServiceProvider>
      </SyncAllContext.Provider>
    </ContextAppProvider>
  );
};

export default AppRoutes;
