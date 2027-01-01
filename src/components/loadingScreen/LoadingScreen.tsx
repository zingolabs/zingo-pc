import React, { Component } from "react";
import { useLocation } from "react-router-dom";
import { native, ipcRenderer, isSandboxed } from "../../electronBridge";
import {
  CreationTypeEnum,
  InfoClass,
  PerformanceLevelEnum,
  ServerClass,
  ServerSelectionEnum,
  ServerChainNameEnum,
  WalletType,
} from "../appstate";
import RPC from "../../rpc/rpc";
import { ContextApp } from "../../context/ContextAppState";
import serverUrisList from "../../utils/serverUrisList";
import { isOffline } from "../../utils/isOffline";
import fetchServerList from "../../utils/fetchServerList";
import selectFastestServer from "../../utils/selectFastestServer";
import { compareWalletOrder } from "../../utils/walletOrder";
import { isOnline } from "../../utils/connectivity";
import { defaultServerUri } from "../../utils/recommendedServers";
import { birthdayAdjustedNotice } from "../../utils/birthdayAdjustedNotice";
import { walletNotFoundMessage } from "../../utils/walletNotFoundMessage";
import { userFacingError } from "../../utils/userFacingError";
import StartupView from "./StartupView";

// How long startup may take before the screen says which step is slow. Opening a large
// wallet file is the slowest legitimate step and stays well inside this; the
// point is not to time the happy path but to put a floor under the unhappy one.
const STARTUP_WATCHDOG_MS = 45000;

class LoadingScreenState {
  loadingDone: boolean;

  currentWallet: WalletType | null;

  walletExists: boolean;

  // The step in progress, shown on screen. A launch that never finishes is
  // otherwise a logo and nothing else: the only report we get from a machine we
  // cannot reach is a screen recording, and a recording of a frozen logo says
  // nothing about where it froze. This makes the video the diagnosis.
  step: string;

  /** The step has run past the watchdog: shown, the load keeps going. */
  stalled: boolean;

  /** Startup failed and cannot go on: the step and the wallet's own words. */
  fatal: { step: string; detail: string } | null;

  /** No wallet at all: the screen offers to create or restore one. */
  empty: boolean;

  constructor() {
    this.loadingDone = false;
    this.currentWallet = null;
    this.walletExists = false;
    this.step = "starting";
    this.stalled = false;
    this.fatal = null;
    this.empty = false;
  }
}

type LoadingScreenProps = {
  location: { state: unknown };
  runRPCConfigure: () => void;
  setInfo: (info: InfoClass) => void;
  setReadOnly: (readOnly: boolean) => void;
  navigateToDashboard: () => void;
  setBirthday: (b: number) => void;
  setPools: (o: boolean, s: boolean, t: boolean) => void;
  setWallets: (ws: WalletType[]) => void;
  setCurrentWallet: (w: WalletType | null) => void;
  setCurrentWalletOpenError: (e: string) => void;
  setFetchError: (command: string, error: string) => void;
  /** Resolves once a background "sync all wallets" run holds no claim on the wallet. */
  releaseForScreen: (walletId: number) => Promise<void>;
};

class LoadingScreen extends Component<LoadingScreenProps, LoadingScreenState> {
  static contextType = ContextApp;
  private navigationTimer: ReturnType<typeof setTimeout> | undefined;

  private watchdogTimer: ReturnType<typeof setTimeout> | undefined;

  // The step as set, ahead of the state, which a batched update may not have
  // reached when a failure reads it.
  private currentStep: string = "starting";

  constructor(props: LoadingScreenProps) {
    super(props);
    this.state = new LoadingScreenState();
  }

  // Records the step and puts it on screen. Also logged, so a console capture
  // and a screen recording tell the same story.
  private setStep = (step: string) => {
    console.log(`[startup] ${step}`);
    this.currentStep = step;
    this.setState({ step });
  };

  // Names the step an awaited call belongs to, so the screen does not keep
  // showing the previous one while this runs.
  private stepped = async <T,>(step: string, run: () => Promise<T>): Promise<T> => {
    this.setStep(step);
    return run();
  };

  // loadCurrentWallet runs the settings check twice, and a silent server would
  // cost its timeout both times.
  private listChecked: Map<string, boolean> = new Map();

