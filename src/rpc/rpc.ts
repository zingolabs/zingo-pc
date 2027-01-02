import {
  TotalBalanceClass,
  ValueTransferClass,
  InfoClass,
  UnifiedAddressClass,
  TransparentAddressClass,
  SyncStatusType,
  SendJsonToTypeType,
  SendType,
  ValueTransferStatusEnum,
  ValueTransferKindEnum,
  ValueTransferPoolEnum,
  WalletType,
  ServerChainNameEnum,
  ServerSelectionEnum,
} from "../components/appstate";

import { native, ipcRenderer } from "../electronBridge";
import { FfiFailure, ffiCodeOf } from "./ffi";
import { RPCInfoType } from "./components/RPCInfoType";
import { RPCValueTransferType } from "./components/RPCValueTransferType";
import { RPCIronwoodDrainType } from "./components/RPCIronwoodDrainType";
import { RPCMixnetStatusType } from "./components/RPCMixnetStatusType";
import { deriveMixnetView, MixnetView, UNKNOWN_MIXNET_VIEW } from "./components/mixnetPresenter";
import { DoctorState } from "./components/mixnetDoctor";
import { userFacingError } from "../utils/userFacingError";
import { SyncRecovery } from "./syncFailureMessage";
import { depositSpendsSourceAddress } from "../swap/depositRouting";
import { depositTxIds } from "../swap/depositAfterDeshield";
import { DEFAULT_FIAT, FiatCode } from "../price/fiatCurrencies";
import { fetchFiatPrice } from "../price/fiatPrice";
import { scanPending } from "../utils/scanPending";
import {
  INITIAL_SERVER_HEALTH,
  MAX_BEHIND_BLOCKS,
  RETURN_RUN,
  ServerHealthState,
  recordCannotServe,
  recordProbe,
} from "./components/serverHealth";
import { defaultServerUri } from "../utils/recommendedServers";
import { isOnline } from "../utils/connectivity";
import { isOffline } from "../utils/isOffline";
import {
  INITIAL_SYNC_FAILURES,
  SyncFailureState,
  deriveCannotServe,
  deriveSyncBanner,
  isSyncHalted,
  recordScanned,
  recordSessionCompleted,
  recordSyncFailure,
  resetSyncFailures,
} from "./components/syncFailures";
import {
  FfiBatchReport,
  FfiMigrationSummary,
  FfiPlan,
  FfiSplitStep,
  FfiStatus,
} from "../components/orchardMigration/privateMigrationTypes";

// zingolib emits pool names capitalized ("Orchard", "Ironwood", …); normalize them
// to the lowercase ValueTransferPoolEnum and drop anything unrecognized. Returns
// undefined for empty/absent lists so the UI can skip the "Pools" line entirely.
const VALID_POOLS: string[] = Object.values(ValueTransferPoolEnum);
const parseValueTransferPools = (raw?: string[]): ValueTransferPoolEnum[] | undefined => {
  if (!raw || raw.length === 0) return undefined;
  const pools = raw.map((p) => p.toLowerCase()).filter((p) => VALID_POOLS.includes(p)) as ValueTransferPoolEnum[];
  return pools.length > 0 ? pools : undefined;
};

// The health probe rides the 5s task loop but answers on its own clock. 15s is
// slow enough that the probe is not a beacon and fast enough to notice a server
// going away within a minute or so.
//
// It carries no timeout of its own: the native call brings zingolib's own, and
// the in-flight guard below is what keeps "consecutive" meaning sequential. A
// dead server therefore paces itself down to one probe per native timeout,
// which is the right way round — the less it answers, the less we ask.
const HEALTH_PROBE_INTERVAL_MS = 15 * 1000;
// How often our server is checked while the wallet is elsewhere in Auto, as in zingo-mobile.
const RETURN_PROBE_MS = 10 * 60 * 1000;
// How long the return check waits after the connection comes back, as in zingo-mobile.
const RECONNECT_GRACE_MS = 10 * 1000;
/** How often the price in a currency other than USD is asked for. */
const FIAT_PRICE_MS = 60 * 1000;
/** Shown while a wallet that opened without its server waits for it. */
const SERVER_NOT_ANSWERING = "The server is not answering. The wallet is open and will sync once it does.";

export default class RPC {
  fnSetTotalBalance: (tb: TotalBalanceClass) => void;
  fnSetAddressesUnified: (abs: UnifiedAddressClass[]) => void;
  fnSetAddressesTransparent: (abs: TransparentAddressClass[]) => void;
  fnSetValueTransfersList: (t: ValueTransferClass[]) => void;
  fnSetMessagesList: (t: ValueTransferClass[]) => void;
  fnSetInfo: (info: InfoClass) => void;
  fnSetZecPrice: (p?: number) => void;
  fnSetFiatPrice: (currency: FiatCode, price: number) => void;
  fnSetSyncStatus: (ss: SyncStatusType) => void;
  fnSetVerificationProgress: (verificationProgress: number | null) => void;
  fnSetFetchError: (command: string, error: string) => void;
  fnSetMixnetView: (view: MixnetView) => void;
  /** Last price-fetch failure, so the same one is logged once and not every cycle. */
  private lastPriceFailure: string = "";
  fnSetServerHealth: (health: ServerHealthState) => void;

  currentWallet: WalletType | null;

  // Pushed from the app the way `currentWallet` is, because the info path is
  // static and reads no React context. Starts false so a wallet whose kind has
  // not been read yet is treated as able to spend: the cost of being wrong that
  // way is a migration plan nobody uses, and the other way is hiding the
  // migration prompt from a wallet that has funds to move.
  readOnly: boolean;

  updateTimerID?: NodeJS.Timeout;
  priceTimerID?: NodeJS.Timeout;
  fiatTimerID?: NodeJS.Timeout;
  timers: NodeJS.Timeout[];

  /** The currency the fiat price is fetched in. */
  fiatCurrency: FiatCode;
  /** True until the chosen currency has a price, while it is asked on the USD price's clock. */
  fiatMissing: boolean;

  lastBlockHeight: number;
  /** The last spendable balance zingolib gave above 0, or with nothing left to scan. */
  spendableAtTip: { kind: "none" } | { kind: "read"; zats: number };
  lastTxId?: string;

  // The run of failed sync sessions, and whether it has stopped the cycle.
  // Changed only through `applySyncFailures`.
  syncFailures: SyncFailureState;
  // The server the health record on screen is about. A record belongs to the
  // server it was earned against, and says nothing about the next one.
  healthUri: string;

  serverHealth: ServerHealthState;
  // The periodic work currently out, by name. A second ask for something
  // already asked is dropped, not queued.
  private readonly inFlight: Set<string> = new Set();
  healthProbeAt: number;
  // The return checks: when the last one ran, the run of up-to-date answers,
  // and whether the user chose to stay, which holds for the session.
  returnProbeAt: number;
  returnRun: number;
  returnDeclined: boolean;
  // When the connection last came back.
  onlineAt: number;

  constructor(
    fnSetTotalBalance: (tb: TotalBalanceClass) => void,
    fnSetAddressesUnified: (abs: UnifiedAddressClass[]) => void,
    fnSetAddressesTransparent: (abs: TransparentAddressClass[]) => void,
    fnSetValueTransfersList: (t: ValueTransferClass[]) => void,
    fnSetMessagesList: (t: ValueTransferClass[]) => void,
    fnSetInfo: (info: InfoClass) => void,
    fnSetZecPrice: (p?: number) => void,
    fnSetFiatPrice: (currency: FiatCode, price: number) => void,
    fnSetSyncStatus: (ss: SyncStatusType) => void,
    fnSetVerificationProgress: (verificationProgress: number | null) => void,
    fnSetFetchError: (command: string, error: string) => void,
    fnSetMixnetView: (view: MixnetView) => void,
    fnSetServerHealth: (health: ServerHealthState) => void,
    currentWallet: WalletType | null,
  ) {
    this.fnSetTotalBalance = fnSetTotalBalance;
    this.fnSetAddressesUnified = fnSetAddressesUnified;
    this.fnSetAddressesTransparent = fnSetAddressesTransparent;
    this.fnSetValueTransfersList = fnSetValueTransfersList;
    this.fnSetMessagesList = fnSetMessagesList;
    this.fnSetInfo = fnSetInfo;
    this.fnSetZecPrice = fnSetZecPrice;
    this.fnSetFiatPrice = fnSetFiatPrice;
    this.fnSetSyncStatus = fnSetSyncStatus;
    this.fnSetVerificationProgress = fnSetVerificationProgress;
    this.fnSetFetchError = fnSetFetchError;
    this.fnSetMixnetView = fnSetMixnetView;
    this.fnSetServerHealth = fnSetServerHealth;

    this.currentWallet = currentWallet;
    this.readOnly = false;

    this.lastBlockHeight = 0;
    this.spendableAtTip = { kind: "none" };

    this.updateTimerID = undefined;
    this.priceTimerID = undefined;
    this.fiatTimerID = undefined;
    this.timers = [];
    this.fiatCurrency = DEFAULT_FIAT;
    this.fiatMissing = true;

    this.syncFailures = INITIAL_SYNC_FAILURES;
    this.healthUri = currentWallet?.uri ?? "";

    this.serverHealth = INITIAL_SERVER_HEALTH;

    this.healthProbeAt = 0;
    this.returnProbeAt = Date.now();
    this.returnRun = 0;
    this.returnDeclined = false;
    this.onlineAt = 0;
    window.addEventListener("online", () => {
      this.onlineAt = Date.now();
    });
  }

