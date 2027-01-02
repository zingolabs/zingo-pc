import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import {
  ChevronDownIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CoinsIcon,
  EyeIcon,
  FolderIcon,
  FolderInputIcon,
  ImageIcon,
  LanguagesIcon,
  type LucideIcon,
  PlusIcon,
  RefreshCwIcon,
} from "lucide-react";
import styles from "./AddNewWallet.module.css";
import { ContextApp } from "../../context/ContextAppState";
import {
  CreationTypeEnum,
  PerformanceLevelEnum,
  ServerClass,
  ServerSelectionEnum,
  WalletType,
  ServerChainNameEnum,
} from "../appstate";
import serverUrisList from "../../utils/serverUrisList";
import { userFacingError } from "../../utils/userFacingError";
import fetchServerList from "../../utils/fetchServerList";
import selectFastestServer from "../../utils/selectFastestServer";
import { defaultServerUri, withRecommended, withStatic } from "../../utils/recommendedServers";
import { serverChainOf } from "../../utils/serverChainOf";
import Utils from "../../utils/utils";
import { birthdayAdjustedNotice } from "../../utils/birthdayAdjustedNotice";
import { defaultWalletAlias } from "../../utils/defaultWalletAlias";
import { native, ipcRenderer, isFlatpak, isSandboxed } from "../../electronBridge";
import { useLocation } from "react-router-dom";
import RPC from "../../rpc/rpc";
import { useSwapService } from "../../context/ContextSwapService";
import { SwapStore, readCurrentWalletFingerprint } from "../../swap";
import { useI18n } from "../../i18n/i18n";
import AlertBanner from "../ui/AlertBanner";
import { StatusPill } from "../ui/Badge";
import Button from "../ui/Button";
import { DetailList, DetailRow } from "../ui/DetailList";
import FullScreen from "../ui/FullScreen";
import Icon from "../ui/Icon";
import { Modal } from "../ui/Modal";
import Select from "../ui/Select";
import WallpaperPicker, { useWallpaperLabel } from "../common/WallpaperPicker";
import { ImportFlow } from "../settings/ImportTab";
import { CurrencyPicker, LANGUAGE_NAMES, LanguagePicker } from "../settings/Pickers";
import { Segmented } from "../ui/Segmented";
import TextField, { TextArea } from "../ui/TextField";
import ServerChoice from "./ServerChoice";

type AddNewWalletProps = {
  closeModal: () => void;
  setWallets: (ws: WalletType[]) => void;
  /** Drops the address book entries of the given addresses. */
  removeAddresses: (addresses: string[]) => void;
  setCurrentWallet: (w: WalletType | null) => void;
  navigateToLoadingScreenChangingWallet: () => void;
  doSaveWallet: () => void;
  clearTimers: () => Promise<void>;
  /** The open wallet was moved to another server without being reopened. */
  serverMoved?: () => void;
};

type WalletKind = "new" | "seed" | "ufvk" | "file";

/** Saving settings: the new server is being asked, then the wallet reopens. */
type SaveState = "idle" | "testing" | "reopening";

/** The server test's budget, as selectFastestServer's. */
const TEST_SECONDS = 15;

const PERFORMANCE: PerformanceLevelEnum[] = [
  PerformanceLevelEnum.Low,
  PerformanceLevelEnum.Medium,
  PerformanceLevelEnum.High,
  PerformanceLevelEnum.Maximum,
];