  /** Whether a `list` server keeps its place: listed by the registry or the static list, and answering, or the machine is offline. */
  private keepListed = async (uri: string, chain: ServerChainNameEnum): Promise<boolean> => {
    if (!isOnline()) return true;
    const checked: boolean | undefined = this.listChecked.get(uri);
    if (checked !== undefined) return checked;
    // The list kept from earlier only: a fetch goes over Nym, and when this
    // runs on a wallet switch the open wallet's client could hold it for 45 s.
    const live: ServerClass[] = await this.stepped("reading server list", () =>
      fetchServerList(chain, { cachedOnly: true }),
    );
    const listed: boolean =
      live.length === 0 ||
      live.some((s: ServerClass) => s.uri === uri) ||
      serverUrisList().some((s: ServerClass) => s.uri === uri && s.chain_name === chain);
    const keep: boolean =
      listed &&
      !!(await this.stepped("checking server", () =>
        selectFastestServer([{ uri, chain_name: chain, latency: null, default: false, obsolete: false }]),
      ));
    this.listChecked.set(uri, keep);
    return keep;
  };

  // A hang is not an error: nothing throws, so the catch below never runs and
  // the app waits forever. This says which step it is waiting on.
  private armWatchdog = () => {
    clearTimeout(this.watchdogTimer);
    this.watchdogTimer = setTimeout(() => {
      if (this.state.loadingDone || this.state.empty || this.state.fatal) return;
      console.log(`[startup] stalled at ${this.currentStep}`);
      this.setState({ stalled: true });
    }, STARTUP_WATCHDOG_MS);
  };

  componentDidMount = async () => {
    const { openErrorModal, closeErrorModal } = this.context as React.ContextType<typeof ContextApp>;

    this.armWatchdog();

    // A throw in here used to end the launch silently: the promise rejected,
    // componentDidMount stopped, and the app sat on this screen for good — no
    // message, and menu clicks doing nothing because the renderer never got as
    // far as registering their listeners. Whatever failed (the native module,
    // the wallet directory, settings) is worth showing: a wrong answer the user
    // can report beats a window that does nothing.
    try {
      await this.doFirstTimeSetup();
    } catch (error) {
      console.error(`Critical Error first time setup ${error}`);
      closeErrorModal();
      // The wallet's own words, not the layers of IPC around them: this is what
      // a user copies into an issue.
      this.setState({ fatal: { step: this.currentStep, detail: userFacingError(error) } });
      return;
    }

    // only if the active wallet exists
    if (this.state.walletExists) {
      // warning with the migration from Z1 to Z2
      const version = await RPC.getWalletVersion();
      if (version && version < 32) {
        closeErrorModal();
        openErrorModal(
          "Wallet migration",
          <div>
            <div>We are migrating your wallet to the new synchronization system.</div>
            <div>Your balance will change as the migration progresses. Don't worry, your funds are safe!</div>
          </div>,
        );
      } else {
        closeErrorModal();
      }
    } else {
      closeErrorModal();
    }
  };