  /**
   * One latest-block call against the active server's URI, folded into the
   * session health.
   *
   * Its own interval is what it still keeps: the cycle offers it every five
   * seconds and it answers less often than that. Not stacking behind itself is
   * no longer its business — the cycle drops a repeat ask for anything already
   * out, which is the rule that keeps "three failures in a row" meaning three
   * in a row.
   */
  async probeServerHealth(): Promise<void> {
    const uri: string = this.currentWallet?.uri ?? "";
    if (!uri || Date.now() - this.healthProbeAt < HEALTH_PROBE_INTERVAL_MS) {
      return;
    }

    const start: number = Date.now();
    let answered = false;
    let height = 0;
    try {
      const reply: string = await native.get_latest_block_server(uri);
      answered = !!reply;
      height = Number(reply) || 0;
    } catch (error) {
      console.log(`server health: ${uri} did not answer`, error);
    } finally {
      const durationMs: number = Date.now() - start;
      // Logged on both outcomes and with the duration, so the probe timeout can
      // later be argued from what servers actually do.
      console.log(`server health: ${uri} ${answered ? "answered" : "failed"} in ${durationMs}ms`);
      this.serverHealth = recordProbe(this.serverHealth, answered, durationMs, height);
      this.fnSetServerHealth(this.serverHealth);
      this.healthProbeAt = Date.now();
    }
  }

  /** Our server, while the wallet is elsewhere in Auto and the user has not chosen to stay. */
  returnTarget(): string | undefined {
    const wallet: WalletType | null = this.currentWallet;
    if (!wallet || wallet.selection !== ServerSelectionEnum.auto || this.returnDeclined) {
      return undefined;
    }
    const ours: string | undefined = defaultServerUri(wallet.chain_name);
    return ours && ours !== wallet.uri ? ours : undefined;
  }

  /** Whether the return check holds off: offline, just reconnected, or with a spend on its way. */
  returnPaused(): boolean {
    return !isOnline() || Date.now() - this.onlineAt < RECONNECT_GRACE_MS || RPC.spendsInFlight > 0;
  }

  /** Checks our server every ten minutes, and offers the way back after two up-to-date answers in a row. */
  async probeReturn(): Promise<void> {
    const target: string | undefined = this.returnTarget();
    if (
      !target ||
      this.serverHealth.defaultBack ||
      Date.now() - this.returnProbeAt < RETURN_PROBE_MS ||
      this.returnPaused()
    ) {
      return;
    }
    this.returnProbeAt = Date.now();
    const uri: string = this.healthUri;
    const reply: string = await native.get_latest_block_server(target).catch(() => "");
    if (uri !== this.healthUri || this.returnTarget() !== target || this.returnPaused()) {
      return;
    }
    const height: number = Number(reply) || 0;
    const back: boolean = height > 0 && height >= this.serverHealth.height - MAX_BEHIND_BLOCKS;
    this.returnRun = back ? this.returnRun + 1 : 0;
    if (this.returnRun >= RETURN_RUN) {
      this.serverHealth = { ...this.serverHealth, defaultBack: true };
      this.fnSetServerHealth(this.serverHealth);
    }
  }

  /** The user stays where they are: our server is not offered again this session. */
  declineReturn(): void {
    this.returnDeclined = true;
    this.serverHealth = { ...this.serverHealth, defaultBack: false };
    this.fnSetServerHealth(this.serverHealth);
  }

  /** A different server has nothing to do with the last one's record. */
  resetServerHealth(): void {
    this.healthUri = this.currentWallet?.uri ?? "";
    this.serverHealth = INITIAL_SERVER_HEALTH;
    this.healthProbeAt = 0;
    this.returnProbeAt = Date.now();
    this.returnRun = 0;
    this.fnSetServerHealth(this.serverHealth);
    this.applySyncFailures(resetSyncFailures());
  }

  /**
   * Run `work` unless the same work is already out, in which case do nothing.
   *
   * The cycle below is a five-second timer whose slowest member can take sixty:
   * `poll_sync` waits out a full timeout when a server misbehaves, and holds a
   * thread from the pool the whole time. Nothing waited for the previous cycle,
   * so twelve of them could be alive at once — and the pool saturated in about
   * sixteen seconds, after which everything queued behind work that was already
   * being done. Health probes came back in 47s, then 68s, then 136s, then 160s
   * against a server answering the same call in 110ms. The times grew because
   * the queue grew.
   *
   * Dropped rather than queued, because a second identical ask answers the same
   * question as the first. It cannot arrive sooner, and it costs the thread the
   * next different question needs.
   *
   * Per request, not per cycle: a stuck `poll_sync` must not stop the balance
   * refreshing. That is the whole reason this is keyed.
   */
  private async once(key: string, work: () => Promise<unknown>): Promise<void> {
    if (this.inFlight.has(key)) {
      return;
    }
    this.inFlight.add(key);
    try {
      await work();
    } finally {
      this.inFlight.delete(key);
    }
  }

  /** The user chose no server: nothing that needs one is asked. */
  private offline(): boolean {
    return isOffline(this.currentWallet);
  }

  async runTaskPromises(): Promise<void> {
    await Promise.allSettled([
      this.once("syncPoll", () => this.fetchSyncPoll()),
      this.once("info", () => this.fetchInfo()),
      this.once("addresses", () => this.fetchAddresses()),
      this.once("balance", () => this.fetchTotalBalance()),
      this.once("mixnetView", () => this.getMixnetView()),
      this.once("serverHealth", () => this.probeServerHealth()),
      this.once("returnProbe", () => this.probeReturn()),
      this.once("save", () => this.checkSave()),
      this.once("valueTransfers", () => this.fetchTandZandOValueTransfers()),
      this.once("messages", () => this.fetchTandZandOMessages()),
      // Foreground driver: send the current window's due parts and fold in any
      // windows missed while the app was closed. No-op when none in progress.
      this.once("migration", () => (this.offline() ? Promise.resolve() : RPC.driveMigration())),
    ]);
  }

  // The save check on the task cycle, with its failure put on screen rather
  // than left in the console. Silence here reads as "saved".
  async checkSave(): Promise<void> {
    const reason = await RPC.doSave();
    if (reason) {
      this.fnSetFetchError("Save", reason);
    }
  }

  async configure(): Promise<void> {
    // A different server starts its record over. The old one's probes and the
    // verdict earned against it are facts about a server this wallet is no
    // longer talking to.
    if ((this.currentWallet?.uri ?? "") !== this.healthUri) {
      this.resetServerHealth();
    }
    // Same server, new session: after a spend, a rescan or a wallet reopened,
    // the cycle is entitled to try again. A failure that still holds stops it
    // again once it has held.
    this.applySyncFailures(resetSyncFailures());

    // The new wallet opened with the session's mixnet setting. Seeding the
    // indicator now keeps the previous wallet's state off the screen.
    await this.getMixnetView();

    // Offline asks for no price, and the last one fetched is not today's.
    if (this.offline()) {
      this.fnSetZecPrice(0);
      this.fnSetFiatPrice(this.fiatCurrency, 0);
    }

    // takes a while to start
    await this.fetchTandZandOValueTransfers();
    await this.fetchAddresses();
    await this.fetchTotalBalance();
    await this.fetchInfo();
    await this.fetchTandZandOMessages();

    // Reconcile any in-progress private migration on launch (no-op otherwise):
    // applies the safe-unattended part-state fixes zingolib recommends.
    await RPC.reconcileMigration();

    // every 5 seconds the App update part of the data
    if (!this.updateTimerID) {
      this.updateTimerID = setInterval(() => this.runTaskPromises(), 5 * 1000); // 5 secs
    }

    // The price keeps its own clock, and deliberately not a multiple of the
    // cycle's.
    //
    // `zec_price` holds the wallet's shared lock for the whole
    // round trip, and over the mixnet that is seconds. Anything needing the
    // exclusive lock waits behind it — measured: `run_sync` answered in 37 to
    // 48ms while the tunnel was down and the price fetch failed instantly, and
    // in 1.7 to 2.2s from the moment the tunnel came up and the fetch started
    // succeeding. Same cycle, so they were launched together every time.
    //
    // Two changes, one timer. Asking every 12.5s instead of every 5 is three
    // fewer collisions in four, and a ZEC price is not a figure that moves
    // meaningfully inside five seconds. Being off the cycle's beat is the
    // other half: 12.5 lands between ticks and drifts against them, so the
    // fetch that does overlap is not always overlapping the same work.
    //
    // The cure is the network call not holding the lock at all, which is
    // zingolib's to give — the client reference has to outlive the await.
    if (!this.priceTimerID) {
      this.priceTimerID = setInterval(() => {
        this.once("price", () => this.getZecPrice());
        if (this.fiatMissing) this.once("fiat", () => this.getFiatPrice());
      }, 12_500);
    }

    if (!this.fiatTimerID) {
      this.fiatTimerID = setInterval(() => this.once("fiat", () => this.getFiatPrice()), FIAT_PRICE_MS);
      this.once("fiat", () => this.getFiatPrice());
    }

    await this.sanitizeTimers();
  }

  /**
   * Bumped whenever the loop stops, a wallet switch above all. A read that
   * started before answers for what was open then, so its result is dropped.
   */
  private epoch = 0;
  private stale(epoch: number): boolean {
    return epoch !== this.epoch;
  }