const AddNewWallet: React.FC<AddNewWalletProps> = ({
  closeModal,
  setWallets,
  removeAddresses,
  setCurrentWallet,
  navigateToLoadingScreenChangingWallet,
  serverMoved,
  doSaveWallet,
  clearTimers,
}) => {
  const { t, language } = useI18n();
  const wallpaperLabel: string = useWallpaperLabel();
  const location = useLocation();
  let mode: "addnew" | "settings" | "delete" = "addnew";
  // A caller that already knows how the wallet is added skips the first step.
  let startType: WalletKind | undefined;
  if (location.state) {
    const locationState = location.state as {
      mode: "addnew" | "settings" | "delete";
      type?: WalletKind;
    };
    mode = locationState.mode;
    startType = locationState.type;
  }
  const context = useContext(ContextApp);
  const { openErrorModal, currentWallet, wallets, currentWalletOpenError, fiat } = context;
  const swapService = useSwapService();

  const [newWalletType, setNewWalletType] = useState<WalletKind>(startType ?? "new");
  const [step, setStep] = useState<1 | 2 | 3>(startType ? 2 : 1);
  const [advancedOpen, setAdvancedOpen] = useState<boolean>(false);
  /** What the first run opens over its steps. */
  const [overlay, setOverlay] = useState<"language" | "currency" | "wallpaper" | "import" | null>(null);
  const [seedPhrase, setSeedPhrase] = useState<string>("");
  const [birthday, setBirthday] = useState<string>("");
  const [ufvk, setUfvk] = useState<string>("");
  const [file, setFile] = useState<string>("");

  const [alias, setAlias] = useState<string>("");
  const newWalletAlias: string = useMemo(() => defaultWalletAlias((wallets ?? []).map((w) => w.alias)), [wallets]);
  const [performanceLevel, setPerformanceLevel] = useState<PerformanceLevelEnum>(PerformanceLevelEnum.High);

  const [selectedServer, setSelectedServer] = useState<string>("");
  const [selectedChain, setSelectedChain] = useState<ServerChainNameEnum | "">("");
  const [selectedSelection, setSelectedSelection] = useState<ServerSelectionEnum | "">("");

  const [autoServer, setAutoServer] = useState<string>("");
  // Create is disabled while this is true. Picking a server means racing a few
  // of them over the network, and letting Create fire in the meantime would
  // build the wallet against whichever URI happened to be chosen before.
  const [autoResolving, setAutoResolving] = useState<boolean>(false);
  const [customServer, setCustomServer] = useState<string>("");

  const [servers, setServers] = useState<ServerClass[]>(serverUrisList().filter((s: ServerClass) => !s.obsolete));

  /** What stopped the last action, shown above the buttons. */
  const [error, setError] = useState<string>("");
  const [busy, setBusy] = useState<boolean>(false);
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [testSeconds, setTestSeconds] = useState<number>(TEST_SECONDS);
  // Delete: whether a swap of this wallet still has a deposit the provider has
  // not settled. Asked when the dialog opens, so the warning is in it.
  const [inflight, setInflight] = useState<boolean>(false);
  /** Delete of a wallet whose file is gone: only its entry can go, so the dialog says Remove from list. */
  const [missing, setMissing] = useState<boolean>(false);

  const isSubmittingRef = useRef(false);
  /** Delete: the wallet was closed for it, so it has to be opened again if the delete fails. */
  const walletClosedRef = useRef(false);
  /** Delete: the swap records to clear once the file is gone, kept for a second try, when the wallet is closed. */
  const swapsRef = useRef<{ fingerprint: string; addresses: string[] } | null>(null);

  // Both public chains, once, when the dialog opens — the picker offers either
  // one and refetching on every chain switch would buy nothing. The static
  // servers follow the registry's, and a silent registry leaves only them.
  useEffect(() => {
    let dropped = false;
    (async () => {
      const [mainLive, testLive] = await Promise.all([
        fetchServerList(ServerChainNameEnum.mainChainName),
        fetchServerList(ServerChainNameEnum.testChainName),
      ]);
      if (dropped) {
        return;
      }
      setServers([
        ...withRecommended(ServerChainNameEnum.mainChainName, withStatic(ServerChainNameEnum.mainChainName, mainLive)),
        ...withRecommended(ServerChainNameEnum.testChainName, withStatic(ServerChainNameEnum.testChainName, testLive)),
      ]);
    })();
    return () => {
      dropped = true;
    };
  }, []);

  /**
   * The service is null off mainnet and before it finishes building. That is
   * "no opinion", not "nothing in flight" — but the same conditions mean no
   * swap could have been started in this session either.
   */
  useEffect(() => {
    if (mode !== "delete" || !swapService) return;
    let dropped = false;
    (async () => {
      try {
        const answer = await swapService.hasInflightDeposits();
        if (!dropped) setInflight(answer);
      } catch (e) {
        console.error(`Delete Wallet: could not check for in-flight swaps ${e}`);
      }
    })();
    return () => {
      dropped = true;
    };
  }, [mode, swapService]);

  useEffect(() => {
    if (mode !== "delete" || !currentWallet) return;
    let dropped = false;
    native
      .wallet_exists(
        currentWallet.uri,
        currentWallet.chain_name,
        currentWallet.performanceLevel,
        3,
        currentWallet.fileName,
      )
      .then((exists: boolean) => {
        if (!dropped) setMissing(!exists);
      })
      .catch((e: unknown) => console.error(`Delete Wallet: could not check the wallet file ${e}`));
    return () => {
      dropped = true;
    };
    // Asked once, for the wallet the dialog opened on.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode]);

  const activationHeight = {
    main: 419200,
    test: 280000,
    regtest: 1,
    "": 1,
  };

  // Which server "Automatic" means for a chain, right now.
  //
  // Creation cannot defer this the way a launch can: `init_new` connects to
  // `selectedServer` to build the wallet, so by then it has to be a real
  // server for the chain being created — and the app's saved URI belongs to
  // whatever chain it was last on, which is the whole hazard when the new
  // wallet is the first on a different one.
  //
  // Our server for that chain, as LoadingScreen takes it. Empty only for a
  // chain with no default, so a caller can say so instead of dialling another
  // chain's server.
  const resolveAutoServer = useCallback(
    async (chain: ServerChainNameEnum): Promise<string> => defaultServerUri(chain) ?? "",
    [],
  );

  // Choosing Automatic, and re-choosing it when the chain changes underneath.
  //
  // In settings the wallet already has a server for its chain and the chain
  // cannot change, so the existing one stands until the next launch re-picks.
  // Creating is the case that has to resolve now.
  const chooseAutomaticFor = useCallback(
    async (chain: ServerChainNameEnum) => {
      setSelectedSelection(ServerSelectionEnum.auto);
      setError("");
      if (mode !== "addnew") {
        // A wallet that was Offline has no server of its own to keep.
        setSelectedServer(autoServer || (defaultServerUri(currentWallet?.chain_name ?? chain) ?? ""));
        return;
      }
      setAutoResolving(true);
      try {
        const uri = await resolveAutoServer(chain);
        if (uri) {
          setAutoServer(uri);
          setSelectedServer(uri);
        } else {
          // Nothing answered for this chain. Said plainly, and the selection
          // dropped — leaving it on Automatic with another chain's server is
          // what creation would then dial.
          setSelectedServer("");
          setSelectedSelection("");
          setError(t("addwallet.err-no-auto", { network: Utils.chainDisplayName(chain) }));
        }
      } finally {
        setAutoResolving(false);
      }
    },
    [mode, autoServer, currentWallet, resolveAutoServer, t],
  );

  const chooseAutomatic = useCallback(() => {
    if (mode !== "addnew") {
      void chooseAutomaticFor(ServerChainNameEnum.mainChainName);
      return;
    }
    if (!selectedChain) return;
    void chooseAutomaticFor(selectedChain);
  }, [mode, selectedChain, chooseAutomaticFor]);

  const chooseList = (uri: string) => {
    setError("");
    setSelectedSelection(ServerSelectionEnum.list);
    setSelectedServer(uri);
  };

  const chooseCustom = (uri: string) => {
    setError("");
    setSelectedSelection(ServerSelectionEnum.custom);
    setCustomServer(uri);
    setSelectedServer(uri);
  };

  /** Offline names no server; leaving it goes to Automatic. */
  const chooseOffline = (offline: boolean) => {
    if (!offline) {
      chooseAutomatic();
      return;
    }
    setError("");
    setSelectedSelection(ServerSelectionEnum.offline);
    setSelectedServer("");
  };

  useEffect(() => {
    (async () => {
      // Try to read the default server
      const settings = await ipcRenderer.invoke("loadSettings");
      const currServer: string = currentWallet ? currentWallet.uri : settings.serveruri;
      const currChain: ServerChainNameEnum = currentWallet ? currentWallet.chain_name : settings.serverchain_name;
      const currSelection: ServerSelectionEnum = currentWallet ? currentWallet.selection : settings.serverselection;
      const safeChain = currChain || "";
      // A new wallet does not inherit Offline from the open one: it starts on Automatic.
      const fromOffline: boolean = mode === "addnew" && currSelection === ServerSelectionEnum.offline;
      const safeServer = fromOffline ? (defaultServerUri(safeChain) ?? "") : currServer || "";
      const safeSelection = fromOffline ? ServerSelectionEnum.auto : currSelection || "";
      setAutoServer(safeServer);
      setCustomServer(safeSelection === ServerSelectionEnum.custom ? safeServer : "");
      setSelectedServer(safeServer);
      setSelectedChain(safeChain);
      setSelectedSelection(safeSelection as ServerSelectionEnum | "");
      setError("");
      if (mode !== "addnew" && !!currentWallet) {
        // settings / delete: pre-fill with current wallet's data
        setAlias(currentWallet.alias);
        setPerformanceLevel(currentWallet.performanceLevel);
        setFile(currentWallet.fileName);
      } else if (mode === "addnew") {
        // addnew: this component instance may be reused after the user was on
        // settings or delete (same route, only location.state changes). Reset
        // the wallet-specific fields so values from the previous mode don't bleed in.
        setAlias("");
        setPerformanceLevel(PerformanceLevelEnum.High);
        setFile("");
        setSeedPhrase("");
        setBirthday("");
        setUfvk("");
      }
    })();
  }, [currentWallet, mode, startType]);

  // Where the steps start, set at once: the settings read above lands later,
  // and must not take back a step already chosen.
  useEffect(() => {
    if (mode !== "addnew") return;
    setNewWalletType(startType ?? "new");
    setStep(startType ? 2 : 1);
  }, [mode, startType]);

  // The countdown while the new server is asked.
  useEffect(() => {
    if (saveState !== "testing") return;
    setTestSeconds(TEST_SECONDS);
    const timer = setInterval(() => setTestSeconds((s) => Math.max(0, s - 1)), 1000);
    return () => clearInterval(timer);
  }, [saveState]);

  const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

  const nextWalletName = async () => {
    let maxId = !!wallets && wallets.length > 0 ? Math.max(...wallets.map((w) => w.id)) : 3;
    if (maxId < 3) {
      maxId = 3;
    }
    let next = maxId + 1;
    // we need to check if this file already exists
    let nextWalletName = `zingo-wallet-${next}.dat`;

    while (true) {
      console.log(next, nextWalletName);
      const walletExistsResult: boolean = await native.wallet_exists(
        selectedServer,
        selectedChain ? selectedChain : ServerChainNameEnum.mainChainName,
        performanceLevel,
        3,
        nextWalletName,
      );
      if (walletExistsResult) {
        next = next + 1;
        nextWalletName = `zingo-wallet-${next}.dat`;
        console.log("NEXT", next, nextWalletName);
      } else {
        break;
      }
    }

    return { next, nextWalletName };
  };

  const createNextWallet = async (id: number, wallet_name: string) => {
    const currentWallet: WalletType = {
      id,
      fileName: wallet_name, // by default: zingo-wallet.dat
      alias: alias.trim() || newWalletAlias,
      chain_name: selectedChain ? selectedChain : ServerChainNameEnum.mainChainName,
      creationType:
        newWalletType === "ufvk"
          ? CreationTypeEnum.Ufvk
          : newWalletType === "file"
            ? CreationTypeEnum.File
            : CreationTypeEnum.Seed,
      uri: selectedServer,
      selection: selectedSelection ? selectedSelection : ServerSelectionEnum.auto,
      performanceLevel: performanceLevel,
      // Restored from its seed: the user has it already.
      ...(newWalletType === "new" ? { backedUp: false } : newWalletType === "seed" ? { backedUp: true } : {}),
    };
    await ipcRenderer.invoke("wallets:add", currentWallet);
  };

  /**
   * The created wallet becomes the current one and opens. The start screen is
   * what puts it in the context: doing it here would mount this screen again,
   * back on its first step, until the start screen shows.
   */
  const openCreated = async (id: number) => {
    await clearTimers();
    await ipcRenderer.invoke("saveSettings", { key: "serveruri", value: selectedServer });
    await ipcRenderer.invoke("saveSettings", { key: "serverchain_name", value: selectedChain });
    await ipcRenderer.invoke("saveSettings", { key: "serverselection", value: selectedSelection });
    await ipcRenderer.invoke("saveSettings", { key: "currentwalletid", value: id });
    // save the wallet
    doSaveWallet();
    await delay(1000);
    navigateToLoadingScreenChangingWallet();
  };

  /** A failed init rejects (typed error on the throw channel): say so here and reopen the previous wallet. */
  const failed = (what: string, err: unknown) => {
    console.error(`Critical Error ${what} ${err}`);
    setError(`${err}`);
    loadCurrentWallet();
  };

  const doCreateNewWallet = async () => {
    try {
      const { next: id, nextWalletName: wallet_name } = await nextWalletName();
      await native.init_new(
        selectedServer,
        selectedChain ? selectedChain : ServerChainNameEnum.mainChainName,
        performanceLevel,
        3,
        wallet_name,
      );
      await createNextWallet(id, wallet_name);
      await openCreated(id);
    } catch (err) {
      failed("create new wallet", err);
    }
  };

  const doRestoreSeedWallet = async () => {
    try {
      const { next: id, nextWalletName: wallet_name } = await nextWalletName();
      await native.init_from_seed(
        seedPhrase,
        Number(birthday),
        selectedServer,
        selectedChain ? selectedChain : ServerChainNameEnum.mainChainName,
        performanceLevel,
        3,
        wallet_name,
      );
      await createNextWallet(id, wallet_name);
      setSeedPhrase("");
      await openCreated(id);
    } catch (err) {
      failed("restore from seed", err);
    }
  };

  const doRestoreUfvkWallet = async () => {
    try {
      // Trim user-pasted whitespace before parsing.
      const ufvkInput = ufvk.trim();

      // Validate the UFVK cryptographically via Rust (`parse_ufvk`), which
      // returns either an "Error:" string or a JSON object with
      //   { status, chain_name, address_kind, pools_available }
      // so a malformed key with the right prefix is caught here, not later
      // inside init_from_ufvk with a generic error.
      const parseResult: string = await native.parse_ufvk(ufvkInput);
      if (!parseResult) {
        setError(t("addwallet.err-ufvk-parse"));
        return;
      }
      let parsed: { status?: string; chain_name?: string };
      try {
        parsed = JSON.parse(parseResult);
      } catch {
        setError(t("addwallet.err-ufvk-parse"));
        return;
      }
      if (parsed.status !== "success") {
        setError(t("addwallet.err-ufvk-invalid"));
        return;
      }
      const effectiveChain = selectedChain ? selectedChain : ServerChainNameEnum.mainChainName;
      if (parsed.chain_name !== effectiveChain) {
        setError(
          t("addwallet.err-ufvk-chain", {
            key: Utils.chainDisplayName(parsed.chain_name),
            network: Utils.chainDisplayName(effectiveChain),
          }),
        );
        return;
      }

      const { next: id, nextWalletName: wallet_name } = await nextWalletName();
      await native.init_from_ufvk(
        ufvkInput,
        Number(birthday),
        selectedServer,
        effectiveChain,
        performanceLevel,
        3,
        wallet_name,
      );
      await createNextWallet(id, wallet_name);
      setUfvk("");
      await openCreated(id);
    } catch (err) {
      failed("restore from ufvk", err);
    }
  };

  const doRestoreFileWallet = async () => {
    try {
      // only needs the id, it have the wallet_name already
      const { next: id } = await nextWalletName();
      const wallet_name: string = file;
      const result: string = await native.init_from_b64(
        selectedServer,
        selectedChain ? selectedChain : ServerChainNameEnum.mainChainName,
        performanceLevel,
        3,
        wallet_name,
      );
      // Success is always a JSON payload.
      const resultJSON = JSON.parse(result);
      const birthday: number = resultJSON.birthday;

      // Both ends, said rather than refused: the birthday recorded in a .dat is
      // metadata, and refusing the restore over it would leave the user
      // without their wallet. Below activation zingolib has already raised it;
      // above the tip, a slipped digit puts the wallet ahead of the chain and
      // sync refuses until it is corrected. A dialog, since the wallet opens
      // right after and this one closes.
      const tipForFile: number | null = await (async () => {
        try {
          if (!selectedServer) return null;
          const height = Number(await native.get_latest_block_server(selectedServer));
          return Number.isFinite(height) ? height : null;
        } catch {
          return null;
        }
      })();
      const adjusted: string | null = birthdayAdjustedNotice(resultJSON);
      if (adjusted) {
        openErrorModal("Restoring wallet from file", adjusted);
      } else if (tipForFile !== null && birthday > tipForFile) {
        openErrorModal(
          "Restoring wallet from file",
          `The birthday found (${birthday}) is past the current block height (${tipForFile}). A wallet cannot start in the future, and this one will not sync until the birthday is corrected.`,
        );
      }

      await createNextWallet(id, wallet_name);
      await openCreated(id);
    } catch (err) {
      failed("restore from file", err);
    }
  };

  const loadCurrentWallet = async () => {
    if (currentWallet) {
      try {
        // A failed init rejects (typed error on the throw channel).
        await native.init_from_b64(
          currentWallet.uri,
          currentWallet.chain_name,
          currentWallet.performanceLevel,
          3,
          currentWallet.fileName,
        );
      } catch (err) {
        setError(`${err}`);
      }
    }
  };

  const doSave = async () => {
    if (!!currentWallet) {
      if (selectedChain !== currentWallet.chain_name) {
        setError(t("addwallet.err-chain-change"));
        return;
      }
      const goesOffline: boolean = selectedSelection === ServerSelectionEnum.offline;
      const serverChanged: boolean = selectedServer !== currentWallet.uri;
      // A new performance level only takes hold on a wallet opened with it,
      // and Automatic takes our server answering or not.
      const reopens: boolean =
        performanceLevel !== currentWallet.performanceLevel || selectedSelection === ServerSelectionEnum.auto;
      // A typed server is the one choice no list vetted, and zingolib
      // connects to a server of any network.
      if (serverChanged && selectedSelection === ServerSelectionEnum.custom) {
        const theirs: string | null = await serverChainOf(selectedServer);
        if (theirs && theirs !== currentWallet.chain_name) {
          setError(
            t("addwallet.err-server-network", {
              server: selectedServer,
              theirs: Utils.chainDisplayName(theirs as ServerChainNameEnum) || theirs,
              network: Utils.chainDisplayName(currentWallet.chain_name),
            }),
          );
          return;
        }
      }
      let movedInPlace = false;
      if (serverChanged && !reopens) {
        // The open wallet moves there in place, and the connect is the test.
        // Offline is the empty server: the wallet lets go of the one it had.
        setSaveState("testing");
        try {
          await native.change_server(selectedServer);
          movedInPlace = true;
        } catch (err) {
          console.error(`Error changing server ${err}`);
          setSaveState("idle");
          setError(t("addwallet.err-server-refused", { server: selectedServer }));
          return;
        }
      } else if (serverChanged && selectedSelection !== ServerSelectionEnum.auto && !goesOffline) {
        // verify the server right here, before the wallet reopens on it
        setSaveState("testing");
        const serverFaster = await selectFastestServer([
          {
            uri: selectedServer,
            chain_name: selectedChain,
            latency: null,
            default: false,
            obsolete: false,
          } as ServerClass,
        ]);
        if (!serverFaster) {
          setSaveState("idle");
          setError(t("addwallet.err-server-silent", { server: selectedServer, seconds: TEST_SECONDS }));
          return;
        }
      }
      // Over the record it had: what this form does not edit stays, the
      // seed backup mark and the last known path among it.
      const currentWalletSave: WalletType = {
        ...currentWallet,
        alias,
        chain_name: selectedChain ? selectedChain : ServerChainNameEnum.mainChainName,
        uri: selectedServer,
        selection: selectedSelection ? selectedSelection : ServerSelectionEnum.auto,
        performanceLevel: performanceLevel,
      };
      await ipcRenderer.invoke("wallets:update", currentWalletSave);
      // re-fetching wallets
      const newWallets = await ipcRenderer.invoke("wallets:all");
      setWallets(newWallets);
      const needStart: boolean = !movedInPlace && (serverChanged || reopens);
      setCurrentWallet(currentWalletSave);
      if (movedInPlace) serverMoved?.();
      if (needStart) {
        setSaveState("reopening");
        await delay(1000);
        navigateToLoadingScreenChangingWallet();
      } else {
        setSaveState("idle");
        closeModal();
      }
    }
  };

  /**
   * Deleting the wallet is the one flow that stops its swaps being tracked, so
   * the dialog says so before the button is pressed (`inflight`). For a wallet
   * opened from an existing file the stop is temporary and the records
   * survive; everywhere else the delete destroys them.
   */
  const performDelete = async () => {
    if (!!currentWallet) {
      try {
        await clearTimers();
        const walletExistsResult: boolean = await native.wallet_exists(
          currentWallet.uri,
          currentWallet.chain_name,
          currentWallet.performanceLevel,
          3,
          currentWallet.fileName,
        );
        // A wallet opened from an existing file leaves that file where it was.
        const deletesFile: boolean = walletExistsResult && currentWallet.creationType !== CreationTypeEnum.File;
        if (walletExistsResult) {
          // interrupt syncing, just in case.
          // only if the App is going to delete the DAT file.
          if (!currentWalletOpenError && deletesFile) {
            // doesn't matter if stop sync fails, let's delete it.
            try {
              const resultInterrupt: string = await native.stop_sync();
              console.log("Stopping sync ...", resultInterrupt);
            } catch (err) {
              console.error(`Stopping sync Error ${err}`);
            }
          }
          // Before the wallet is closed, which is what takes the UFVK — and with
          // it the only way to name this wallet's swap bucket — out of reach.
          // Skipped rather than guessed when the fingerprint comes back empty:
          // a wrong key would wipe a different wallet's records.
          //
          // A wallet opened from an existing .DAT is the exception, because the
          // delete below leaves that file where it was. The wallet outlives the
          // entry being removed here and can be opened again tomorrow, and it
          // would come back to an empty history: same file, same UFVK, so the
          // same bucket key, with the records cleared by a delete that never
          // destroyed the wallet. The records stay with the file that stays.
          if (currentWallet.creationType === CreationTypeEnum.File) {
            console.log("Delete Wallet: opened from an existing file, keeping its swap records with it");
          } else {
            const fingerprint = await readCurrentWalletFingerprint();
            if (fingerprint) {
              swapsRef.current = { fingerprint, addresses: await SwapStore.madeAddresses() };
            } else {
              console.log("Delete Wallet: no fingerprint, leaving the swap bucket alone");
            }
          }
        } else {
          // No file means no keys and no fingerprint, so its swap records stay
          // where they are; the entry still has to go from the list.
          console.log("Delete Wallet: the wallet file is missing, removing the entry only");
        }
        // The file goes first: a wallet whose file cannot be deleted stays in the
        // list. `delete_wallet` closes the wallet itself, and waits for its last
        // save, which would write the file again.
        walletClosedRef.current = true;
        if (deletesFile) {
          await native.delete_wallet(
            currentWallet.uri,
            currentWallet.chain_name,
            currentWallet.performanceLevel,
            3,
            currentWallet.fileName ? currentWallet.fileName : "zingo-wallet.dat",
          );
          if (swapsRef.current) {
            // The address book is shared by every wallet: the tags of the
            // addresses this wallet's swaps made go with its swaps.
            removeAddresses(swapsRef.current.addresses);
            await SwapStore.clearForWallet(swapsRef.current.fingerprint);
          }
        } else {
          await RPC.deinitialize();
        }

        // remove the actual wallet
        await ipcRenderer.invoke("wallets:remove", currentWallet.id);
        await ipcRenderer.invoke("saveSettings", { key: "currentwalletid", value: null });

        // The start screen reads the list again and opens the next wallet, or Add
        // wallet's first step when none is left.
        navigateToLoadingScreenChangingWallet();
      } catch (err) {
        console.error(`Critical Error delete wallet ${err}`);
        setError(t("addwallet.err-delete", { reason: userFacingError(err) }));
      }
    }
  };

  /** After a delete that failed the wallet is closed: leaving opens it again. */
  const leaveDelete = () => (walletClosedRef.current ? navigateToLoadingScreenChangingWallet() : closeModal());

  /** Checks the form before anything is created: each refusal says why. */
  const invalidReason = async (): Promise<string> => {
    if (!selectedChain) return t("addwallet.err-network");
    const offline: boolean = selectedSelection === ServerSelectionEnum.offline;
    if (!offline && (!selectedServer || !selectedSelection)) return t("addwallet.err-server");
    if (mode !== "addnew") return "";
    const floor = activationHeight[selectedChain];
    if (newWalletType === "seed" && !seedPhrase) return t("addwallet.err-seed");
    if (newWalletType === "ufvk" && !ufvk) return t("addwallet.err-ufvk");
    if (newWalletType === "file" && !file) return t("addwallet.err-file");
    if (newWalletType === "seed" || newWalletType === "ufvk") {
      if (!birthday) return t("addwallet.err-birthday", { floor });
      if (Number(birthday) < floor) return t("addwallet.err-birthday-low", { floor });
      // And an upper bound, which is the one a slipped digit needs.
      //
      // A birthday past the chain tip is not a wallet that will catch up
      // later: zingolib refuses to sync at all and the app retries that every
      // ten seconds, saying nothing on screen.
      //
      // The tip is asked of the server already chosen for this wallet. An
      // unreachable one leaves it unknown, and an unknown tip must not block a
      // creation the user may well be doing offline on purpose — the floor
      // above still holds either way.
      let tip: number | null = null;
      try {
        const height = offline ? NaN : Number(await native.get_latest_block_server(selectedServer));
        tip = Number.isFinite(height) ? height : null;
      } catch {
        tip = null;
      }
      if (tip !== null && Number(birthday) > tip) return t("addwallet.err-birthday-high", { birthday, tip });
    }
    return "";
  };

  const submitAction = async () => {
    if (isSubmittingRef.current) {
      return;
    }
    isSubmittingRef.current = true;
    setError("");
    setBusy(true);
    try {
      if (mode === "delete") {
        await performDelete();
        return;
      }
      const reason = await invalidReason();
      if (reason) {
        setError(reason);
        return;
      }
      if (mode === "settings") {
        await doSave();
        return;
      }
      if (newWalletType === "new") await doCreateNewWallet();
      if (newWalletType === "seed") await doRestoreSeedWallet();
      if (newWalletType === "ufvk") await doRestoreUfvkWallet();
      if (newWalletType === "file") await doRestoreFileWallet();
    } finally {
      setBusy(false);
      isSubmittingRef.current = false;
    }
  };

  const changeChain = (chain: ServerChainNameEnum) => {
    setError("");
    setSelectedChain(chain);
    // Automatic is a choice about how to pick, not about which server, so it
    // survives the chain change and re-picks for the new one. Everything below
    // decides a specific server, and those are the ones a new chain invalidates.
    if (selectedSelection === ServerSelectionEnum.auto) {
      void chooseAutomaticFor(chain);
      return;
    }
    if (selectedSelection === ServerSelectionEnum.offline) return;
    const listed = servers.filter((s) => s.chain_name === chain);
    if (listed.length === 0) {
      setSelectedSelection(ServerSelectionEnum.custom);
      setSelectedServer(customServer);
    } else if (selectedSelection !== ServerSelectionEnum.custom || !customServer) {
      setSelectedSelection(ServerSelectionEnum.list);
      setSelectedServer(listed[0].uri);
    }
  };

  const updateBirthday = (e: React.ChangeEvent<HTMLInputElement>) => {
    setError("");
    setBirthday(isNaN(parseInt(e.target.value)) ? "" : e.target.value);
  };

  const working = busy || autoResolving || saveState !== "idle";
  const networkName = Utils.chainDisplayName(selectedChain || currentWallet?.chain_name);
  const fileName: string =
    currentWallet && currentWallet.creationType === CreationTypeEnum.Main ? "zingo-wallet.dat" : file;

  const footer = (
    <>
      <Button
        variant="quiet"
        onClick={mode === "delete" ? leaveDelete : closeModal}
        disabled={working && mode !== "addnew"}
      >
        {t("addwallet.cancel")}
      </Button>
      {mode === "delete" ? (
        <Button variant="danger" busy={busy} onClick={submitAction}>
          {missing ? t("addwallet.remove") : t("addwallet.delete")}
        </Button>
      ) : (
        <Button variant="primary" busy={busy && saveState === "idle"} disabled={working} onClick={submitAction}>
          {mode === "settings"
            ? saveState === "testing"
              ? t("addwallet.testing")
              : saveState === "reopening"
                ? t("addwallet.reopening")
                : t("addwallet.save")
            : t(`addwallet.submit-${newWalletType}`)}
        </Button>
      )}
    </>
  );

  const serverChoice = (aside: string, customHelp?: string) =>
    selectedChain ? (
      <ServerChoice
        chain={selectedChain}
        selection={selectedSelection}
        server={selectedServer}
        customServer={customServer}
        servers={servers}
        autoResolving={autoResolving}
        disabled={saveState !== "idle"}
        aside={aside}
        customHelp={customHelp}
        onAuto={chooseAutomatic}
        onList={chooseList}
        onCustom={chooseCustom}
        onOffline={chooseOffline}
        currentUri={mode === "settings" ? currentWallet?.uri : undefined}
      />
    ) : null;

  const performance = (aside: string, help?: string) => (
    <div className={styles.group}>
      <div className={styles.groupHead}>
        <span className={styles.groupLabel}>{t("addwallet.performance")}</span>
        <span className={styles.aside}>{aside}</span>
      </div>
      <Segmented<PerformanceLevelEnum>
        label={t("addwallet.performance")}
        value={performanceLevel}
        onChange={(p) => saveState === "idle" && setPerformanceLevel(p)}
        options={PERFORMANCE.map((p) => ({ value: p, label: t(`addwallet.perf-${p.toLowerCase()}`) }))}
      />
      {help && <div className={styles.help}>{help}</div>}
    </div>
  );

  const errorBanner = error ? (
    <AlertBanner tone="danger" className={styles.error}>
      {error}
    </AlertBanner>
  ) : null;

  if (mode === "delete") {
    const keepsItsRecords: boolean = currentWallet?.creationType === CreationTypeEnum.File;
    return (
      <Modal
        isOpen
        onClose={leaveDelete}
        dismissible={!busy}
        title={missing ? t("addwallet.remove-title") : t("addwallet.delete-title")}
        footer={footer}
      >
        {inflight && !missing && (
          <AlertBanner tone="danger" title={t("addwallet.swap-inflight")}>
            {keepsItsRecords ? t("addwallet.swap-inflight-file") : t("addwallet.swap-inflight-seed")}
          </AlertBanner>
        )}
        <p className={styles.text}>
          {missing ? t("addwallet.remove-text-before") : t("addwallet.delete-text-before")}{" "}
          <strong className={styles.strong}>{currentWallet?.alias}</strong>{" "}
          {missing
            ? t("addwallet.remove-text-after")
            : keepsItsRecords
              ? t("addwallet.delete-text-file")
              : t("addwallet.delete-text-after")}
        </p>
        {errorBanner}
      </Modal>
    );
  }

  if (mode === "settings") {
    return (
      <Modal
        isOpen
        onClose={closeModal}
        dismissible={saveState === "idle"}
        title={t("addwallet.settings-title")}
        footer={footer}
      >
        <TextField
          label={t("addwallet.name")}
          value={alias}
          disabled={saveState !== "idle"}
          onChange={(e) => setAlias(e.target.value)}
        />
        <DetailList>
          <DetailRow label={t("addwallet.network-ro")} value={networkName} />
          <DetailRow label={t("addwallet.file-ro")} value={fileName} mono />
        </DetailList>
        {performance(t("addwallet.perf-default"), t("addwallet.perf-help"))}
        {serverChoice(t("addwallet.tested-aside", { seconds: TEST_SECONDS }), t("addwallet.custom-help-settings"))}
        {saveState === "testing" && (
          <div className={styles.note}>
            <span>{t("addwallet.testing-note", { seconds: testSeconds })}</span>
            <StatusPill tone="warning">{t("addwallet.testing-pill")}</StatusPill>
          </div>
        )}
        {saveState === "reopening" && (
          <div className={styles.note}>
            <span>{t("addwallet.reopening-note", { name: alias })}</span>
            <StatusPill tone="accent">{t("addwallet.reopening-pill")}</StatusPill>
          </div>
        )}
        {errorBanner}
      </Modal>
    );
  }

  // The first wallet is added full screen, on the wallpaper; any other in a dialog over the app.
  const firstRun: boolean = !wallets || wallets.length === 0;
  // Only where the sandbox keeps the old installation out of reach, as in Settings.
  const offersImport: boolean = isSandboxed || isFlatpak;
  const restoring = newWalletType !== "new";
  const floor = activationHeight[selectedChain];
  const selectionName: string =
    selectedSelection === ServerSelectionEnum.list
      ? t("addwallet.server-list")
      : selectedSelection === ServerSelectionEnum.custom
        ? t("addwallet.server-custom")
        : selectedSelection === ServerSelectionEnum.offline
          ? t("server.offline")
          : t("addwallet.server-auto");
  const performanceName: string = t(`addwallet.perf-${performanceLevel.toLowerCase()}`);

  const pickKind = (kind: WalletKind) => {
    setError("");
    setNewWalletType(kind);
    setStep(2);
  };

  const back = () => {
    setError("");
    setStep((s) => (s === 3 ? 2 : 1));
  };

  /** Step two goes on only once what it holds would be accepted. */
  const toReview = async () => {
    if (isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setError("");
    setBusy(true);
    try {
      const reason = await invalidReason();
      if (reason) {
        setError(reason);
        return;
      }
      setStep(3);
    } finally {
      setBusy(false);
      isSubmittingRef.current = false;
    }
  };

  const stepper = (
    <div className={styles.stepper}>
      <button
        type="button"
        className={`${styles.back} ${step === 1 ? styles.hidden : ""}`}
        onClick={back}
        disabled={step === 1 || working}
        aria-hidden={step === 1 || undefined}
        tabIndex={step === 1 ? -1 : undefined}
      >
        <Icon icon={ChevronLeftIcon} size="md" />
        {t("addwallet.back")}
      </button>
      <span className={styles.pills} aria-hidden="true">
        {[1, 2, 3].map((n) => (
          <span key={n} className={`${styles.pill} ${n === step ? styles.pillOn : n < step ? styles.pillDone : ""}`} />
        ))}
      </span>
      <span className={styles.stepCount}>{`${step} / 3`}</span>
    </div>
  );

  const option = (kind: WalletKind, icon: LucideIcon, accent: boolean) => (
    <button type="button" className={styles.option} onClick={() => pickKind(kind)}>
      <span className={`${styles.optionIcon} ${accent ? styles.optionIconAccent : ""}`}>
        <Icon icon={icon} size="md" />
      </span>
      <span className={styles.optionText}>
        <span className={styles.optionTitle}>{t(`addwallet.opt-${kind}-title`)}</span>
        <span className={styles.optionSub}>{t(`addwallet.opt-${kind}-sub`)}</span>
      </span>
      <Icon icon={ChevronRightIcon} size="md" className={styles.optionChevron} />
    </button>
  );

  const stepOne = (
    <>
      <div className={styles.intro}>
        <h1 className={styles.introTitle}>{t("addwallet.wizard-title")}</h1>
        <p className={styles.introSub}>{t("addwallet.wizard-sub")}</p>
      </div>
      <div className={styles.options}>
        {option("new", PlusIcon, true)}
        {option("seed", RefreshCwIcon, false)}
      </div>
      <div className={styles.more}>
        <div className={styles.or}>
          <span />
          {t("addwallet.or")}
          <span />
        </div>
        <div className={styles.moreGrid}>
          <button type="button" className={styles.smallOption} onClick={() => pickKind("ufvk")}>
            <Icon icon={EyeIcon} size="md" className={styles.smallIcon} />
            {t("addwallet.opt-ufvk")}
          </button>
          <button type="button" className={styles.smallOption} onClick={() => pickKind("file")}>
            <Icon icon={FolderIcon} size="md" className={styles.smallIcon} />
            {t("addwallet.opt-file")}
          </button>
        </div>
        {firstRun && offersImport && (
          <button type="button" className={styles.importOption} onClick={() => setOverlay("import")}>
            <span className={styles.importIcon}>
              <Icon icon={FolderInputIcon} size="md" />
            </span>
            <span className={styles.optionText}>
              <span className={styles.importTitle}>{t("addwallet.opt-import-title")}</span>
              <span className={styles.importSub}>{t("addwallet.opt-import-sub")}</span>
            </span>
            <Icon icon={ChevronRightIcon} size="md" className={styles.importChevron} />
          </button>
        )}
      </div>
    </>
  );

  const stepTwo = (
    <>
      <div className={styles.stepHead}>
        <h2 className={styles.stepTitle}>{t(`addwallet.step2-title-${newWalletType}`)}</h2>
        <p className={styles.introSub}>{t(`addwallet.step2-sub-${newWalletType}`)}</p>
      </div>
      <div className={styles.fields}>
        <TextField
          label={t("addwallet.name")}
          labelAside={<span className={styles.optional}>{t("addwallet.optional")}</span>}
          placeholder={newWalletAlias}
          value={alias}
          onChange={(e) => setAlias(e.target.value)}
          help={newWalletType === "new" ? t("addwallet.wallet-seed-help") : undefined}
        />
        {newWalletType === "seed" && (
          <TextArea
            label={t("addwallet.seed")}
            mono
            rows={3}
            placeholder={t("addwallet.seed-placeholder")}
            value={seedPhrase}
            onChange={(e) => {
              setError("");
              setSeedPhrase(e.target.value);
            }}
          />
        )}
        {newWalletType === "ufvk" && (
          <TextArea
            label={t("addwallet.ufvk")}
            mono
            rows={3}
            placeholder={t("addwallet.ufvk-placeholder")}
            value={ufvk}
            onChange={(e) => {
              setError("");
              setUfvk(e.target.value);
            }}
          />
        )}
        {restoring && newWalletType !== "file" && (
          <TextField
            label={t("addwallet.birthday")}
            labelAside={
              <button
                type="button"
                className={styles.useDefault}
                onClick={() => {
                  setError("");
                  setBirthday(String(floor));
                }}
              >
                {t("addwallet.use-default", { floor })}
              </button>
            }
            mono
            inputMode="numeric"
            placeholder={t("addwallet.birthday-placeholder", { floor })}
            value={birthday}
            onChange={updateBirthday}
          />
        )}
        {newWalletType === "file" && (
          <TextField
            label={t("addwallet.file")}
            mono
            placeholder="zingo-wallet.dat"
            value={file}
            onChange={(e) => {
              setError("");
              setFile(e.target.value);
            }}
            help={t("addwallet.file-help")}
          />
        )}
        <div className={styles.advanced}>
          <button
            type="button"
            className={styles.advancedHead}
            aria-expanded={advancedOpen}
            onClick={() => setAdvancedOpen((o) => !o)}
          >
            <span>
              {t("addwallet.advanced")} ·{" "}
              <span className={styles.advancedSummary}>
                {networkName} · {selectionName} · {performanceName}
              </span>
            </span>
            <Icon
              icon={ChevronDownIcon}
              size="md"
              className={`${styles.advancedChevron} ${advancedOpen ? styles.advancedChevronOpen : ""}`}
            />
          </button>
          {advancedOpen && (
            <div className={styles.advancedBody}>
              <div className={styles.pair}>
                <Select
                  label={t("addwallet.network")}
                  value={selectedChain}
                  onChange={(chain) => changeChain(chain as ServerChainNameEnum)}
                  options={[
                    ServerChainNameEnum.mainChainName,
                    ServerChainNameEnum.testChainName,
                    ServerChainNameEnum.regtestChainName,
                  ].map((c) => ({ value: c, label: Utils.chainDisplayName(c) }))}
                />
                <Select
                  label={t("addwallet.sync-speed")}
                  value={performanceLevel}
                  onChange={(level) => setPerformanceLevel(level as PerformanceLevelEnum)}
                  options={PERFORMANCE.map((p) => ({ value: p, label: t(`addwallet.perf-${p.toLowerCase()}`) }))}
                />
              </div>
              {serverChoice(t("addwallet.per-wallet-aside"))}
            </div>
          )}
        </div>
      </div>
      {errorBanner}
      <Button variant="primary" className={styles.wide} busy={busy} disabled={working} onClick={toReview}>
        {t("addwallet.continue")}
      </Button>
    </>
  );

  const stepThree = (
    <>
      <div className={styles.stepHead}>
        <h2 className={styles.stepTitle}>{t("addwallet.review-title")}</h2>
        <p className={styles.introSub}>{t("addwallet.review-sub")}</p>
      </div>
      <DetailList>
        <DetailRow label={t("addwallet.review-method")} value={t(`addwallet.step2-title-${newWalletType}`)} />
        <DetailRow label={t("addwallet.review-name")} value={alias.trim() || newWalletAlias} />
        <DetailRow label={t("addwallet.network")} value={networkName} />
        <DetailRow label={t("addwallet.review-server")} value={selectionName} />
        <DetailRow label={t("addwallet.sync-speed")} value={performanceName} />
      </DetailList>
      {errorBanner}
      <div className={styles.reviewActions}>
        <Button variant="secondary" className={styles.wide} disabled={working} onClick={back}>
          {t("addwallet.back")}
        </Button>
        <Button variant="primary" className={styles.wide} busy={busy} disabled={working} onClick={submitAction}>
          {t(restoring ? "addwallet.submit-seed" : "addwallet.submit-new")}
        </Button>
      </div>
    </>
  );

  const wizard = <div className={styles.wizard}>{step === 1 ? stepOne : step === 2 ? stepTwo : stepThree}</div>;

  if (firstRun) {
    const preferences = [
      {
        kind: "language",
        icon: LanguagesIcon,
        label: t("addwallet.change-language"),
        value: LANGUAGE_NAMES[language].native,
      },
      { kind: "currency", icon: CoinsIcon, label: t("addwallet.change-currency"), value: fiat.currency },
      { kind: "wallpaper", icon: ImageIcon, label: t("addwallet.change-wallpaper"), value: wallpaperLabel },
    ] as const;
    return (
      <FullScreen
        size="wizard"
        corner={
          <>
            {preferences.map(({ kind, icon, label, value }) => (
              <Button
                key={kind}
                variant="secondary"
                icon={icon}
                title={label}
                aria-label={`${label}: ${value}`}
                className={styles.cornerButton}
                onClick={() => setOverlay(kind)}
              >
                {value}
              </Button>
            ))}
          </>
        }
      >
        {stepper}
        {wizard}
        <LanguagePicker isOpen={overlay === "language"} onClose={() => setOverlay(null)} />
        <CurrencyPicker isOpen={overlay === "currency"} onClose={() => setOverlay(null)} />
        <WallpaperPicker isOpen={overlay === "wallpaper"} onClose={() => setOverlay(null)} />
        <Modal isOpen={overlay === "import"} onClose={() => setOverlay(null)} title={t("settings.import-title")}>
          <p className={styles.importIntro}>{t("settings.import-sub")}</p>
          <ImportFlow pickFolder={false} onCancel={() => setOverlay(null)} />
        </Modal>
      </FullScreen>
    );
  }

  return (
    <Modal isOpen onClose={closeModal} dismissible={!busy} label={t("addwallet.title")} headStart={stepper}>
      {wizard}
    </Modal>
  );
};

export default AddNewWallet;