  checkCurrentSettings = async (
    serveruri: string,
    serverchain_name: ServerChainNameEnum,
    serverselection: ServerSelectionEnum,
  ) => {
    let uri: string = "",
      chain_name: ServerChainNameEnum = ServerChainNameEnum.mainChainName,
      selection: ServerSelectionEnum = ServerSelectionEnum.list;
    // Offline is the user's choice of no server: nothing is picked for them.
    if (serverselection === ServerSelectionEnum.offline) {
      return {
        uri: "",
        chain_name: serverchain_name || ServerChainNameEnum.mainChainName,
        selection: ServerSelectionEnum.offline,
      };
    }
    if (!serveruri) {
      // Nothing usable stored, so there is no choice to respect: land on `auto`
      // and let the block below pick. Keep whatever chain the settings do name
      // — losing it would boot a testnet user onto mainnet.
      const d = serverUrisList().filter((s: ServerClass) => !s.obsolete && s.default);
      chain_name = serverchain_name ? serverchain_name : d[0].chain_name;
      const forChain: ServerClass[] = d.filter((s: ServerClass) => s.chain_name === chain_name);
      uri = forChain.length > 0 ? forChain[0].uri : "";
      selection = ServerSelectionEnum.auto;
    } else {
      // the server is in settings, asking for the other fields.
      const serverInList: ServerClass[] = serverUrisList().filter((s: ServerClass) => s.uri === serveruri);
      const listed: boolean = serverInList.length === 1;
      uri = serveruri;
      if (!serverchain_name) {
        chain_name = listed ? serverInList[0].chain_name : ServerChainNameEnum.mainChainName;
      } else {
        chain_name = serverchain_name;
      }
      if (serverchain_name && serverselection) {
        selection = serverselection;
      } else {
        // No stored mode: a server we publish reads as a `list` pick, anything
        // else as one the user typed.
        selection = listed ? ServerSelectionEnum.list : ServerSelectionEnum.custom;
      }
    }

    // A stored server that has since been marked obsolete is an anomaly, and
    // anomalies land on `auto`: it re-picks below, and keeps re-picking on
    // every later launch, where `list` or `custom` would strand the user on a
    // dead URI. `auto` itself never picks an obsolete server, so it skips this.
    const obsoleteNow: ServerClass[] = serverUrisList().filter((s: ServerClass) => s.uri === uri && s.obsolete);
    if (selection !== ServerSelectionEnum.auto && obsoleteNow.length === 1) {
      console.log("server obsolete =>", uri, chain_name);
      selection = ServerSelectionEnum.auto;
    }

    // A `list` server that neither list holds any more, or that does not
    // answer, lands the same way as an obsolete one: on `auto`.
    if (selection === ServerSelectionEnum.list && !(await this.keepListed(uri, chain_name))) {
      console.log("list server gone =>", uri, chain_name);
      selection = ServerSelectionEnum.auto;
    }

    // `auto` takes our server, answering or not, and the user decides when it
    // fails. A rotation in this session keeps the server it moved to, which
    // reopening the wallet brings back here. A chain without a default
    // (regtest) keeps the URI it came with.
    if (selection === ServerSelectionEnum.auto) {
      const { avoidedServers } = this.context as React.ContextType<typeof ContextApp>;
      const ours: string | undefined = defaultServerUri(chain_name);
      if (ours && !avoidedServers.includes(ours)) {
        uri = ours;
      }
    }
    // server settings checked
    return { uri, chain_name, selection };
  };