  async clearTimers(): Promise<void> {
    this.epoch += 1;
    if (this.updateTimerID) {
      clearInterval(this.updateTimerID);
      this.updateTimerID = undefined;
    }

    if (this.priceTimerID) {
      clearInterval(this.priceTimerID);
      this.priceTimerID = undefined;
    }

    if (this.fiatTimerID) {
      clearInterval(this.fiatTimerID);
      this.fiatTimerID = undefined;
    }

    // and now the array of timers...
    while (this.timers.length > 0) {
      const inter = this.timers.pop();
      clearInterval(inter);
    }
  }

  async sanitizeTimers(): Promise<void> {
    this.timers = this.timers.filter((t) => {
      if (this.updateTimerID && t === this.updateTimerID) return true;
      if (this.priceTimerID && t === this.priceTimerID) return true;
      if (this.fiatTimerID && t === this.fiatTimerID) return true;
      clearInterval(t);
      return false;
    });
  }

  // Answers with the failure text, "" when the save is healthy. The caller on
  // the task cycle publishes it: a wallet that cannot write its file is the
  // one failure in this app that loses money, and it used to reach the
  // console and nothing else.
  static async doSave(): Promise<string> {
    try {
      await native.check_save_error();
      return "";
    } catch (error: any) {
      console.error(`Critical Error check save wallet ${error}`);
      return userFacingError(error);
    }
  }

  static async deinitialize() {
    try {
      const str: string = await native.deinitialize();
      console.log(`Deinitialize status: ${str}`);
    } catch (error) {
      console.error(`Critical Error de-initialize ${error}`);
    }
  }

  static async getWalletVersion(): Promise<number | undefined> {
    try {
      const walletVersionStr: string = await native.get_wallet_version();
      if (!walletVersionStr) {
        console.error("Internal Error wallet version");
        return;
      }
      const walletVersionJSON = JSON.parse(walletVersionStr);

      return walletVersionJSON.read_version;
    } catch (error) {
      console.error(`Critical Error wallet version ${error}`);
      return;
    }
  }

  // Shield the transparent balance into the shielded pool. The destination is
  // Ironwood: zingolib redirects any orchard send to Ironwood at NU6.3. Throws
  // on any failure (a typed rejection from propose/confirm, an empty result, a
  // parse error); the thrown message is the error text. Returns the
  // comma-joined txids on success.
  async shieldTransparentBalanceToIronwood(): Promise<string> {
    return this.withSyncStopped(async () => this.shieldWithSyncStopped());
  }

  private async shieldWithSyncStopped(): Promise<string> {
    // PROPOSING
    const shieldResult: string = await native.shield();
    if (!shieldResult) throw new Error("internal error: empty shield result");

    // SHIELDING
    const confirmResult: string = await native.confirm();
    if (!confirmResult) throw new Error("internal error: empty confirm result");
    const confirmJSON: { txids?: string[] } = JSON.parse(confirmResult);
    if (confirmJSON.txids && confirmJSON.txids.length > 0) {
      return confirmJSON.txids.join(", ");
    }
    throw new Error(`unexpected confirm result: ${JSON.stringify(confirmJSON)}`);
  }

  /**
   * The currency a wallet counts in, from the chain the wallet belongs to.
   *
   * It is a fact about the wallet, not about the server: the wallet file lives
   * under its chain and was opened for it. It was read from the server's
   * answer instead, so a wallet without a connection lost its currency and
   * every amount on screen went unlabelled — ZEC or TAZ was not something the
   * app could say offline, though nothing about it had changed.
   */
  static currencyForChain(chain: ServerChainNameEnum | undefined): string {
    if (!chain) return "";
    return chain === ServerChainNameEnum.mainChainName ? "ZEC" : "TAZ";
  }

  // Special method to get the Info object. This is used both internally and by the Loading screen.
  // `walletChain` is the chain of the wallet being shown, which decides its currency whether or
  // not the server answers; `chainName` stays the server's own, which is what "Server Network" means.
  static async getInfoObject(
    canSpend: boolean,
    walletChain?: ServerChainNameEnum,
    offline: boolean = false,
  ): Promise<InfoClass> {
    if (offline) {
      // No server is asked: what the wallet itself knows, and no error to show.
      const info = new InfoClass();
      info.currencyName = RPC.currencyForChain(walletChain);
      try {
        info.zingolib = (await native.get_version()) || "<none>";
        await RPC.populateLocalIronwoodFields(info, canSpend);
      } catch (e) {
        console.error("Error populating local info", e);
      }
      return info;
    }
    try {
      const infostr: string = await native.info_server();
      if (!infostr) {
        console.log("server info Failed", infostr);
        // Empty server info (e.g. offline): keep the Ironwood banners from the
        // local reads.
        const offlineInfo = new InfoClass(infostr);
        offlineInfo.currencyName = RPC.currencyForChain(walletChain);
        await RPC.populateLocalIronwoodFields(offlineInfo, canSpend);
        return offlineInfo;
      }
      const infoJSON: RPCInfoType = JSON.parse(infostr);

      const info = new InfoClass();
      info.chainName = infoJSON.chain_name;
      info.latestBlock = infoJSON.latest_block_height;
      info.connections = 1;
      info.serverUri = infoJSON.server_uri;
      info.version = `${infoJSON.vendor}/${infoJSON.git_commit ? infoJSON.git_commit.substring(0, 6) : ""}/${infoJSON.version}`;
      info.zcashdVersion = "Not Available";
      info.currencyName = RPC.currencyForChain(walletChain ?? info.chainName);
      info.solps = 0;

      // ZEC price lives outside InfoClass (see `getZecPrice` below) and is
      // mixnet-only (ADR 0024 arc 6): the fetch refuses while the mixnet is
      // off, and the UI renders `USD --` meanwhile.

      // zingolib version
      let zingolibStr: string = await native.get_version();
      if (!zingolibStr) {
        zingolibStr = "<none>";
      }
      info.zingolib = zingolibStr;

      // Wallet height, Ironwood activation, drain plan and migration progress —
      // all LOCAL reads, so the Dashboard's Ironwood banners survive offline.
      await RPC.populateLocalIronwoodFields(info, canSpend);

      return info;
    } catch (err) {
      console.error("Error: to parse info ", err);
      // Offline / server-info failure still keeps the Ironwood banners: they run
      // on LOCAL wallet state, not server facts. Guard so a local-read hiccup
      // can't mask the original error path.
      const info = new InfoClass("Error: to parse info " + err);
      info.currencyName = RPC.currencyForChain(walletChain);
      try {
        await RPC.populateLocalIronwoodFields(info, canSpend);
      } catch (e) {
        console.error("Error populating local Ironwood fields", e);
      }
      return info;
    }
  }

  // Fill every LOCAL Ironwood field (no network): wallet height, activation
  // height, the drain plan, and migration progress. Split out and called in
  // every getInfoObject path so BOTH Dashboard banners — the pre-migration
  // "Migrate / Simulate" prompt and the "Migration in progress" banner —
  // survive an offline info_server failure. Being offline only means batches
  // can't broadcast and the server tip is unknown, not that this local state
  // vanished.
  // Whether scanning has caught up to the tip, as a local read — the same
  // kind as the two heights above, and read here rather than threaded from the
  // caller because both callers are static and neither holds it.
  //
  // Anything short of both counters at 100 is "not yet", including a status
  // that will not parse or does not carry them. The cost of being wrong that
  // way is one cycle of not asking for a plan; the cost of being wrong the
  // other way is the error line this exists to stop.
  static async syncHasCaughtUp(): Promise<boolean> {
    try {
      const status: SyncStatusType = JSON.parse(await native.status_sync());
      return (
        (status.percentage_total_outputs_scanned ?? 0) >= 100 && (status.percentage_total_blocks_scanned ?? 0) >= 100
      );
    } catch {
      return false;
    }
  }

  static async populateLocalIronwoodFields(info: InfoClass, canSpend: boolean): Promise<void> {
    info.walletHeight = await RPC.fetchWalletHeight();
    // NU6.3 / Ironwood activation height, read from zingolib (source of truth).
    info.nu63ActivationHeight = await RPC.fetchIronwoodActivationHeight();
    // Two reasons not to ask, and the fields keep their `InfoClass` defaults
    // either way — the same "not known" the plan reports on failure.
    //
    // A viewing-key wallet cannot spend, so it cannot migrate; the Dashboard
    // already hides the prompt for one behind this same flag, and planning a
    // drain for it computes an answer nobody can act on.
    //
    // A wallet with no sync data cannot be planned against at all. That is not
    // a guess: zingolib derives the plan's anchor from
    // `last_known_chain_height`, and `walletHeight` read one line above comes
    // from that very field, so a zero here is exactly the condition under
    // which the plan returns `NoSyncData`. A wallet created moments ago always
    // is.
    //
    // And a wallet still scanning cannot be planned against either, for a
    // second reason. Until every block in a note's spend window is scanned,
    // spend detection is incomplete for the notes the plan would select, and
    // zingolib refuses with `SyncIncomplete` rather than plan against a
    // half-read wallet. Both refusals cross the boundary as the same bare
    // "Wallet error." with the cause dropped, so neither can be told from a
    // real fault after the fact — the only way not to log an error for an
    // ordinary state is not to provoke it.
    if (canSpend && info.walletHeight > 0 && (await RPC.syncHasCaughtUp())) {
      // Happy-path drain plan: how much Orchard can move vs is stranded dust.
      const drainPlan = await RPC.fetchOrchardDrainPlan();
      info.orchardMigratable = drainPlan.migratable;
      info.orchardDust = drainPlan.dust;
      info.orchardFee = drainPlan.fee;
    }
    await RPC.populateMigrationFields(info);
  }