  loadCurrentWallet = async () => {
    // try to read wallets
    let wallets: WalletType[] = await ipcRenderer.invoke("wallets:all");
    // Try to read the default server
    const settings = await ipcRenderer.invoke("loadSettings");
    let currentWalletId: number | null = null;
    let currentWallet: WalletType | null = null;
    let { uri, chain_name, selection } = await this.checkCurrentSettings(
      settings && settings.serveruri ? settings.serveruri : "",
      settings && settings.serverchain_name ? settings.serverchain_name : "",
      settings && settings.serverselection ? settings.serverselection : "",
    );

    // block explorer configuration is now loaded at app boot in Routes.tsx
    // (same useEffect that calls loadSettings for auth) and exposed via
    // context — no per-screen wiring needed here.

    // to know the App is magrating to multi-wallet the settings field
    // `currentwalletid` must have not exists.
    // if it is `null` means the user just did:
    // - or changed the server
    // - or deleted the actual wallet
    if (
      (!wallets || wallets.length === 0) &&
      (!settings || (!!settings && !settings.hasOwnProperty("currentwalletid")))
    ) {
      // The App have to migrate from settings.json to wallets.json
      // store the info about the current wallet in wallets.json
      let mainnetWallet_1: WalletType | null = null,
        testnetWallet_2: WalletType | null = null,
        regtestWallet_3: WalletType | null = null;
      // MAINNET
      const mainnetWalletExistsResult: boolean = await native.wallet_exists(
        "",
        ServerChainNameEnum.mainChainName,
        PerformanceLevelEnum.High,
        3,
        "",
      );
      if (!mainnetWalletExistsResult) {
        console.log("MIGRATION. Mainnet wallet not found.");
      } else {
        if (chain_name === ServerChainNameEnum.mainChainName) {
          currentWalletId = 1;
          mainnetWallet_1 = {
            id: 1, // by default: 1 (mainnet)
            fileName: "", // by default: zingo-wallet.dat
            alias: "Main Wallet",
            creationType: CreationTypeEnum.Main,
            uri: uri,
            chain_name: chain_name,
            selection: selection,
            performanceLevel: PerformanceLevelEnum.High,
          };
          currentWallet = mainnetWallet_1;
          this.setState({
            currentWallet: mainnetWallet_1,
          });
        } else {
          let d = serverUrisList().filter(
            (s: ServerClass) => s.chain_name === ServerChainNameEnum.mainChainName && !s.obsolete && s.default,
          );
          mainnetWallet_1 = {
            id: 1, // by default: 1 (mainnet)
            fileName: "", // by default: zingo-wallet.dat
            alias: "Main Wallet",
            creationType: CreationTypeEnum.Main,
            uri: !d || d.length === 0 ? "" : d[0].uri,
            chain_name: ServerChainNameEnum.mainChainName,
            selection: !d || d.length === 0 ? ServerSelectionEnum.custom : ServerSelectionEnum.list,
            performanceLevel: PerformanceLevelEnum.High,
          };
        }
      }
      // TESTNET
      const testnetWalletExistsResult: boolean = await native.wallet_exists(
        "",
        ServerChainNameEnum.testChainName,
        PerformanceLevelEnum.High,
        3,
        "",
      );
      if (!testnetWalletExistsResult) {
        console.log("MIGRATION. Testnet wallet not found.");
      } else {
        if (chain_name === ServerChainNameEnum.testChainName) {
          currentWalletId = 2;
          testnetWallet_2 = {
            id: 2, // by default: 1 (testnet)
            fileName: "", // by default: zingo-wallet.dat
            alias: "Main Wallet",
            creationType: CreationTypeEnum.Main,
            uri: uri,
            chain_name: chain_name,
            selection: selection,
            performanceLevel: PerformanceLevelEnum.High,
          };
          currentWallet = testnetWallet_2;
          this.setState({
            currentWallet: testnetWallet_2,
          });
        } else {
          let d = serverUrisList().filter(
            (s: ServerClass) => s.chain_name === ServerChainNameEnum.testChainName && !s.obsolete && s.default,
          );
          testnetWallet_2 = {
            id: 2, // by default: 1 (testnet)
            fileName: "", // by default: zingo-wallet.dat
            alias: "Main Wallet",
            creationType: CreationTypeEnum.Main,
            uri: !d || d.length === 0 ? "" : d[0].uri,
            chain_name: ServerChainNameEnum.testChainName,
            selection: !d || d.length === 0 ? ServerSelectionEnum.custom : ServerSelectionEnum.list,
            performanceLevel: PerformanceLevelEnum.High,
          };
        }
      }
      // REGTEST
      const regnetWalletExistsResult: boolean = await native.wallet_exists(
        "",
        ServerChainNameEnum.regtestChainName,
        PerformanceLevelEnum.High,
        3,
        "",
      );
      if (!regnetWalletExistsResult) {
        console.log("MIGRATION. Regtest wallet not found.");
      } else {
        if (chain_name === ServerChainNameEnum.regtestChainName) {
          currentWalletId = 3;
          regtestWallet_3 = {
            id: 3, // by default: 1 (testnet)
            fileName: "", // by default: zingo-wallet.dat
            alias: "Main Wallet",
            creationType: CreationTypeEnum.Main,
            uri: uri,
            chain_name: chain_name,
            selection: selection,
            performanceLevel: PerformanceLevelEnum.High,
          };
          currentWallet = regtestWallet_3;
          this.setState({
            currentWallet: regtestWallet_3,
          });
        } else {
          let d = serverUrisList().filter(
            (s: ServerClass) => s.chain_name === ServerChainNameEnum.regtestChainName && !s.obsolete && s.default,
          );
          regtestWallet_3 = {
            id: 3, // by default: 1 (testnet)
            fileName: "", // by default: zingo-wallet.dat
            alias: "Main Wallet",
            creationType: CreationTypeEnum.Main,
            uri: !d || d.length === 0 ? "" : d[0].uri,
            chain_name: ServerChainNameEnum.regtestChainName,
            selection: !d || d.length === 0 ? ServerSelectionEnum.custom : ServerSelectionEnum.list,
            performanceLevel: PerformanceLevelEnum.High,
          };
        }
      }
      if (mainnetWallet_1 !== null) {
        await ipcRenderer.invoke("wallets:add", mainnetWallet_1);
      }
      if (testnetWallet_2 !== null) {
        await ipcRenderer.invoke("wallets:add", testnetWallet_2);
      }
      if (regtestWallet_3 !== null) {
        await ipcRenderer.invoke("wallets:add", regtestWallet_3);
      }
      // re-fetching wallets
      wallets = await ipcRenderer.invoke("wallets:all");
    } else {
      // the normal situation with multi-wallet.
      currentWalletId = settings.currentwalletid;
      const cw: WalletType[] = wallets.filter((w: WalletType) => w.id === currentWalletId);
      if (!cw || cw.length === 0) {
        // if the id is wrong, selecting the first wallet by default.
        const walletsSorted = wallets.sort((a, b) => {
          const chainCmp = a.chain_name.localeCompare(b.chain_name);
          return chainCmp !== 0 ? chainCmp : compareWalletOrder(a, b);
        });
        let firstWallet: WalletType = !!walletsSorted && walletsSorted[0];
        if (firstWallet) {
          currentWalletId = firstWallet.id;
          currentWallet = firstWallet;
          this.setState({
            currentWallet: firstWallet,
          });
        } else {
          // no wallets remaining...
          currentWalletId = null;
          currentWallet = null;
        }
      } else {
        currentWallet = cw[0];
        this.setState({
          currentWallet: cw[0],
        });
      }
      // check if have the new fields: selection / uri
      const {
        uri: currentWalleUri,
        chain_name: currentWalletChain_name,
        selection: currentWalletSelection,
      } = await this.checkCurrentSettings(
        currentWallet && currentWallet.uri
          ? currentWallet.uri
          : currentWallet && currentWallet.chain_name === chain_name
            ? uri
            : "",
        currentWallet && currentWallet.chain_name ? currentWallet.chain_name : chain_name,
        currentWallet && currentWallet.selection
          ? currentWallet.selection
          : currentWallet && currentWallet.chain_name === chain_name
            ? selection
            : ServerSelectionEnum.custom,
      );
      uri = currentWalleUri;
      chain_name = currentWalletChain_name;
      selection = currentWalletSelection;
      // if currentwallet then store it.
      if (currentWallet !== null) {
        currentWallet.uri = currentWalleUri;
        currentWallet.chain_name = currentWalletChain_name;
        currentWallet.selection = currentWalletSelection;
        if (!currentWallet.hasOwnProperty("performanceLevel")) {
          currentWallet.performanceLevel = PerformanceLevelEnum.High;
        }
        await ipcRenderer.invoke("wallets:update", currentWallet);
        this.setState({
          currentWallet: currentWallet,
        });
      }
      // re-fetching wallets again...
      wallets = await ipcRenderer.invoke("wallets:all");
      // not exists default mainnet wallet
      // trying to recover it
      const mainnetWalletExistsResult: boolean = await native.wallet_exists(
        "",
        ServerChainNameEnum.mainChainName,
        PerformanceLevelEnum.High,
        3,
        "",
      );
      // A default wallet whose file is missing stays in the list, here and for
      // testnet and regtest below: the file may have moved, as wallets did when
      // zingolib changed its Linux folder (#430), and opening it says where it
      // was last seen. Only a file found with no entry is acted on.
      if (mainnetWalletExistsResult) {
        if (wallets.filter((w) => w.id === 1).length === 0) {
          let mainnetWallet_1: WalletType | null = null;
          if (chain_name === ServerChainNameEnum.mainChainName) {
            mainnetWallet_1 = {
              id: 1, // by default: 1 (mainnet)
              fileName: "", // by default: zingo-wallet.dat
              alias: "Main Wallet",
              creationType: CreationTypeEnum.Main,
              uri: uri,
              chain_name: chain_name,
              selection: selection,
              performanceLevel: PerformanceLevelEnum.High,
            };
          } else {
            let d = serverUrisList().filter(
              (s: ServerClass) => s.chain_name === ServerChainNameEnum.mainChainName && !s.obsolete && s.default,
            );
            mainnetWallet_1 = {
              id: 1, // by default: 1 (mainnet)
              fileName: "", // by default: zingo-wallet.dat
              alias: "Main Wallet",
              creationType: CreationTypeEnum.Main,
              uri: !d || d.length === 0 ? "" : d[0].uri,
              chain_name: ServerChainNameEnum.mainChainName,
              selection: !d || d.length === 0 ? ServerSelectionEnum.custom : ServerSelectionEnum.list,
              performanceLevel: PerformanceLevelEnum.High,
            };
          }
          if (mainnetWallet_1 !== null) {
            await ipcRenderer.invoke("wallets:add", mainnetWallet_1);
          }
        }
      }
      // not exists default testnet wallet
      // trying to recover it
      const testnetWalletExistsResult: boolean = await native.wallet_exists(
        "",
        ServerChainNameEnum.testChainName,
        PerformanceLevelEnum.High,
        3,
        "",
      );
      if (testnetWalletExistsResult) {
        if (wallets.filter((w) => w.id === 2).length === 0) {
          let testnetWallet_2: WalletType | null = null;
          if (chain_name === ServerChainNameEnum.testChainName) {
            testnetWallet_2 = {
              id: 2, // by default: 1 (testnet)
              fileName: "", // by default: zingo-wallet.dat
              alias: "Main Wallet",
              creationType: CreationTypeEnum.Main,
              uri: uri,
              chain_name: chain_name,
              selection: selection,
              performanceLevel: PerformanceLevelEnum.High,
            };
          } else {
            let d = serverUrisList().filter(
              (s: ServerClass) => s.chain_name === ServerChainNameEnum.testChainName && !s.obsolete && s.default,
            );
            testnetWallet_2 = {
              id: 2, // by default: 1 (testnet)
              fileName: "", // by default: zingo-wallet.dat
              alias: "Main Wallet",
              creationType: CreationTypeEnum.Main,
              uri: !d || d.length === 0 ? "" : d[0].uri,
              chain_name: ServerChainNameEnum.testChainName,
              selection: !d || d.length === 0 ? ServerSelectionEnum.custom : ServerSelectionEnum.list,
              performanceLevel: PerformanceLevelEnum.High,
            };
          }
          if (testnetWallet_2 !== null) {
            await ipcRenderer.invoke("wallets:add", testnetWallet_2);
          }
        }
      }
      // not exists default regtest wallet
      // trying to recover it
      const regnetWalletExistsResult: boolean = await native.wallet_exists(
        "",
        ServerChainNameEnum.regtestChainName,
        PerformanceLevelEnum.High,
        3,
        "",
      );
      if (regnetWalletExistsResult) {
        if (wallets.filter((w) => w.id === 3).length === 0) {
          let regtestWallet_3: WalletType | null = null;
          if (chain_name === ServerChainNameEnum.regtestChainName) {
            regtestWallet_3 = {
              id: 3, // by default: 1 (testnet)
              fileName: "", // by default: zingo-wallet.dat
              alias: "Main Wallet",
              creationType: CreationTypeEnum.Main,
              uri: uri,
              chain_name: chain_name,
              selection: selection,
              performanceLevel: PerformanceLevelEnum.High,
            };
          } else {
            let d = serverUrisList().filter(
              (s: ServerClass) => s.chain_name === ServerChainNameEnum.regtestChainName && !s.obsolete && s.default,
            );
            regtestWallet_3 = {
              id: 3, // by default: 1 (testnet)
              fileName: "", // by default: zingo-wallet.dat
              alias: "Main Wallet",
              creationType: CreationTypeEnum.Main,
              uri: !d || d.length === 0 ? "" : d[0].uri,
              chain_name: ServerChainNameEnum.regtestChainName,
              selection: !d || d.length === 0 ? ServerSelectionEnum.custom : ServerSelectionEnum.list,
              performanceLevel: PerformanceLevelEnum.High,
            };
          }
          if (regtestWallet_3 !== null) {
            await ipcRenderer.invoke("wallets:add", regtestWallet_3);
          }
        }
      }
      // re-fetching wallets again...
      wallets = await ipcRenderer.invoke("wallets:all");
    }

    await ipcRenderer.invoke("saveSettings", { key: "serveruri", value: uri });
    await ipcRenderer.invoke("saveSettings", { key: "serverchain_name", value: chain_name });
    await ipcRenderer.invoke("saveSettings", { key: "serverselection", value: selection });
    await ipcRenderer.invoke("saveSettings", { key: "currentwalletid", value: currentWalletId });

    return {
      currentWallet,
      wallets,
    };
  };