  // Fill the Dashboard migration-progress fields from the LOCAL migration_status
  // read (no network). No-op (banner hidden) when none is running.
  static async populateMigrationFields(info: InfoClass): Promise<void> {
    const migStatus = await RPC.fetchMigrationStatus();
    if (!migStatus) return;
    info.migrationInProgress = true;
    // Complete lingers as phase "complete" until dismissed (cancelIronwoodMigration).
    info.migrationComplete = migStatus.phase?.kind === "complete";
    info.migrationBatchesConfirmed = migStatus.parts_confirmed;
    info.migrationBatchesTotal = migStatus.parts_total;
    // Pending = what is still spendable in the Orchard pool (ZIP 318's figure).
    // NOT value_total − value_migrated: value_migrated is the whole Ironwood
    // balance (includes earlier migrations), so that subtraction goes negative
    // and clamps to 0.
    info.migrationPendingZec = migStatus.orchard_confirmed_spendable / 10 ** 8;
    // Blocks until the next scheduled window opens (block-based, like mobile).
    // Needs a live chain tip; offline (latestBlock 0) we omit it, so the banner
    // falls back to "sending automatically" instead of a bogus count.
    info.migrationNextBlocks =
      info.latestBlock > 0 && migStatus.next_wakes.length
        ? Math.max(0, migStatus.next_wakes[0].boundary - info.latestBlock)
        : 0;
  }

  static async setWalletSettingOption(name: string, value: string): Promise<string> {
    const r: string = await native.set_option_wallet();

    return r;
  }

  async fetchInfo(): Promise<void> {
    const epoch = this.epoch;
    const info: InfoClass = await RPC.getInfoObject(!this.readOnly, this.currentWallet?.chain_name, this.offline());
    if (this.stale(epoch)) return;

    this.fnSetInfo(info);
  }

  async getWalletSaveRequired(): Promise<boolean> {
    try {
      const walletSaveRequiredStr: string = await native.get_wallet_save_required();
      if (!walletSaveRequiredStr) {
        console.error("Internal Error wallet save required");
        return false;
      }
      const walletSaveRequiredJSON = JSON.parse(walletSaveRequiredStr);

      return walletSaveRequiredJSON.save_required;
    } catch (error) {
      console.error(`Critical Error wallet save required ${error}`);
      return false;
    }
  }

  async fetchSyncPoll(): Promise<void> {
    if (this.offline()) return;
    try {
      // A failed poll rejects (typed error on the throw channel); the catch
      // below records it and puts it on screen. Status replies ("not
      // launched", "not complete") and the completed JSON still cross on the
      // data channel.
      const returnPoll: string = await native.poll_sync();

      if (returnPoll.toLowerCase().startsWith("sync task has not been launched")) {
        // Except against a server the engine has already told us it cannot
        // sync from. Relaunching there is a session that dies at the same
        // request every fifteen seconds, for as long as the app is open, while
        // the screen shows the last status it managed to publish — which is
        // how a wallet falling further behind every block looked like one at
        // 99.99%.
        if (isSyncHalted(this.syncFailures)) {
          console.log("SYNC POLL -> NOT RELAUNCHING", deriveSyncBanner(this.syncFailures));
          // Still published, and this is the branch that reaches it: with no
          // session there is no "not complete" reply, which is where the
          // status is otherwise read, and no failure to put the banner back up
          // before it clears itself.
          this.applySyncFailures(this.syncFailures);
          void this.fetchSyncStatus();
          return;
        }
        console.log("SYNC POLL -> RUN SYNC", returnPoll);
        void this.refreshSync();
        return;
      }

      if (returnPoll.toLowerCase().startsWith("sync task is not complete")) {
        console.log("SYNC POLL -> FETCH STATUS", returnPoll);
        void this.fetchSyncStatus();
        // No relaunch. A running engine answers "not complete" for as long as
        // it runs, and under continuous sync (zingolib ADR 0051) that is the
        // whole session: reaching the tip no longer ends it. Asking it to
        // launch again every five seconds only takes the wallet lock to be
        // told it is already running. A session that does end leaves
        // "not launched" behind, and the branch above starts the next one.
        return;
      }

      let sp;
      try {
        sp = JSON.parse(returnPoll);
      } catch (error) {
        console.error("SYNC POLL ERROR - PARSE JSON", returnPoll, error);
        return;
      }

      // A session that ended in failure crosses here rather than as a throw,
      // carrying zingolib's own verdict on what to do about it.
      if (sp.sync_failed) {
        this.recordSyncFailure(sp.sync_failed.reason ?? "", sp.sync_failed.recovery);
        return;
      }

      this.applySyncFailures(recordSessionCompleted(this.syncFailures));
      console.log("SYNC POLL", sp);

      console.log("SYNC POLL -> FETCH STATUS");
      void this.fetchSyncStatus();
    } catch (error) {
      // A sync that cannot run does not recover by itself, and this fires
      // every ten seconds for as long as the app is open. Until now all of it
      // went to a console the user does not have: what they saw was a wallet
      // that never advanced, with nothing on screen to say why or for how
      // long. One report reached us only because a user sent their log.
      //
      // Once per distinct reason, on the channel the Dashboard and History
      // already render in the error colour. Repeating it every cycle would be
      // the same silence in a different key.
      //
      // Stripped of the IPC layers it arrives wrapped in, because the last
      // clause is the one that says anything — "wallet height 34100000 is more
      // than 100 blocks ahead of best chain height 3470916" tells someone what
      // is wrong with their wallet; the four wrappers around it do not.
      this.recordSyncFailure(userFacingError(error));
    }
  }

  /** Records a failed session or a failed poll. `recovery` is absent when the call itself failed. */
  private recordSyncFailure(reason: string, recovery?: SyncRecovery): void {
    if (reason !== this.syncFailures.lastReason) {
      console.error(`Critical Error sync poll ${reason}`);
    }
    this.applySyncFailures(recordSyncFailure(this.syncFailures, reason, recovery, Date.now()));
  }

  /**
   * The one place the failure run reaches the screen: the banner, the server
   * light and the "Not syncing" mark all derive from it.
   *
   * The banner clears itself 12s after its last publish, and is published here
   * every time, whether or not it changed.
   */
  private applySyncFailures(next: SyncFailureState): void {
    const prev = this.syncFailures;
    this.syncFailures = next;

    const banner = deriveSyncBanner(next);
    if (banner) {
      this.fnSetFetchError("Sync", banner);
    } else if (deriveSyncBanner(prev)) {
      this.fnSetFetchError("Sync", "");
    }

    const cannotServe = deriveCannotServe(next);
    if (cannotServe !== this.serverHealth.cannotServe) {
      this.serverHealth = recordCannotServe(this.serverHealth, cannotServe);
      this.fnSetServerHealth(this.serverHealth);
    }

    // At once, rather than on the next cycle: the halt and the figures it
    // strands arrive together, and five seconds of "100% synced" beside a red
    // dot is the confusion this exists to end.
    if (isSyncHalted(next) !== isSyncHalted(prev)) {
      void this.fetchSyncStatus();
    }
  }

  async refreshSync(fullRescan?: boolean): Promise<void> {
    if (this.offline()) return;
    try {
      // This is async, so when it is done, we finish the refresh.
      if (fullRescan) {
        await this.clearTimers();
        // clean the ValueTransfer list before.
        this.fnSetValueTransfersList([]);
        this.fnSetMessagesList([]);
        this.fnSetTotalBalance({
          totalOrchardBalance: 0,
          totalIronwoodBalance: 0,
          totalSaplingBalance: 0,
          totalTransparentBalance: 0,
          confirmedTransparentBalance: 0,
          confirmedOrchardBalance: 0,
          confirmedIronwoodBalance: 0,
          confirmedSaplingBalance: 0,
          totalSpendableBalance: 0,
        } as TotalBalanceClass);
        this.fnSetSyncStatus({});
        this.fnSetVerificationProgress(null);

        // the rescan in zingolib do two tasks:
        // 1. stop the sync.
        // 2. launch the rescan.
        // A failed rescan rejects (typed error on the throw channel), caught below.
        await native.run_rescan();
        await this.configure();
      } else {
        // Named like the cycle's members, and dropped the same way. zingolib
        // answers a concurrent launch with a clean "already running" and
        // carries on, which made this look free; it is not, because the ask
        // still costs a thread and a round trip. The poll asks from both of
        // its branches as well as from the cycle, so while a server misbehaves
        // the asks keep coming and the answers do not.
        //
        // A rescan is not covered: that is a deliberate act by the user, it
        // clears the timers first, and dropping it would ignore them.
        await this.once("syncLaunch", async () => {
          // A concurrent launch returns a clean "already running" status (no
          // longer an error); the existing sync just keeps going. A genuine
          // failure rejects and is caught below.
          const syncStr: string = await native.run_sync();
          console.log(`Sync: ${syncStr}`);
        });
      }
    } catch (error) {
      console.error(`Critical Error run sync/rescan ${error}`);
      // A rescan is something the user asked for and then watches. Failing it
      // in the console alone left them watching a progress bar that was never
      // going to move.
      // A wallet opened while its server did not answer has none until a
      // launch finds it answering again.
      const waitsForServer = ffiCodeOf(error) === "Offline";
      this.fnSetFetchError(
        fullRescan ? "Rescan" : "Sync",
        waitsForServer ? SERVER_NOT_ANSWERING : userFacingError(error),
      );
    }
  }