  doFirstTimeSetup = async () => {
    // On macOS MAS builds, request security-scoped access to the wallet directory
    // before any native wallet calls. On other platforms this returns null (no-op).
    try {
      // The handler activates the security-scoped bookmark and calls
      // set_wallet_base_dir on the Rust side directly. The renderer no longer
      // touches either — see electron.js wallet-dir:request.
      this.setStep("checking wallet folder");
      const walletDirResult: { path: string } | null = await ipcRenderer.invoke("wallet-dir:request");
      console.log(
        `[wallet-dir] result=${walletDirResult !== null ? "ok path=" + walletDirResult.path : "null"} isSandboxed=${isSandboxed}`,
      );
      if (walletDirResult === null && isSandboxed) {
        // On MAS sandbox the handler only returns null if the user quit the app via the
        // dialog, which calls app.quit() before reaching here. If we somehow land here
        // it means an unexpected failure — don't silently proceed with the empty container dir.
        this.props.setCurrentWalletOpenError("Could not access the wallet folder. Please restart the application.");
        this.setState({ loadingDone: true });
        return;
      }
    } catch (e) {
      console.error("wallet-dir:request failed:", e);
      if (isSandboxed) {
        this.props.setCurrentWalletOpenError(`Could not access the wallet folder: ${e}`);
        this.setState({ loadingDone: true });
        return;
      }
    }

    this.setStep("loading wallets");
    let { currentWallet, wallets } = await this.loadCurrentWallet();

    // if no current wallet but there are wallets,
    // select the first one.
    if (currentWallet === null && wallets.length > 0) {
      currentWallet = wallets[0];
      await ipcRenderer.invoke("saveSettings", { key: "serveruri", value: currentWallet.uri });
      await ipcRenderer.invoke("saveSettings", { key: "serverchain_name", value: currentWallet.chain_name });
      await ipcRenderer.invoke("saveSettings", { key: "serverselection", value: currentWallet.selection });
      await ipcRenderer.invoke("saveSettings", { key: "currentwalletid", value: currentWallet.id });
    }
    this.props.setCurrentWallet(currentWallet);
    this.props.setWallets(wallets);
    this.setState({ currentWallet });

    // if no current wallet here means no wallets at all,
    if (currentWallet === null) {
      this.setState({ empty: true });
      return;
    }

    try {
      this.setStep("checking wallet file");
      const walletExistsResult: boolean = await native.wallet_exists(
        currentWallet.uri,
        currentWallet.chain_name,
        currentWallet.performanceLevel,
        3,
        currentWallet.fileName,
      );
      if (!walletExistsResult) {
        // A missing file is not a wallet the user deleted: it may have moved,
        // or the folder zingolib looks in may have changed (#430). The wallet
        // used to be dropped from the list here, which lost it for good; it
        // stays, and the open error says where the file was last seen.
        let located: { path?: string; last_known_exists?: boolean } = {};
        try {
          located = JSON.parse(
            await native.locate_wallet(
              currentWallet.uri,
              currentWallet.chain_name,
              currentWallet.performanceLevel,
              3,
              currentWallet.fileName,
              currentWallet.lastKnownPath ?? "",
            ),
          );
        } catch (e) {
          console.error(`could not locate the wallet file: ${e}`);
        }
        this.props.setCurrentWalletOpenError(
          walletNotFoundMessage({
            fileName: currentWallet.fileName,
            path: located.path,
            lastKnownPath: currentWallet.lastKnownPath,
            lastKnownExists: located.last_known_exists,
          }),
        );
        this.setState({ loadingDone: true });
      } else {
        this.setState({ walletExists: true });
        // the wallet file YES exists
        // A failed init rejects (typed error on the throw channel); the catch
        // below surfaces it via setCurrentWalletOpenError. Success is JSON.
        // A wallet being synced in the background is let go of first: a
        // wallet file is never held by two clients at once.
        this.setStep("opening wallet");
        await this.props.releaseForScreen(currentWallet.id);
        const result: string = await native.init_from_b64(
          currentWallet.uri,
          currentWallet.chain_name,
          currentWallet.performanceLevel,
          3,
          currentWallet.fileName,
        );

        const resultJSON = JSON.parse(result);
        await this.rememberWalletPath(currentWallet);
        // A saved wallet whose birthday was below Sapling activation, raised
        // as it was read.
        const adjusted: string | null = birthdayAdjustedNotice(resultJSON);
        if (adjusted) {
          const { openErrorModal } = this.context as React.ContextType<typeof ContextApp>;
          openErrorModal("Wallet birthday adjusted", adjusted);
        }

        // seed phrase or ufvk
        this.setStep("reading wallet keys");
        const walletKindStr: string = await native.wallet_kind();
        const walletKindJSON = JSON.parse(walletKindStr);

        const readOnly: boolean =
          walletKindJSON.kind === "Loaded from unified full viewing key" || walletKindJSON.kind === "No keys found";

        this.props.setBirthday(resultJSON.birthday);
        this.props.setPools(walletKindJSON.orchard, walletKindJSON.sapling, walletKindJSON.transparent);
        this.props.setReadOnly(readOnly);

        // Passed rather than read back from context: `setReadOnly` has only
        // just been called, so the context still holds the previous wallet's
        // value on this tick.
        this.getInfo(!readOnly, currentWallet.chain_name, isOffline(currentWallet));
      }
    } catch (error) {
      console.error("Error initializing", error);
      this.props.setCurrentWalletOpenError(`${error}`);
      this.setState({
        loadingDone: true,
      });
    }
  };