  async fetchSyncStatus(): Promise<void> {
    const epoch = this.epoch;
    try {
      // A failed status rejects (typed error on the throw channel), caught below.
      const returnStatus: string = await native.status_sync();
      if (this.stale(epoch)) return;
      let ss = {} as SyncStatusType;
      try {
        ss = JSON.parse(returnStatus);
      } catch (error) {
        console.error("SYNC STATUS ERROR - PARSE JSON", returnStatus, error);
        return;
      }

      this.applySyncFailures(recordScanned(this.syncFailures, ss.total_blocks_scanned ?? 0));
      // The figures are whatever the last session managed to publish. Saying
      // which of those two worlds they belong to is the difference between a
      // wallet that is up to date and one that stopped being told.
      ss.stopped = isSyncHalted(this.syncFailures);
      ss.lastError =
        this.syncFailures.halt.kind === "none" ? this.syncFailures.lastReason : this.syncFailures.halt.reason;

      // avoiding 0.00, minimum 0.01, maximun 100
      // fixing when is:
      // - 0.00000000123 (rounded 0)     better: 0.01  than 0
      // - 99.9999999123 (rounded 99.99) better: 99.99 than 100.
      ss.percentage_total_outputs_scanned =
        ss.percentage_total_outputs_scanned && ss.percentage_total_outputs_scanned < 0.01
          ? 0.01
          : ss.percentage_total_outputs_scanned &&
              ss.percentage_total_outputs_scanned > 99.99 &&
              ss.percentage_total_outputs_scanned < 100
            ? 99.99
            : Number(ss.percentage_total_outputs_scanned?.toFixed(2));

      ss.percentage_total_blocks_scanned =
        ss.percentage_total_blocks_scanned && ss.percentage_total_blocks_scanned < 0.01
          ? 0.01
          : ss.percentage_total_blocks_scanned &&
              ss.percentage_total_blocks_scanned > 99.99 &&
              ss.percentage_total_blocks_scanned < 100
            ? 99.99
            : Number(ss.percentage_total_blocks_scanned?.toFixed(2));

      console.log(
        "SYNC STATUS",
        ss.scan_ranges?.length,
        ss.percentage_total_outputs_scanned,
        ss.percentage_total_blocks_scanned,
      );

      // store SyncStatus object for a new screen
      this.fnSetSyncStatus(ss);
      this.fnSetVerificationProgress(ss.percentage_total_outputs_scanned ?? ss.percentage_total_blocks_scanned ?? 0);
    } catch (error) {
      console.error(`Critical Error sync status ${error}`);
    }
  }

  async zingolibValueTransfers(): Promise<RPCValueTransferType[]> {
    try {
      // fetch value transfers
      const txValueTransfersStr: string = await native.get_value_transfers();
      if (!txValueTransfersStr) {
        console.error("Internal Error txs ValueTransfers");
        this.fnSetFetchError("ValueTransfers", "Internal RPC Error");
        return [];
      }
      const txValueTransfersJSON = JSON.parse(txValueTransfersStr);

      return txValueTransfersJSON.value_transfers;
    } catch (error) {
      this.fnSetFetchError("ValueTransfers", `Critical Error value transfers ${error}`);
      console.error(`Critical Error value transfers ${error}`);
      return [];
    }
  }

  async zingolibMessages(): Promise<RPCValueTransferType[]> {
    try {
      // fetch value transfers
      const txMessagesStr: string = await native.get_messages("");
      if (!txMessagesStr) {
        console.error("Internal Error txs Messages");
        this.fnSetFetchError("Messages", "Internal RPC Error");
        return [];
      }
      const txMessagesJSON = JSON.parse(txMessagesStr);

      return txMessagesJSON.value_transfers;
    } catch (error) {
      this.fnSetFetchError("Messages", `Critical Error messages ${error}`);
      console.error(`Critical Error messages ${error}`);
      return [];
    }
  }

  /**
   * The spendable balance to show: the one just read, unless it is a 0 read while
   * zingolib still has blocks to scan, whose notes count as possibly spent until
   * the scan ends; that 0 shows the last reading instead.
   */
  spendableShown(zats: number, pending: boolean): number {
    if (zats > 0 || !pending) {
      this.spendableAtTip = { kind: "read", zats };
      return zats;
    }
    return this.spendableAtTip.kind === "read" ? this.spendableAtTip.zats : 0;
  }

  // This method will get the total balances
  async fetchTotalBalance() {
    const epoch = this.epoch;
    try {
      // Both guards return. Falling through left `JSON.parse("")` to throw a
      // `SyntaxError: Unexpected end of JSON input`, and the catch below then
      // overwrote the message just published with that — the wallet's own
      // reason replaced by a complaint about parsing nothing.
      const spendableStr: string = await native.get_spendable_balance_total();
      if (!spendableStr) {
        console.error("Internal Error spendable balance");
        this.fnSetFetchError("balance", "the wallet returned no spendable balance");
        return;
      }
      const spendableJSON = JSON.parse(spendableStr);
      const pending = await scanPending();
      if (this.stale(epoch)) return;
      const spendableZats: number = this.spendableShown(spendableJSON.spendable_balance || 0, pending);

      const balanceStr: string = await native.get_balance();
      if (!balanceStr) {
        console.error("Internal Error balance");
        this.fnSetFetchError("balance", "the wallet returned no balance");
        return;
      }
      const balanceJSON = JSON.parse(balanceStr);

      // Total Balance
      const balance: TotalBalanceClass = {
        totalOrchardBalance: (balanceJSON.total_orchard_balance || 0) / 10 ** 8,
        totalIronwoodBalance: (balanceJSON.total_ironwood_balance || 0) / 10 ** 8,
        totalSaplingBalance: (balanceJSON.total_sapling_balance || 0) / 10 ** 8,
        totalTransparentBalance: (balanceJSON.total_transparent_balance || 0) / 10 ** 8,
        confirmedOrchardBalance: (balanceJSON.confirmed_orchard_balance || 0) / 10 ** 8,
        confirmedIronwoodBalance: (balanceJSON.confirmed_ironwood_balance || 0) / 10 ** 8,
        confirmedSaplingBalance: (balanceJSON.confirmed_sapling_balance || 0) / 10 ** 8,
        confirmedTransparentBalance: (balanceJSON.confirmed_transparent_balance || 0) / 10 ** 8,
        // header total balance
        totalSpendableBalance: spendableZats / 10 ** 8,
        //totalSpendableBalance: ((balanceJSON.confirmed_orchard_balance + balanceJSON.confirmed_sapling_balance) || 0) / 10 ** 8,
      };

      if (this.stale(epoch)) return;
      this.fnSetTotalBalance(balance);
      this.saveBalance(TotalBalanceClass.total(balance));
    } catch (error) {
      this.fnSetFetchError("balance", userFacingError(error));
      console.error(`Critical Error balance ${error}`);
    }
  }

  // Written when the total changes; the wallet list shows it while the wallet is closed.
  private savedBalance: number | undefined;
  private saveBalance(total: number) {
    const id = this.currentWallet?.id;
    if (id === undefined || total === this.savedBalance) return;
    this.savedBalance = total;
    Promise.resolve(ipcRenderer.invoke("wallets:setSavedBalance", id, total)).catch((error: unknown) => {
      console.error("save balance", error);
    });
  }

  async fetchAddresses() {
    const epoch = this.epoch;
    try {
      // UNIFIED
      const unifiedAddressesStr: string = await native.get_unified_addresses();
      if (!unifiedAddressesStr) {
        console.error("Internal Error addresses");
        return;
      }
      const unifiedAddressesJSON: UnifiedAddressClass[] = JSON.parse(unifiedAddressesStr) || [];

      // TRANSPARENT
      const transparentAddressStr: string = await native.get_transparent_addresses();
      if (!transparentAddressStr) {
        console.error("Internal Error addresses");
        return;
      }
      const transparentAddressesJSON: TransparentAddressClass[] = JSON.parse(transparentAddressStr) || [];

      if (this.stale(epoch)) return;
      this.fnSetAddressesUnified(unifiedAddressesJSON);
      this.fnSetAddressesTransparent(transparentAddressesJSON);
    } catch (error) {
      console.error(`Critical Error addresses ${error}`);
      // An empty Receive screen with no explanation is the failure this
      // produced; the reason belongs where the addresses should have been.
      this.fnSetFetchError("Addresses", userFacingError(error));
      return;
    }
  }

  // Throws on failure; the caller catches. o = orchard, z = sapling, oz = both.
  static async createNewAddressUnified(type: string): Promise<string> {
    return native.create_new_unified_address(type);
  }

  // Throws on failure; the caller catches. t = transparent.
  static async createNewAddressTransparent(): Promise<string> {
    return native.create_new_transparent_address();
  }

  static async fetchWalletHeight(): Promise<number> {
    try {
      const heightStr: string = await native.get_latest_block_wallet();
      const heightJSON = JSON.parse(heightStr);

      return heightJSON.height;
    } catch (error) {
      console.error(`Critical Error wallet height ${error}`);
      return 0;
    }
  }

  // NU6.3 / Ironwood activation height for the wallet's chain (0 if unknown).
  // Native returns the height as a plain string.
  static async fetchIronwoodActivationHeight(): Promise<number> {
    try {
      const heightStr: string = await native.get_ironwood_activation_height();
      const height = Number(heightStr);
      return Number.isFinite(height) ? height : 0;
    } catch (error) {
      console.error(`Error ironwood activation height ${error}`);
      return 0;
    }
  }

  // Happy-path Orchard→Ironwood drain plan (plan_orchard_drain): read-only, no
  // sync. Returns migratable/dust in ZEC (both 0 on error). migratable 0 with an
  // Orchard balance means the whole balance is dust.
  static async fetchOrchardDrainPlan(): Promise<{ migratable: number; dust: number; fee: number }> {
    try {
      const str: string = await native.plan_orchard_drain();
      const json = JSON.parse(str);
      return {
        migratable: (json.migrated || 0) / 10 ** 8,
        dust: (json.residual || 0) / 10 ** 8,
        fee: (json.fee || 0) / 10 ** 8,
      };
    } catch (error) {
      // migratable -1 is the caller's error sentinel.
      console.error(`Error orchard drain plan ${error}`);
      return { migratable: -1, dust: 0, fee: 0 };
    }
  }

  // Live progress of an in-flight immediate drain (built/sent of total, phase),
  // polled by the "executing" screen. Null when no drain is running. Reads a
  // lock-free side channel, so it works while the drain holds the wallet lock.
  static async drainStatus(): Promise<{ total: number; built: number; sent: number; phase: string } | null> {
    try {
      return JSON.parse(await native.drain_status());
    } catch (error) {
      console.error(`Error drain status ${error}`);
      return null;
    }
  }

  // Fetch all T and Z and O value transfers
  private async fetchValueTransferData(
    fetchLabel: string,
    fetcher: () => Promise<RPCValueTransferType[]>,
    setter: (list: ValueTransferClass[]) => void,
  ): Promise<void> {
    const epoch = this.epoch;
    try {
      // The list is the wallet's own record: a server that does not answer,
      // or no server at all, only leaves the confirmations counted from the
      // wallet's height.
      let latestBlockHeight: number = 0;
      const uri: string = this.currentWallet?.uri ?? "";
      if (uri && !this.offline()) {
        try {
          latestBlockHeight = Number(await native.get_latest_block_server(uri)) || 0;
        } catch (error) {
          console.log(`${fetchLabel}: no server height`, error);
        }
      }

      const txsJSON: RPCValueTransferType[] = await fetcher();
      const walletHeight: number = await RPC.fetchWalletHeight();

      const list: ValueTransferClass[] = txsJSON.map((tx: RPCValueTransferType) => {
        const vt: ValueTransferClass = {} as ValueTransferClass;

        vt.txid = tx.txid;
        vt.time = tx.datetime;
        vt.type = tx.kind;
        vt.fee = (!tx.transaction_fee ? 0 : tx.transaction_fee) / 10 ** 8;
        vt.zec_price = !tx.zec_price ? 0 : tx.zec_price;

        // unconfirmed means 0 confirmations, the tx is mining already.
        // 'pending' is obsolete
        if (
          tx.status === ValueTransferStatusEnum.calculated ||
          tx.status === ValueTransferStatusEnum.transmitted ||
          tx.status === ValueTransferStatusEnum.mempool ||
          tx.status === ValueTransferStatusEnum.failed
        ) {
          vt.confirmations = 0;
        } else if (tx.status === ValueTransferStatusEnum.confirmed) {
          vt.confirmations =
            latestBlockHeight && latestBlockHeight >= walletHeight
              ? latestBlockHeight - tx.blockheight + 1
              : walletHeight - tx.blockheight + 1;
        } else {
          // impossible case
          vt.confirmations = 0;
        }

        vt.blockheight = tx.blockheight;
        vt.status = tx.status;

        if (tx.status === ValueTransferStatusEnum.failed) {
          console.log("[RPC] failed value transfer (raw):", JSON.stringify(tx));
        }
        vt.address = !tx.recipient_address ? undefined : tx.recipient_address;
        vt.amount = (!tx.value ? 0 : tx.value) / 10 ** 8;
        vt.memos = !tx.memos || tx.memos.length === 0 ? undefined : tx.memos;
        vt.opReturnData = !tx.op_return_data || tx.op_return_data.length === 0 ? undefined : tx.op_return_data;
        vt.poolsSentFrom = parseValueTransferPools(tx.pools_sent_from);
        vt.poolsReceived = parseValueTransferPools(tx.pools_received);

        // An Orchard -> Ironwood migration part is a self-send funded from
        // Orchard and received into Ironwood. zingolib does not model it as its
        // own kind: it crosses as `send-to-self` OR `memo-to-self` (the parts
        // carry a memo), and its received pools are BOTH Ironwood (the migrated
        // denomination) and Orchard (the change), so key off the Ironwood
        // receipt from an Orchard source and surface it as its own type.
        if (
          (vt.type === ValueTransferKindEnum.sendToSelf || vt.type === ValueTransferKindEnum.memoToSelf) &&
          !!vt.poolsSentFrom?.includes(ValueTransferPoolEnum.orchard) &&
          !!vt.poolsReceived?.includes(ValueTransferPoolEnum.ironwood)
        ) {
          vt.type = ValueTransferKindEnum.migration;
        }

        if (vt.status === ValueTransferStatusEnum.failed) {
          console.log("[RPC] failed value transfer (transformed):", JSON.stringify(vt));
        }

        return vt;
      });

      if (this.stale(epoch)) return;
      setter(list);
    } catch (error) {
      console.error(`Critical Error ${fetchLabel.toLowerCase()} ${error}`);
    }
  }

  async fetchTandZandOValueTransfers() {
    await this.fetchValueTransferData(
      "ValueTransfers",
      () => this.zingolibValueTransfers(),
      (list) => this.fnSetValueTransfersList(list),
    );
  }

  async fetchTandZandOMessages() {
    await this.fetchValueTransferData(
      "Messages",
      () => this.zingolibMessages(),
      (list) => this.fnSetMessagesList(list),
    );
  }

  // Send a transaction using the already constructed sendJson structure.
  // `sendsAll` is a MAX send: its one recipient gets all the shielded funds,
  // which zingolib proposes on its own terms (an ordinary send of that amount
  // can be refused).
  async sendTransaction(sendJson: Array<SendJsonToTypeType>, sendsAll: boolean = false): Promise<string> {
    // sending
    let sendError: string = "";
    let sendFailure: FfiFailure | undefined;
    let sendTxids: string = "";
    await this.withSyncStopped(async () => {
      try {
        // creating the propose
        const all: boolean = sendsAll && sendJson.length === 1;
        const proposeStr: string = all
          ? await native.send_all_shielded_funds(sendJson[0].address, sendJson[0].memo ?? "")
          : await native.send(JSON.stringify(sendJson));
        if (!proposeStr) {
          console.error("Internal Error propose");
          sendError = "Internal RPC Error: propose";
        } else if (all && JSON.parse(proposeStr).amount !== sendJson[0].amount) {
          // What can be sent moved since the amount was shown. The amount on
          // screen is the one the user agreed to, so nothing goes out.
          await native.decline();
          sendError = "The amount available changed. Review the amount and send again.";
        }
        if (!sendError) {
          // creating the transaction
          const sendStr: string = await native.confirm();
          if (!sendStr) {
            console.error("Internal Error confirm");
            sendError = "Internal RPC Error: confirm";
          }
          if (!sendError) {
            const sendJSON: SendType = JSON.parse(sendStr);
            if (sendJSON.txids && sendJSON.txids.length > 0) {
              sendTxids = sendJSON.txids.join(", ");
            }
          }
        }
      } catch (error) {
        console.error(`Error send ${error}`);
        // The wallet's own refusal goes on as it is: its code says where the
        // send stopped.
        if (error instanceof FfiFailure) sendFailure = error;
        else sendError = `Error: send ${error}`;
      }
    });

    if (sendTxids) {
      return sendTxids;
    }
    if (sendFailure) {
      throw sendFailure;
    }
    if (sendError) {
      throw new Error(sendError);
    }
    throw new Error("send returned neither txids nor error");
  }

  /**
   * Pays a swap's deposit, returning every txid the proposal produced in
   * chronological order.
   *
   * A memo goes out as an OP_RETURN, which is how Maya and THORChain know
   * which swap a deposit belongs to. The wallet cannot attach one to a
   * shielded spend, so a memo-bearing deposit is two transactions — a
   * deshield to a transparent address the wallet owns, then that address
   * paying the vault with the memo — and it goes through its own native
   * entry point, which sends rather than proposing.
   *
   * That same pair is used, carrying nothing in the OP_RETURN, when the
   * provider checks that the deposit came from the declared source address:
   * the transparent hop is then the whole point, because a deshield names
   * no sender to check. Otherwise a deposit with no memo stays a single
   * ordinary send, which costs one fee instead of two and keeps the payment
   * inside the shielded pool.
   *
   * The array shape matters to the caller: for the two-transaction shape the
   * provider observes the LAST transaction, the one paying the vault, not the
   * deshield that funded it.
   */
  async sendSwapDeposit(args: {
    depositAddress: string;
    amountAtomic: number;
    memoBytes?: Uint8Array;
    /**
     * Send through the wallet transparent source address rather than
     * straight out of the shielded pool, because the provider checks the
     * deposit came from the address it was declared. Costs a second
     * transaction and puts that address on chain; a provider that checks
     * no sender needs neither.
     */
    viaSourceAddress?: boolean;
    /** Maya's memo address: the memo rides in a 0 ZEC shielded note to it. */
    shieldedMemoAddress?: string;
  }): Promise<string[]> {
    const carriesMemo: boolean = !!args.memoBytes && args.memoBytes.length > 0;
    if (!depositSpendsSourceAddress(args)) {
      const sendJson: Array<SendJsonToTypeType> = [{ address: args.depositAddress, amount: args.amountAtomic }];
      if (args.shieldedMemoAddress && args.memoBytes && carriesMemo) {
        sendJson.push({ address: args.shieldedMemoAddress, amount: 0, memo: new TextDecoder().decode(args.memoBytes) });
      }
      const joined: string = await this.sendTransaction(sendJson);
      return joined
        .split(",")
        .map((s) => s.trim())
        .filter((s) => s.length > 0);
    }

    // Sends outright, so it stops the engine first the way `sendTransaction`
    // does.
    return this.withSyncStopped(async () => {
      // A failure after the deshield throws DepositAfterDeshieldError,
      // which the caller resumes with `resumeSwapDeposit`.
      return depositTxIds(
        native.send_swap_deposit(
          args.depositAddress,
          args.amountAtomic,
          // Empty when the shape is wanted for the sender alone: the
          // OP_RETURN output carries nothing, and the deshield to the
          // transparent address is the point.
          args.memoBytes && carriesMemo ? bytesToHex(args.memoBytes) : "",
        ),
      );
    });
  }