  // Keeps the file the wallet was just opened from, so a wallet that later
  // goes missing can say where it was. Never used to open it.
  rememberWalletPath = async (wallet: WalletType) => {
    try {
      const path: string = await native.wallet_path();
      if (path && path !== wallet.lastKnownPath) {
        await ipcRenderer.invoke("wallets:update", { ...wallet, lastKnownPath: path });
      }
    } catch (e) {
      console.error(`could not record the wallet path: ${e}`);
    }
  };

  getInfo = async (canSpend: boolean, walletChain: ServerChainNameEnum, offline: boolean) => {
    // Try getting the info.
    try {
      const { runRPCConfigure, setInfo } = this.props;

      if (!offline) this.setStep("connecting to server");
      const info: InfoClass = await RPC.getInfoObject(canSpend, walletChain, offline);

      if (info.error) {
        this.props.setFetchError("info", `${info.error}`);
      }

      setInfo(info);

      if (!offline) this.setStep("starting sync");
      runRPCConfigure();

      // This will cause a redirect to the dashboard screen
      this.setState({ loadingDone: true });
    } catch (error) {
      console.error("Error initializing", error);
      this.props.setFetchError("info", `${error}`);
    }
  };

  componentDidUpdate(_prevProps: LoadingScreenProps, prevState: LoadingScreenState) {
    if (!prevState.loadingDone && this.state.loadingDone) {
      this.navigationTimer = setTimeout(() => this.props.navigateToDashboard(), 10);
    }
  }

  componentWillUnmount() {
    clearTimeout(this.navigationTimer);
    clearTimeout(this.watchdogTimer);
  }

  render() {
    const { currentWallet, step, stalled, fatal, empty } = this.state;
    if (fatal) return <StartupView kind="fatal" step={fatal.step} detail={fatal.detail} />;
    if (empty) return <StartupView kind="empty" />;
    return <StartupView kind="loading" wallet={currentWallet} step={step} stalled={stalled} />;
  }
}

type LoadingScreenPublicProps = Omit<LoadingScreenProps, "location">;

const LoadingScreenWithLocation: React.FC<LoadingScreenPublicProps> = (props) => {
  const location = useLocation();
  return <LoadingScreen {...props} location={location} />;
};

export { LoadingScreenWithLocation as LoadingScreen };
export default LoadingScreenWithLocation;