  /**
   * Finishes a deposit that stopped after its deshield: transmits the
   * OP_RETURN transaction when it was built (`opReturnTxId`), or resumes the
   * stored proposal from that step. Answers the vault payment's txid alone.
   */
  async resumeSwapDeposit(opReturnTxId?: string): Promise<string[]> {
    return this.withSyncStopped(async () => depositTxIds(native.resume_swap_deposit(opReturnTxId ?? "")));
  }

  // Runs an operation that spends with the sync engine stopped, and brings
  // the app's own cycle back afterwards.
  //
  // zingolib pauses the engine around a proposal, but that pause is an
  // agreement, not a stop: the engine reads the mode inside its scanning loop
  // and nowhere else. Its outer loop, which it now re-enters on every mined
  // block, extends the wallet's tree bounds, truncates on a re-org and fills
  // the subtree roots in three separate takes of the wallet lock. A spend that
  // reads the tree between the first and the last sees a tree whose nodes are
  // declared and empty, and fails with "Unable to compute root; missing values
  // for nodes" — which is exactly what a shield did here.
  //
  // Until sync reaching the tip meant the engine ended, no spend ever ran
  // beside a live engine and none of this could happen. Continuous sync makes
  // it the normal case, so the engine is stopped outright, as the Ironwood
  // drain has always done, and the five-second cycle launches the next one.
  private async withSyncStopped<T>(operation: () => Promise<T>): Promise<T> {
    await this.clearTimers();
    try {
      // Answers "already stopped" when nothing runs, so this is safe to ask
      // for unconditionally.
      await native.stop_sync();
      await this.waitForSyncStopped();
      return await RPC.spending(operation);
    } finally {
      await this.configure();
    }
  }

  // Polls poll_sync until the sync task is no longer running (or a timeout).
  // "Sync task is not complete." is zingolib's only "still running" reply; any
  // other reply (no handle, or a completed JSON result) means it has stopped.
  private async waitForSyncStopped(timeoutMs = 30000, intervalMs = 200): Promise<void> {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      let poll: string;
      try {
        poll = await native.poll_sync();
      } catch {
        return;
      }
      if (!poll || !poll.toLowerCase().startsWith("sync task is not complete")) {
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, intervalMs));
    }
  }

  // Happy-path Ironwood migration: one-shot drain of all pre-Ironwood Orchard
  // notes into the Ironwood pool. The zingolib drain syncs internally
  // (sync_and_await), which requires no sync running — so we stop our 5s loop
  // and the in-flight sync, wait until it is actually stopped, drain, then
  // resume the loop (mirrors how sendTransaction brackets a spend).
  async drainOrchardToIronwood(): Promise<{ result: RPCIronwoodDrainType | null; error: string }> {
    return this.withSyncStopped(async () => {
      try {
        const resultStr: string = await native.drain_orchard_to_ironwood();
        if (resultStr) {
          const resultJSON: RPCIronwoodDrainType = JSON.parse(resultStr);
          return { result: resultJSON, error: "" };
        }
        return { result: null, error: "Error: Internal RPC Error: drain orchard to ironwood" };
      } catch (error) {
        console.error(`Error drain orchard to ironwood: ${error}`);
        return { result: null, error: error instanceof FfiFailure ? error.message : `Error: ${error}` };
      }
    });
  }

  // ---- Private (scheduled) Ironwood migration (zingolib parts/buckets) ----
  // Foreground-only: zingo-pc drives the schedule while the app is open. Each
  // native call throws a typed error on failure; these wrappers swallow it into
  // a null / false / [] so callers branch on data, never on an "Error:" string.

  // The immediate one-call private migration: split notes into standard
  // denominations then send every part to Ironwood. Like drainOrchardToIronwood,
  // it syncs internally, so we stop our 5s loop, run it, and resume. Long-
  // running: splitting happens in rounds, each waiting for confirmation.
  async migrateToIronwood(): Promise<{ result: FfiMigrationSummary | null; error: string }> {
    await this.clearTimers();
    try {
      const resultStr: string = await RPC.spending(() => native.migrate_to_ironwood());
      if (resultStr) {
        const resultJSON: FfiMigrationSummary = JSON.parse(resultStr);
        return { result: resultJSON, error: "" };
      }
      return { result: null, error: "Error: Internal RPC Error: migrate to ironwood" };
    } catch (error) {
      console.error(`Error migrate to ironwood: ${error}`);
      return { result: null, error: error instanceof FfiFailure ? error.message : `Error: ${error}` };
    } finally {
      // Always resume the background sync loop.
      await this.configure();
    }
  }

  // The Phase 1 split plan the user consents to. Null on any failure (e.g. no
  // migratable Orchard, or the chain not yet at NU6.3).
  static async planIronwoodMigration(): Promise<FfiPlan | null> {
    try {
      return JSON.parse(await native.plan_ironwood_migration());
    } catch (error) {
      console.error(`Error plan ironwood migration ${error}`);
      return null;
    }
  }

  // The migration's progress. Null when none is in progress or on failure.
  static async fetchMigrationStatus(): Promise<FfiStatus | null> {
    try {
      const status: FfiStatus = JSON.parse(await native.migration_status());
      return status.in_progress ? status : null;
    } catch (error) {
      console.error(`Error migration status ${error}`);
      return null;
    }
  }

  // Begin the migration with the consented plan hash. per_bucket <= 0 = default.
  //
  // Answers with the refusal rather than a boolean: a stale consent hash, an
  // inactive NU6.3 and an empty note set are different problems with different
  // remedies, and "Please try again" is the right advice for none of them.
  static async startIronwoodMigration(consentedPlanHash: string, perBucket: number): Promise<string> {
    try {
      await native.start_ironwood_migration(consentedPlanHash, perBucket);
      return "";
    } catch (error) {
      console.error(`Error start ironwood migration ${error}`);
      return userFacingError(error);
    }
  }

  // Drive ONE step of Phase 1 note-splitting. The FFI throws on failure (typed
  // error), so we catch and surface the text in `error` — the driving loop then
  // stops and offers Retry (the state is reconcilable; retry re-enters the loop).
  // `step` is null exactly when `error` is set.
  static async continueNoteSplitting(): Promise<{ step: FfiSplitStep | null; error: string }> {
    try {
      const step: FfiSplitStep = JSON.parse(await RPC.spending(() => native.continue_note_splitting()));
      return { step, error: "" };
    } catch (error) {
      console.error(`Error continue note splitting ${error}`);
      return { step: null, error: `${error}` };
    }
  }

  // Re-cadence the schedule (parts per broadcast window). Only valid between
  // consent and the first signed part; afterwards the FFI throws (CadenceFixed).
  static async rescheduleParts(perBucket: number): Promise<boolean> {
    try {
      await native.reschedule_parts(perBucket);
      return true;
    } catch (error) {
      console.error(`Error reschedule parts ${error}`);
      return false;
    }
  }

  // User-triggered "Send now": broadcast the open window's batch (plus any
  // windows missed while closed, which the engine folds in), sequencing sends
  // spacingMs apart. Returns the per-part BatchReport — unlike the automatic
  // driver this surfaces per-part failure reasons instead of leaving a rejected
  // part silently signed. Disclosed path (the correlation notice is shown at the
  // cadence choice).
  static async executeDueParts(spacingMs: number): Promise<{ report: FfiBatchReport | null; error: string }> {
    try {
      const report: FfiBatchReport = JSON.parse(await RPC.spending(() => native.execute_due_parts(spacingMs)));
      return { report, error: "" };
    } catch (error) {
      console.error(`Error execute due parts ${error}`);
      return { report: null, error: `${error}` };
    }
  }

  // Progress of the in-flight execute batch; null when none is running.
  static async executeDuePartsStatus(): Promise<{ total: number; sent: number } | null> {
    try {
      const j = JSON.parse(await native.execute_due_parts_status());
      return j.idle ? null : { total: j.total, sent: j.sent };
    } catch (error) {
      console.error(`Error execute due parts status ${error}`);
      return null;
    }
  }

  // Run on every launch: applies the safe-unattended reconciliation actions.
  // reconcile_migration throws "no migration in progress" when there is none —
  // the normal case — so gate on the status first instead of logging that as an
  // error every launch/wallet-switch.
  static async reconcileMigration(): Promise<void> {
    const status = await RPC.fetchMigrationStatus();
    if (!status) return;
    try {
      await native.reconcile_migration();
    } catch (error) {
      console.error(`Error reconcile migration ${error}`);
    }
  }

  // Send every part whose window is open now (the "Send batch" action).
  static async broadcastDueParts(): Promise<string[]> {
    try {
      return JSON.parse(await native.broadcast_due_parts()).txids ?? [];
    } catch (error) {
      console.error(`Error broadcast due parts ${error}`);
      return [];
    }
  }

  // Send parts from windows that already passed (needs user disclosure).
  static async catchUpMigration(): Promise<string[]> {
    try {
      return JSON.parse(await native.catch_up_migration()).txids ?? [];
    } catch (error) {
      console.error(`Error catch up migration ${error}`);
      return [];
    }
  }

  // Periodic driving-loop primitive: no-op without a migration; otherwise
  // refreshes part witnesses and broadcasts every part whose bucket window and
  // random target height are both reached. Called each sync cycle. This is the
  // WHOLE of Phase 2 — nothing else has to happen "when a batch's block
  // arrives"; the next sync tick's call fires the due parts.
  //
  // Logs the txids it broadcasts (so a batch send is visible) and surfaces
  // failures loudly instead of swallowing them — a silent no-op every tick and
  // a silent error every tick look identical otherwise.
  static async autoBroadcastIfDue(): Promise<void> {
    try {
      const txids: string[] = JSON.parse(await RPC.spending(() => native.auto_broadcast_if_due())).txids ?? [];
      if (txids.length > 0) {
        console.log(`[migration] auto_broadcast_if_due sent ${txids.length} part(s):`, txids);
      }
    } catch (error) {
      console.error(`Error auto broadcast if due ${error}`);
    }
  }

  // reconcile_migration returning its applied/recommended actions, for the
  // driver's diagnostics. Does not sync; offline-safe.
  static async reconcileActions(): Promise<{ action: string }[]> {
    try {
      return JSON.parse(await native.reconcile_migration()).actions ?? [];
    } catch (error) {
      console.error(`Error reconcile migration ${error}`);
      return [];
    }
  }

  // Guards against a slow drive step (proving + spaced sends can take many
  // seconds while holding the wallet lock) stacking across 5s ticks.
  static migrationDriveInFlight = false;

  // Sends, shields, swap deposits and migration batches on their way.
  static spendsInFlight = 0;

  /** Runs `spend` counted as a spend on its way. */
  static async spending<T>(spend: () => Promise<T>): Promise<T> {
    RPC.spendsInFlight++;
    try {
      return await spend();
    } finally {
      RPC.spendsInFlight--;
    }
  }

  // The foreground migration driver, run every sync cycle. It advances the
  // migration WITHOUT ever compromising the private path's privacy:
  //
  //   planned / note_splitting -> drive continue_note_splitting to completion.
  //     The migration screen also drives this, but the user may have navigated
  //     away mid-split; without this the split never finishes.
  //
  //   parts_scheduled -> auto_broadcast_if_due (on-time) + privacy-safe reconcile:
  //
  //     - auto_broadcast_if_due fires a part only when its OWN current window and
  //       random target are both reached — an on-time, uncorrelated broadcast
  //       that blends with the scheduled cadence. It never fires a past window.
  //
  //     - reconcile_migration (via reconcileActions) applies every UNATTENDED-safe
  //       fix each tick: promote confirmed, mark invalidated, mark complete, and —
  //       for missed windows — rebuild an expired part FORWARD into a fresh
  //       jittered window (schedule::place). That is the privacy-preserving
  //       recovery, broadcasting nothing correlated now.
  //
  //     - prompt_catch_up (windows that passed while closed with parts still
  //       Assigned) is deliberately NOT auto-sent: broadcasting at app-open time
  //       correlates the batch with the user's activity, which needs the ZIP 318
  //       disclosure. That is the user-triggered executeDueParts ("Send now"),
  //       never an automatic burst. The driver only logs it.
  //
  // Gated on an in-progress migration so reconcile doesn't throw NoMigration
  // (and spam) on every idle tick.
  static async driveMigration(): Promise<void> {
    if (RPC.migrationDriveInFlight) return;
    const status = await RPC.fetchMigrationStatus();
    if (!status) return;
    const phase = status.phase?.kind;

    RPC.migrationDriveInFlight = true;
    try {
      if (phase === "planned" || phase === "note_splitting") {
        const { step, error } = await RPC.continueNoteSplitting();
        console.log(`[migration] phase=${phase} split=${error ? `error: ${error}` : (step?.step ?? "?")}`);
        return;
      }

      if (phase === "parts_scheduled") {
        // On-time, uncorrelated broadcasts only.
        await RPC.autoBroadcastIfDue();
        // Apply privacy-safe unattended fixes (promote / rebuild-forward / complete).
        const actions = await RPC.reconcileActions();
        if (actions.some((a) => a.action === "prompt_catch_up")) {
          // Windows were missed while closed with parts still Assigned. We do NOT
          // send them here: broadcasting at app-open time correlates the late
          // batch with the user's activity (ZIP 318). That is the user-triggered
          // "Send now" (executeDueParts). Expired parts are already re-placed
          // forward by reconcile's Rebuild.
          console.log(
            `[migration] ${status.parts_confirmed}/${status.parts_total} confirmed — ` +
              `missed window(s) await the user's disclosed "Send now" (execute_due_parts).`,
          );
        }
      }
    } finally {
      RPC.migrationDriveInFlight = false;
    }
  }

  // Abandon the in-progress migration.
  static async cancelIronwoodMigration(): Promise<boolean> {
    try {
      await native.cancel_ironwood_migration();
      return true;
    } catch (error) {
      console.error(`Error cancel ironwood migration ${error}`);
      return false;
    }
  }

  /** Switches the fiat price to `currency`, clears the old one and asks for the new one at once. */
  setFiatCurrency(currency: FiatCode): void {
    if (currency === this.fiatCurrency) {
      return;
    }
    this.fiatCurrency = currency;
    this.fiatMissing = true;
    this.fnSetFiatPrice(currency, 0);
    if (this.fiatTimerID) {
      this.once("fiat", () => this.getFiatPrice());
    }
  }

  /** Fetches ZEC's price in the chosen currency, on mainnet and outside USD only. */
  async getFiatPrice(): Promise<void> {
    const currency = this.fiatCurrency;
    if (
      currency === "USD" ||
      this.offline() ||
      (this.currentWallet && this.currentWallet.chain_name !== ServerChainNameEnum.mainChainName)
    ) {
      return;
    }
    const outcome = await fetchFiatPrice(currency);
    if (currency === this.fiatCurrency) {
      this.fiatMissing = outcome.kind !== "fiatPrice";
      this.fnSetFiatPrice(currency, outcome.kind === "fiatPrice" ? outcome.price : 0);
    }
  }

  async getZecPrice() {
    // Skip entirely on testnet / regtest: TAZ has no USD price and the UI
    // doesn't render the value anyway (BalanceBlock only shows USD when
    // currencyName === "ZEC").
    if (this.currentWallet && this.currentWallet.chain_name !== ServerChainNameEnum.mainChainName) {
      return;
    }
    if (this.offline()) {
      return;
    }

    // The price travels only over the mixnet: with it off for the session the
    // fetch refuses and the dashboard says so.
    try {
      const resultStr: string = await native.zec_price();
      const resultJSON = JSON.parse(resultStr);
      this.fnSetZecPrice(resultJSON.current_price);
      this.lastPriceFailure = "";
    } catch (error) {
      this.fnSetZecPrice(0);
      // Once per distinct reason rather than once per cycle: the same refusal
      // repeating every five seconds is what the silence was avoiding, and it
      // is still not worth reading twelve times a minute.
      const reason = `${error}`;
      if (reason !== this.lastPriceFailure) {
        this.lastPriceFailure = reason;
        console.log(`RPC: the ZEC price fetch failed — ${reason}`);
      }
    }
  }

  // The Mixnet Mode snapshot main derives from the wallet's network status.
  // Main pushes it on every change; this pull is the fallback poll.
  static async getMixnetStatus(): Promise<RPCMixnetStatusType> {
    return (await ipcRenderer.invoke("mixnet:get-status")) as RPCMixnetStatusType;
  }

  // What main has recorded about the mixnet, for the Nym doctor.
  static async getMixnetDoctorState(): Promise<DoctorState> {
    return (await ipcRenderer.invoke("mixnet:doctor-state")) as DoctorState;
  }

  // Starts a new Nym client for the open wallet, whatever its status says.
  static async restartMixnet(): Promise<void> {
    await ipcRenderer.invoke("mixnet:restart");
  }

  // Poll the Mixnet Mode status and project it to the screen view. Runs on the
  // 5s cycle as a fallback to the main push; a failed read resolves to the
  // fail-closed unknown view rather than leaving a stale one.
  async getMixnetView(): Promise<void> {
    try {
      this.fnSetMixnetView(deriveMixnetView(await RPC.getMixnetStatus()));
    } catch {
      this.fnSetMixnetView(UNKNOWN_MIXNET_VIEW);
    }
  }

  setCurrentWallet(cw: WalletType) {
    if (cw.id !== this.currentWallet?.id) {
      this.spendableAtTip = { kind: "none" };
      this.savedBalance = undefined;
    }
    this.currentWallet = cw;
  }

  setReadOnly(readOnly: boolean) {
    this.readOnly = readOnly;
  }
}

/** Lowercase hex for an OP_RETURN payload, which the Rust side decodes back to bytes. */
function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}
