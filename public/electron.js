// Every native call runs on the libuv thread pool — Neon's `cx.task` puts it
// there — and each one blocks its thread with `RT.block_on` for the whole
// network round trip. The pool is four threads by default.
//
// This app asks for more than four at once. The five-second cycle alone fires
// eleven, and the sync poll, the wallet save and `run_sync` come on top; a
// sync holds its thread for as long as the sync takes. Past four, the rest
// queue, and the wait lands on whatever asked next.
//
// It showed as a wallet that stopped for a minute at a time and then caught
// up in a burst, and as `server health: answered in 110785ms` against a
// server answering the same call in 150ms from another process on the same
// machine at the same moment. Nothing was slow. Everything was waiting.
//
// Raising the pool from here does not work, and the line that used to try was
// removed rather than left looking like a safeguard. libuv reads
// UV_THREADPOOL_SIZE once, when it creates the pool, and that happens during
// Electron's own boot — before this file runs. Measured: sixteen concurrent
// pool calls from an Electron main script that had just assigned "16" still
// completed in four batches of four. Set in the environment before launch it
// works, but an installed .exe has no such environment.
//
// So the fix is on the other side of the boundary, and it is done:
// `spawn_promise` in native/src/lib.rs hands every endpoint to tokio's
// blocking pool instead of libuv's. Nothing here depends on the pool size any
// more.

// Hardened JavaScript for the main process, before anything else loads. The
// main process holds the wallet, and every dependency it requires (keytar,
// electron-settings, fs-extra, ...) runs with full Node access; freezing the
// language intrinsics first means none of them can patch Object, Array,
// Promise, JSON or Function.prototype for the rest. Same options as the
// renderer's public/lockdown.js. No Compartments here: that is
// @lavamoat/node, still being rewritten upstream.
require("ses");
globalThis.lockdown({
  errorTaming: "unsafe",
  consoleTaming: "unsafe",
  errorTrapping: "none",
  unhandledRejectionTrapping: "none",
  overrideTaming: "severe",
  stackFiltering: "verbose",
  evalTaming: "unsafe-eval",
});

const {
  app,
  BrowserWindow,
  Menu,
  shell,
  ipcMain,
  dialog,
  session,
  clipboard,
  net,
  powerMonitor,
  powerSaveBlocker,
  safeStorage,
  systemPreferences,
} = require("electron");
const os = require("os");
const path = require("path");
const fs = require("fs");
const settings = require("electron-settings");
const storage = require("electron-json-storage");
const { createServerRegistry } = require("./serverRegistry");
const { createJournal } = require("./mixnetDoctor");
const { isOpenablePaymentUri } = require("./paymentUri");
const { SWAP_FILE_SUFFIX, mergeSwapRecords } = require("./swapImport");
const {
  deriveRecordKey,
  deriveWalletFingerprint,
  recordsKeyFor,
  recordKeyForBucket,
  isV2,
  encryptV2,
  decryptV2,
} = require("./swapCrypto");
const { createBackgroundSlot, pickSavedAddress, swapAddressesOf } = require("./savedAddress");
const { createReleaseCheck } = require("./releaseCheck");
const { appOriginFor, isTrustedSender: isTrustedSenderFrom, guardIpcHandle } = require("./ipcSender");

const STORAGE_KEY = "wallets";
const isDev = !app.isPackaged;

const APP_ORIGIN = appOriginFor(isDev);
// Before any handler registers, so none slips past it.
guardIpcHandle(ipcMain, APP_ORIGIN);
const isTrustedSender = (event) => isTrustedSenderFrom(event, APP_ORIGIN);

// Is the main process's event loop the thing that stalls?
//
// The app goes completely silent for ~55s at a time: the sync poll, the wallet
// save and the server health probe stop and resume together, within a couple of
// hundred milliseconds of each other. They share no wallet lock, no server, and
// since the endpoints moved off `cx.task` no thread pool either — eight of them
// measured running genuinely in parallel. Things with nothing in common do not
// stop together by accident; something they all pass through is stalling.
//
// This loop is one such thing. Every native answer settles on it (Neon's
// `Channel` posts the promise's completion to the JS main thread), and every
// IPC reply leaves through it, so if it blocks, every call looks slow at once.
//
// A timer that only speaks when it is late. It is asked to run every second, so
// a longer gap means the loop could not get to it — and the gap is how long the
// loop was blocked. Silence is the healthy reading, and the one that would rule
// the main process out and send the search downstream.
const LOOP_TICK_MS = 1_000;
const LOOP_STALL_REPORT_MS = 2_000;
let lastLoopTick = Date.now();
setInterval(() => {
  const now = Date.now();
  const sinceLastTick = now - lastLoopTick;
  lastLoopTick = now;
  if (sinceLastTick < LOOP_STALL_REPORT_MS) return;

  const line = `[main-loop] blocked for ${sinceLastTick}ms`;
  console.log(line);
  // A packaged app has no terminal, and `startup.log` only collects what the
  // renderer's console emits — so on the build a user actually runs, the line
  // above reaches nobody. That is the one case this probe exists for: a stall
  // reported from a machine we cannot attach to. Written the same way the
  // wallet-dir diagnostics are, path resolved per call and failures swallowed,
  // because a probe that throws is worse than one that says nothing.
  if (isDev) return;
  try {
    require("fs").appendFileSync(
      require("path").join(app.getPath("userData"), "startup.log"),
      `${new Date().toISOString()} ${line}\n`,
    );
  } catch (_) {}
}, LOOP_TICK_MS).unref();

// The labels of the macOS application menu and of the right-click menus. The
// renderer holds the translations and sends these in the chosen language over `menu:labels`; this English copy of
// the same keys (src/i18n/menuLabels.ts) is the fallback. The last labels
// received are kept, so the next launch opens the menu in that language.
const MENU_EN = {
  quit: "&Quit",
  wallet: "&Wallet",
  "add-wallet": "&Add new Wallet",
  seed: "Wallet &Seed Phrase / Viewing Key",
  "wallet-settings": "&Wallet Settings",
  rescan: "&Rescan Wallet",
  migration: "Orchard → Ironwood &Migration",
  "delete-wallet": "&Delete Wallet",
  "pay-uri": "&Pay URI",
  shield: "S&hield",
  "sync-all": "S&ync all Wallets",
  insight: "Financial &Insight",
  settings: "&Settings",
  "open-settings": "&Settings…",
  currency: "Select &Currency",
  language: "&Language",
  nym: "&Nym Mixnet",
  "wallets-folder": "Change &Wallets Folder Location…",
  explorers: "Block &Explorers",
  security: "App &Security",
  "background-sync": "&Background Sync",
  "import-data": "&Import Data from Another Installation…",
  help: "&Help",
  about: "&About Zingo PC",
  "check-updates": "Check github.com for updates",
  "report-bug": "Report a bug…",
  services: "Services",
  hide: "Hide Zingo PC",
  "hide-others": "Hide Others",
  "show-all": "Show All",
  edit: "&Edit",
  undo: "Undo",
  redo: "Redo",
  cut: "Cut",
  copy: "Copy",
  paste: "Paste",
  "select-all": "Select All",
  window: "Window",
  minimize: "Minimize",
  close: "Close",
  "bring-all-front": "Bring All to Front",
};
const MENU_LABEL_MAX = 120;

/** The known keys of `raw` whose values are short strings; anything else is dropped. */
function cleanMenuLabels(raw) {
  const clean = {};
  if (!raw || typeof raw !== "object") return clean;
  for (const key of Object.keys(MENU_EN)) {
    const value = raw[key];
    if (typeof value === "string" && value.trim() !== "" && value.length <= MENU_LABEL_MAX) clean[key] = value;
  }
  return clean;
}

let menuLabels = { ...MENU_EN };
const L = (key) => menuLabels[key] ?? MENU_EN[key];
let menuBuilder = null;

// Shown while the open wallet has something to migrate or a migration to
// follow; the renderer says which, over `menu:migration`.
let menuMigration = false;

ipcMain.handle("menu:migration", (_e, shown) => {
  const next = shown === true;
  if (next === menuMigration) return { applied: false };
  menuMigration = next;
  if (menuBuilder) menuBuilder.buildMenu();
  return { applied: true };
});

ipcMain.handle("menu:labels", (_e, raw) => {
  const received = cleanMenuLabels(raw);
  const next = { ...MENU_EN, ...received };
  if (JSON.stringify(next) === JSON.stringify(menuLabels)) return { applied: false };
  menuLabels = next;
  settings.setSync("menuLabels", received);
  if (menuBuilder) menuBuilder.buildMenu();
  return { applied: true };
});

class MenuBuilder {
  mainWindow;

  constructor(mainWindow) {
    this.mainWindow = mainWindow;
    // Built when they open, so a change of language reaches them too.
    this.mainWindow.webContents.on("context-menu", (_e, props) => this.popupContextMenu(props));
  }

  buildMenu() {
    // Elsewhere it would be a bar inside the window repeating Settings and the sidebar.
    const mac = process.platform === "darwin";
    Menu.setApplicationMenu(mac ? Menu.buildFromTemplate(this.buildDarwinTemplate()) : null);
  }

  popupContextMenu(props) {
    const { selectionText, isEditable } = props;
    if (isEditable) {
      Menu.buildFromTemplate([
        { role: "undo", label: L("undo") },
        { role: "redo", label: L("redo") },
        { type: "separator" },
        { role: "cut", label: L("cut") },
        { role: "copy", label: L("copy") },
        { role: "paste", label: L("paste") },
        { type: "separator" },
        { role: "selectall", label: L("select-all") },
      ]).popup(this.mainWindow);
    } else if (selectionText && selectionText.trim() !== "") {
      Menu.buildFromTemplate([
        { role: "copy", label: L("copy") },
        { type: "separator" },
        { role: "selectall", label: L("select-all") },
      ]).popup(this.mainWindow);
    } else if (process.env.NODE_ENV === "development" || process.env.DEBUG_PROD === "true") {
      const { x, y } = props;

      Menu.buildFromTemplate([
        {
          label: "Inspect element",
          click: () => {
            this.mainWindow.inspectElement(x, y);
          },
        },
      ]).popup(this.mainWindow);
    }
  }

  // The Wallet, Settings and Help menus mirror Settings, so nothing lives
  // only here. No shortcuts of their own: only the system's are kept.
  walletMenu() {
    const send = (channel) => () => this.mainWindow.webContents.send(channel);
    return {
      label: L("wallet"),
      submenu: [
        { label: L("add-wallet"), click: send("addnewwallet") },
        { type: "separator" },
        { label: L("seed"), click: send("seed") },
        { label: L("wallet-settings"), click: send("settingswallet") },
        { label: L("rescan"), click: send("rescan") },
        { label: L("migration"), visible: menuMigration, click: send("migration") },
        { label: L("delete-wallet"), click: send("deletewallet") },
        { type: "separator" },
        { label: L("pay-uri"), click: send("payuri") },
        { label: L("shield"), click: send("shield") },
        { label: L("sync-all"), click: send("syncallwallets") },
        { label: L("insight"), click: send("insight") },
      ],
    };
  }

  settingsMenu() {
    const send = (channel) => () => this.mainWindow.webContents.send(channel);
    return {
      label: L("settings"),
      submenu: [
        { label: L("currency"), click: send("fiatcurrency") },
        { label: L("language"), click: send("language") },
        { label: L("nym"), click: send("mixnet-settings") },
        {
          label: L("wallets-folder"),
          visible: process.mas === true,
          click: send("change-wallet-dir"),
        },
        { type: "separator" },
        { label: L("explorers"), click: send("blockexplorer") },
        { label: L("security"), click: send("appsecurity") },
        { label: L("background-sync"), click: send("syncall-settings") },
        {
          label: L("import-data"),
          visible: process.mas === true,
          click: send("import-data"),
        },
      ],
    };
  }

  helpMenu() {
    return {
      label: L("help"),
      submenu: [
        { label: L("about"), click: () => this.mainWindow.webContents.send("about") },
        { type: "separator" },
        {
          // The App Store build updates through the App Store, and pointing at
          // another channel is what guideline 2.4.5(vii) forbids.
          label: L("check-updates"),
          visible: process.mas !== true,
          click() {
            shell.openExternal("https://github.com/zingolabs/zingo-pc/releases");
          },
        },
        {
          label: L("report-bug"),
          click() {
            shell.openExternal("https://github.com/zingolabs/zingo-pc/issues");
          },
        },
      ],
    };
  }

  buildDarwinTemplate() {
    const { mainWindow } = this;

    const subMenuAbout = {
      label: "Zingo PC",
      submenu: [
        {
          label: L("about"),
          selector: "orderFrontStandardAboutPanel:",
          click: () => {
            mainWindow.webContents.send("about");
          },
        },
        { type: "separator" },
        {
          label: L("open-settings"),
          accelerator: "Command+,",
          click: () => {
            mainWindow.webContents.send("opensettings");
          },
        },
        { type: "separator" },
        { label: L("services"), submenu: [] },
        { type: "separator" },
        {
          label: L("hide"),
          accelerator: "Command+H",
          selector: "hide:",
        },
        {
          label: L("hide-others"),
          accelerator: "Command+Alt+H",
          selector: "hideOtherApplications:",
        },
        { label: L("show-all"), selector: "unhideAllApplications:" },
        { type: "separator" },
        {
          label: L("quit"),
          accelerator: "Command+Q",
          click: () => {
            app.quit();
          },
        },
      ],
    };
    const subMenuEdit = {
      label: L("edit"),
      submenu: [
        { label: L("undo"), accelerator: "Command+Z", selector: "undo:" },
        { label: L("redo"), accelerator: "Shift+Command+Z", selector: "redo:" },
        { type: "separator" },
        { label: L("cut"), accelerator: "Command+X", selector: "cut:" },
        { label: L("copy"), accelerator: "Command+C", selector: "copy:" },
        { label: L("paste"), accelerator: "Command+V", selector: "paste:" },
        {
          label: L("select-all"),
          accelerator: "Command+A",
          selector: "selectAll:",
        },
      ],
    };
    const subMenuWindow = {
      label: L("window"),
      submenu: [
        {
          label: L("minimize"),
          accelerator: "Command+M",
          selector: "performMiniaturize:",
        },
        { label: L("close"), accelerator: "Command+W", selector: "performClose:" },
        { type: "separator" },
        { label: L("bring-all-front"), selector: "arrangeInFront:" },
      ],
    };

    return [
      subMenuAbout,
      subMenuEdit,
      this.walletMenu(),
      this.settingsMenu(),
      subMenuWindow,
      this.helpMenu(),
    ];
  }
}

async function getWallets() {
  return new Promise((resolve, reject) => {
    storage.get(STORAGE_KEY, (err, data) => {
      if (err) return reject(err);
      resolve(Array.isArray(data) ? data : []);
    });
  });
}

async function getWallet(id) {
  const wallets = await getWallets();
  return wallets.filter((w) => w.id === id);
}

async function addWallet(wallet) {
  const wallets = await getWallets();
  wallets.push(wallet);
  await saveWallets(wallets);
}

async function updateWallet(wallet) {
  const wallets = await getWallets();
  const stored = wallets.find((w) => w.id === wallet.id);
  const temp = wallets.filter((w) => w.id !== wallet.id);
  temp.push({
    ...wallet,
    addressTags: stored?.addressTags,
    savedBalance: stored?.savedBalance,
    order: stored?.order,
    savedAddress: stored?.savedAddress,
  });
  await saveWallets(temp);
}

// The tags of a wallet, written apart from the rest of its record: the screens
// update a wallet from the copy they hold, which may predate its tags.
async function setAddressTags(id, tags) {
  const wallets = await getWallets();
  const stored = wallets.find((w) => w.id === id);
  if (!stored) throw new Error(`no wallet ${id}`);
  await saveWallets(wallets.map((w) => (w.id === id ? { ...w, addressTags: tags } : w)));
  return tags;
}

// The last total the open wallet read, for the wallet list to show while the
// wallet is closed. Written apart from the record, as the tags are.
async function setSavedBalance(id, balance) {
  const wallets = await getWallets();
  if (!wallets.some((w) => w.id === id)) return;
  await saveWallets(wallets.map((w) => (w.id === id ? { ...w, savedBalance: balance } : w)));
}

// The order the user gave the wallets of one network, written apart from the
// records as the tags are: each id takes its place in `ids`.
async function setWalletOrder(ids) {
  if (!Array.isArray(ids)) throw new Error("wallet order is not a list");
  const wallets = await getWallets();
  await saveWallets(wallets.map((w) => (ids.includes(w.id) ? { ...w, order: ids.indexOf(w.id) } : w)));
}

// The address the recipient picker offers for this wallet while another one is
// open (public/savedAddress.js), written apart from the record as the tags are.
async function setSavedAddress(id, address) {
  const wallets = await getWallets();
  const stored = wallets.find((w) => w.id === id);
  if (!stored || stored.savedAddress === address) return false;
  await saveWallets(wallets.map((w) => (w.id === id ? { ...w, savedAddress: address } : w)));
  return true;
}

async function removeWallet(id) {
  const wallets = await getWallets();
  const filtered = wallets.filter((w) => w.id !== id);
  await saveWallets(filtered);
}

// Writing the wallet list finishes with a rename: the store writes a temporary
// file and moves it over the real one, so a crash mid-write cannot leave a
// half-written list. On Windows that move fails with EPERM whenever anything
// holds the destination for an instant — Defender reading a file that just
// changed, the search indexer, a folder-syncing client, another copy of the app.
// It clears on its own in tens of milliseconds, and the writer underneath makes
// exactly one attempt (write-file-atomic 2.4.3), so a moment's contention
// surfaced as a hard failure.
//
// The app could not recover from it either: the report that prompted this was a
// user whose server had stopped answering, and whose attempt to pick another one
// died here — the save is what the change of server needed, so being unable to
// save left them unable to fix the thing that was wrong.
//
// Half a second of patience, spent only on the codes that mean "busy right now".
// Anything else is a real fault and raised immediately: a full disk or a
// read-only file will not be fixed by asking again.
const WRITE_RETRY_DELAYS_MS = [30, 80, 150, 250];
const BUSY_CODES = new Set(["EPERM", "EBUSY", "EACCES"]);

async function withWriteRetries(what, attempt) {
  for (let tries = 0; ; tries += 1) {
    try {
      return await attempt();
    } catch (error) {
      const code = error && error.code;
      if (!BUSY_CODES.has(code)) throw error;
      const wait = WRITE_RETRY_DELAYS_MS[tries];
      if (wait === undefined) {
        // Said in the terms the user can act on. The code alone names an
        // operating-system rule, not the thing holding the file.
        throw new Error(
          `${what} could not be saved: Windows would not replace the file (${code}). ` +
            "Something is holding it open — antivirus, a folder-syncing client, or another " +
            "copy of Zingo PC still running. Close any other Zingo PC window and try again.",
        );
      }
      console.log(`[storage] ${what}: ${code}, retrying in ${wait}ms`);
      await new Promise((resolve) => setTimeout(resolve, wait));
    }
  }
}

async function clearWallets() {
  return withWriteRetries(
    "The wallet list",
    () =>
      new Promise((resolve, reject) => {
        storage.remove(STORAGE_KEY, (err) => (err ? reject(err) : resolve()));
      }),
  );
}

async function saveWallets(wallets) {
  return withWriteRetries(
    "The wallet list",
    () =>
      new Promise((resolve, reject) => {
        storage.set(STORAGE_KEY, wallets, (err) => (err ? reject(err) : resolve()));
      }),
  );
}

// IPC close-state lives at module level so it survives across createWindow calls on macOS
let waitingForClose = false;
let proceedToClose = false;

// zcash: URI received before the renderer is ready (cold start or wallet not yet loaded)
let pendingZcashUri = null;

// Last sourceDir confirmed by the user through the system "Open" dialog in
// import:scan. import:apply rejects any sourceDir that doesn't exactly match —
// the renderer must not be able to fabricate this path. Resolved to canonical
// form so the comparison is path-separator and "."/".." agnostic.
let _lastScanSourceDir = null;

function handleZcashUri(uri) {
  if (!uri || !uri.startsWith("zcash:")) return;
  const win = BrowserWindow.getAllWindows()[0];
  if (win) {
    win.webContents.send("payuri", uri);
  } else {
    pendingZcashUri = uri;
  }
}

// Electron 37+ (Chromium 137+) initialises CoreLocation in every process when running
// under MAS sandbox. The sandbox denies com.apple.locationd.desktop.registration,
// causing startup hangs of varying lengths across processes:
//   - main thread deadlock  → fixed by NetworkServiceInProcess (moves Network Service
//     out of the main process so CL is no longer initialised on the main thread)
//   - ~91 s renderer delay  → fixed by disable-geolocation (prevents CL in renderer)
//   - ~57 s renderer delay  → fixed by NetworkLocationProvider (prevents CL in the
//     separate Network Service process, which was still timing out and blocking the
//     renderer's Mojo IPC connection to it)
//   - ~10 s remaining delay → fixed by com.apple.security.personal-information.location
//     entitlement (v128): allows CL to connect to locationd immediately instead of
//     waiting for the 10 s registration timeout.
//   DO NOT add "Geolocation" to disable-features — it forces CL to initialise
//   synchronously on the main thread (dispatch_once deadlock, v126 lesson).
//   DO NOT use show:false+ready-to-show — macOS state restoration bypasses it and
//   shows the window before the renderer is ready, breaking the React render pipeline
//   (v126/v127 lesson).
// Zingo PC does not use location services, so all three flags can be safely disabled.
if (process.platform === "darwin") {
  app.commandLine.appendSwitch("disable-features", "NetworkServiceInProcess,NetworkLocationProvider");
  app.commandLine.appendSwitch("disable-geolocation");
}

// On Linux, detect kernel-level user namespace restrictions (Ubuntu 22.04+, Debian 11+)
// and disable Chromium's process sandbox when they are in place. Without this the app
// shows a blank blue screen on affected distros (issues #206, #266).
// Note: Ubuntu 24.04 uses AppArmor instead of this sysctl — the .deb postinstall
// fixes that case via chrome-sandbox SUID. AppImage users on 24.04 may still need
// to run with --no-sandbox manually if AppArmor blocks user namespaces.
let sandboxDisabled = false;
if (process.platform === "linux") {
  try {
    const val = fs.readFileSync("/proc/sys/kernel/unprivileged_userns_clone", "utf8").trim();
    if (val === "0") {
      app.commandLine.appendSwitch("no-sandbox");
      sandboxDisabled = true;
    }
  } catch {
    /* sysctl not present — sandbox should work */
  }
}

// Mac/MAS only: the OS routes zcash: links here whether the app is open or closed.
// Must be registered before app.whenReady() to catch cold-start links.
// On Windows/Linux, URIs arrive via second-instance argv — open-url is not fired there.
if (process.platform === "darwin") {
  app.on("open-url", (event, url) => {
    event.preventDefault();
    handleZcashUri(url);
  });
}

// Enforce single instance across all platforms.
// On macOS, the OS usually focuses the existing instance via Launch Services,
// but two copies of the app at different paths (e.g. DMG + MAS) can both run
// and end up sharing native/GPU resources — which has caused shutdown crashes
// in the InProc GPU thread (rust_png / fontations).
// Windows/Linux also use this to receive zcash: URIs from second-instance argv.
{
  const gotLock = app.requestSingleInstanceLock();
  if (!gotLock) {
    // Exit immediately — app.quit() is graceful and can briefly show a white
    // window before the process terminates, which is visible to the user.
    app.exit(0);
  } else {
    app.on("second-instance", (_event, argv) => {
      const uri = argv.find((a) => a.startsWith("zcash:"));
      if (uri) handleZcashUri(uri);
      const win = BrowserWindow.getAllWindows()[0];
      if (win) {
        if (win.isMinimized()) win.restore();
        win.focus();
      }
    });
  }
}

// Register all IPC handlers once — calling ipcMain.handle twice for the same channel throws

// Race a platform probe against a timeout so a hung native call (e.g. Windows
// Hello on a system where the consent dialog never surfaces) doesn't block the
// renderer forever and leave it on a screen with no way out.
const withAuthTimeout = (probe, fallback = "not_supported", ms = 3000) =>
  Promise.race([
    Promise.resolve().then(() => probe()),
    new Promise((resolve) => setTimeout(() => resolve(fallback), ms)),
  ]).catch(() => fallback);

// Availability probes are non-interactive, so seconds are plenty. Verification
// waits on a person presenting a face, finger or PIN, so it gets a minute — long
// enough not to cut a real user off, short enough to end rather than hang.
const AUTH_PROBE_TIMEOUT_MS = 3000;
const AUTH_VERIFY_TIMEOUT_MS = 60000;

ipcMain.handle("auth:check", async () => {
  const withTimeout = withAuthTimeout;

  if (process.platform === "win32") {
    return withTimeout(() => getNative().checkWindowsHello());
  } else if (process.platform === "darwin") {
    return withTimeout(() => getNative().checkMacAuth());
  } else if (process.platform === "linux") {
    return withTimeout(
      () =>
        new Promise((resolve) => {
          const { execFile } = require("child_process");
          // polkit 0.105 (Linux Mint / Ubuntu) exits with code 1 even when the
          // action exists, so check stdout instead of the exit code.
          execFile("pkaction", ["--action-id", "co.zingo.pc.authenticate"], (_err, stdout) => {
            resolve(stdout && stdout.includes("co.zingo.pc.authenticate") ? "available" : "not_installed_linux");
          });
        }),
      "not_installed_linux",
    );
  }
  return "not_supported";
});

// Held while the renderer syncs every wallet in turn. A run can take hours,
// and a machine that suspends under it drops the server connection and leaves
// the app locked on a wallet that is going nowhere. The display may still
// sleep: only the work has to keep going.
let keepAwakeId = null;
ipcMain.handle("power:keep-awake", (_e, on) => {
  if (on && keepAwakeId === null) {
    keepAwakeId = powerSaveBlocker.start("prevent-app-suspension");
  } else if (!on && keepAwakeId !== null) {
    powerSaveBlocker.stop(keepAwakeId);
    keepAwakeId = null;
  }
  return keepAwakeId !== null;
});

/** The OS prompt (Hello, Touch ID, polkit), or `available: false` when this install has none. */
const UNAVAILABLE = { available: false, success: false };
async function verifyDeviceUser(reason) {
  // Both calls are timed out for the same reason auth:check is: a native probe
  // or prompt that never returns used to strand the caller. The lock screen sat
  // on "Authenticating..." with the window already blurred, and no way forward.
  if (process.platform === "win32") {
    const win = BrowserWindow.getAllWindows()[0] ?? null;
    try {
      const native = getNative();
      const availability = await withAuthTimeout(
        () => native.checkWindowsHello(),
        "not_supported",
        AUTH_PROBE_TIMEOUT_MS,
      );
      if (availability !== "available") return UNAVAILABLE;
      if (win) win.blur();
      const result = await withAuthTimeout(
        () => native.verifyWindowsUser(String(reason)),
        { success: false },
        AUTH_VERIFY_TIMEOUT_MS,
      );
      if (win) win.focus();
      return { available: true, success: !!result?.success };
    } catch {
      if (win) win.focus();
      return { available: true, success: false };
    }
  } else if (process.platform === "darwin") {
    try {
      const native = getNative();
      const availability = await withAuthTimeout(() => native.checkMacAuth(), "not_supported", AUTH_PROBE_TIMEOUT_MS);
      if (availability !== "available") return UNAVAILABLE;
      const result = await withAuthTimeout(
        () => native.verifyMacUser(String(reason)),
        { success: false },
        AUTH_VERIFY_TIMEOUT_MS,
      );
      return { available: true, success: !!result?.success };
    } catch {
      return { available: true, success: false };
    }
  } else if (process.platform === "linux") {
    return new Promise((resolve) => {
      const { execFile } = require("child_process");
      // Probe the polkit action first; if it's not registered (dev mode,
      // AppImage, missing .deb post-install) skip verification rather than
      // failing the entire send flow.
      execFile("pkaction", ["--action-id", "co.zingo.pc.authenticate"], (_err, stdout) => {
        const available = stdout && stdout.includes("co.zingo.pc.authenticate");
        if (!available) {
          resolve(UNAVAILABLE);
          return;
        }
        execFile(
          "pkcheck",
          ["--action-id", "co.zingo.pc.authenticate", "--process", String(process.pid), "--allow-user-interaction"],
          (err) => resolve({ available: true, success: !err }),
        );
      });
    });
  }
  return UNAVAILABLE;
}

// Universal rule: when device authentication is NOT available on the current
// platform / install (no Touch ID enrolled, Windows Hello not set up, polkit
// action not registered for AppImage / dev runs, etc.) we silently succeed.
// Otherwise the user gets a "Send" button that does nothing — surprising and
// hard to debug. Security-wise we already require an explicit opt-in for the
// feature: `requireDeviceAuth` defaults to true, but the renderer also gates
// the LOCK screen on auth:check === "available", so disabling here keeps the
// two callers consistent. secrets:reveal does not follow this rule.
ipcMain.handle("auth:verify", async (_e, reason) => {
  const result = await verifyDeviceUser(reason);
  return { success: result.available ? result.success : true };
});

/**
 * The only way the renderer gets the seed or the viewing key. A person has to
 * say yes first, always, whatever requireDeviceAuth says: the OS prompt when
 * this install has one, otherwise a native dialog the renderer cannot answer.
 */
let revealInFlight = false;
/** The OS prompt, or a native dialog (Cancel by default) when this install has none. */
async function confirmPresence(reason, { message, detail, button }) {
  const auth = await verifyDeviceUser(reason);
  if (auth.available) return auth.success;
  const win = BrowserWindow.getAllWindows()[0];
  const options = {
    type: "warning",
    buttons: ["Cancel", button],
    defaultId: 0,
    cancelId: 0,
    noLink: true,
    title: "Zingo PC",
    message,
    detail,
  };
  const { response } = win ? await dialog.showMessageBox(win, options) : await dialog.showMessageBox(options);
  return response === 1;
}
const confirmReveal = () =>
  confirmPresence("Show seed phrase / viewing key", {
    message: "Show the seed phrase and viewing key of this wallet?",
    detail: "Anyone who sees the seed phrase can spend your funds.",
    button: "Show",
  });
ipcMain.handle("secrets:reveal", async (_e, withSeed) => {
  if (revealInFlight) throw new Error("A reveal is already waiting for confirmation.");
  revealInFlight = true;
  try {
    if (!(await confirmReveal())) return { revealed: false };
    const native = requireNative("get_ufvk");
    const ufvkRaw = await native.get_ufvk();
    const seedRaw = withSeed === true ? await requireNative("get_seed").get_seed() : "";
    return {
      revealed: true,
      seed: seedRaw ? (JSON.parse(seedRaw).seed_phrase ?? "") : "",
      ufvk: ufvkRaw ? (JSON.parse(ufvkRaw).ufvk ?? "") : "",
    };
  } finally {
    revealInFlight = false;
  }
});

// ── Keychain-backed requireDeviceAuth ─────────────────────────────────────
// Missing or deleted entry is treated as true (auth required by default).
// Only an explicit "false" stored by the user disables the feature.
const KEYTAR_SERVICE = "Zingo PC";
const KEYTAR_ACCOUNT = "requireDeviceAuth";

// In-process cache of the value so we only hit Keychain ONCE per session.
// Repeated accesses (loadSettings is called several times across pages) used
// to make macOS prompt for the Keychain password intermittently — especially
// across TestFlight builds whose signature differs slightly run-to-run.
// Updated by setRequireAuth so the cache and Keychain stay in sync.
let _requireAuthCache = null; // null = not loaded yet, true/false = loaded

async function getRequireAuth() {
  if (_requireAuthCache !== null) return _requireAuthCache;
  try {
    const keytar = require("keytar");
    const value = await keytar.getPassword(KEYTAR_SERVICE, KEYTAR_ACCOUNT);
    _requireAuthCache = value === null ? true : value === "true";
  } catch {
    // libsecret unavailable (Linux AppImage, etc.) → fall back to settings.json, default true
    // Anything but an explicit false keeps it on.
    _requireAuthCache = settings.getSync("all.requireDeviceAuth") !== false;
  }
  return _requireAuthCache;
}

async function setRequireAuth(value) {
  try {
    const keytar = require("keytar");
    await keytar.setPassword(KEYTAR_SERVICE, KEYTAR_ACCOUNT, value ? "true" : "false");
    settings.unsetSync("all.requireDeviceAuth");
  } catch {
    settings.setSync("all.requireDeviceAuth", value);
  }
  _requireAuthCache = value;
}

// shell.openExternal and clipboard.writeText are not available in sandboxed preload —
// route them through IPC so the main process performs the action.
ipcMain.handle("shell:openExternal", (_e, url) => {
  if (typeof url === "string" && url.startsWith("https://")) {
    return shell.openExternal(url);
  }
});

// A swap deposit's payment link, handed to whichever wallet the OS has for
// its scheme. Only the shapes the deposit QR builds get through (see
// paymentUri.js); the answer says whether anything opened it, so the screen
// can say so rather than leave a button that did nothing.
ipcMain.handle("shell:openPaymentUri", async (_e, uri) => {
  if (!isOpenablePaymentUri(uri)) return { ok: false, reason: "refused" };
  try {
    await shell.openExternal(uri);
    return { ok: true };
  } catch {
    return { ok: false, reason: "no-handler" };
  }
});

// Whether the OS lets this app use the camera, asking the user the first time.
// Only macOS keeps a per-app camera permission the app can ask for; on
// Windows and Linux the answer comes from getUserMedia itself, so this says
// yes and lets that report a refusal.
ipcMain.handle("camera:request-access", async () => {
  if (process.platform !== "darwin") return true;
  const status = systemPreferences.getMediaAccessStatus("camera");
  if (status === "granted") return true;
  if (status === "not-determined") return systemPreferences.askForMediaAccess("camera");
  return false;
});

ipcMain.handle("clipboard:writeText", async (_e, text) => {
  if (typeof text === "string") {
    await clipboard.writeText(text);
  }
});

// Live lightwalletd registry — the transport and cache live in serverRegistry.js
// so they can be tested without Electron; see the reasoning in that file.
// --- Requests over Nym ------------------------------------------------------
// The app's own requests leave through a fresh Nym exit of the open wallet's
// client, so no host sees this device's IP. With no wallet open there is no
// Nym client, and the request is refused rather than sent over clearnet.
// Only GET and POST with a content type: zingolib sends no other header and
// returns only the status and the body (SwapKit waits on zingolib #3481).
const NYM_MAX_BODY = 4 * 1024 * 1024;

/** @returns {Promise<{ status: number, ok: boolean, bytes: Buffer, text: () => string }>} */
async function nymFetch(url, { method = "GET", body, contentType = "application/json", timeoutMs, maxBody = NYM_MAX_BODY }) {
  const native = requireNative(method === "POST" ? "nym_http_post" : "nym_http_get");
  const answer =
    method === "POST"
      ? await native.nym_http_post(url, body ?? "", contentType, timeoutMs, maxBody)
      : await native.nym_http_get(url, timeoutMs, maxBody);
  const { status, body: b64 } = JSON.parse(answer);
  const bytes = Buffer.from(b64, "base64");
  return { status, ok: status >= 200 && status < 300, bytes, text: () => bytes.toString("utf8") };
}

// Hosh's list, only ever over Nym: before a wallet opens the renderer's static
// list applies (and a list fetched earlier over Nym, from the cache).
const SERVER_LIST_NYM_TIMEOUT_MS = 45000;
const serverRegistry = createServerRegistry({
  fetchImpl: async (url) => {
    const response = await nymFetch(url, { timeoutMs: SERVER_LIST_NYM_TIMEOUT_MS });
    return { ok: response.ok, status: response.status, json: async () => JSON.parse(response.text()) };
  },
  store: {
    get: (key) => settings.getSync(key),
    set: (key, value) => settings.setSync(key, value),
  },
});

ipcMain.handle("servers:fetchList", async (_e, chain, options) => {
  const servers = options?.cachedOnly ? serverRegistry.cached(chain) : await serverRegistry.load(chain);
  return servers ? { ok: true, servers } : { ok: false };
});

// Zcash Names Service (ZNS) resolver, over Nym.
// Lives in the main process for three reasons that all apply on every platform:
//   1. The renderer's CSP `connect-src 'self'` blocks fetch() to external hosts.
//   2. CORS from a file:// origin breaks cross-origin requests.
//   3. MAS / Flatpak sandboxes grant network access at the app level — main is
//      the natural place to consume it.
// The SDK auto-handles endpoint selection and the ZIP-321 protocol details.
// Clients are cached per chain so we don't reconstruct on every keystroke.
const ZNS_RESOLVE_TIMEOUT_MS = 45000;
// Every page of a name's history, each one a request over Nym.
const ZNS_HISTORY_TIMEOUT_MS = 90000;
const znsClients = new Map();
function getZnsClient(chain) {
  if (znsClients.has(chain)) return znsClients.get(chain);
  const network = chain === "main" ? "mainnet" : chain === "test" ? "testnet" : null;
  if (!network) return null;
  const { ZNS } = require("zcashname-sdk");
  const client = new ZNS({ network });
  // Every SDK call goes through rpc(): over Nym, never clearnet. The SDK
  // verifies each record's signature and Merkle proof, so an exit cannot forge one.
  client.rpc = async (method, params = {}) => {
    const id = ++client.rpcId;
    const response = await nymFetch(client.url, {
      method: "POST",
      body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
      timeoutMs: ZNS_RESOLVE_TIMEOUT_MS,
    });
    if (!response.ok) throw new Error(`ZNS HTTP ${response.status}`);
    const json = JSON.parse(response.text());
    if (json.error) throw new Error(`ZNS RPC error ${json.error.code}: ${json.error.message}`);
    return json.result;
  };
  znsClients.set(chain, client);
  return client;
}

ipcMain.handle("zns:resolve", async (_e, name, chain) => {
  if (typeof name !== "string" || !/^[a-z0-9]{1,62}$/.test(name)) {
    return { ok: false, reason: "invalid-name" };
  }
  const client = getZnsClient(chain);
  if (!client) return { ok: false, reason: "unsupported-chain" };
  // The SDK's fetch takes no abort signal: the deadline stops the wait, not the request.
  let timer;
  try {
    const reg = await Promise.race([
      client.resolveName(name),
      new Promise((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error("ZNS resolve timed out")), ZNS_RESOLVE_TIMEOUT_MS);
      }),
    ]);
    if (!reg || typeof reg.address !== "string") return { ok: false, reason: "not-found" };
    // How the name came to point here. The renderer reads it (toZnsAction):
    // the new mint spells it "claim", the old indexer "CLAIM".
    const action = typeof reg.lastAction === "string" ? reg.lastAction : undefined;
    return { ok: true, address: reg.address, action };
  } catch {
    return { ok: false, reason: "network" };
  } finally {
    clearTimeout(timer);
  }
});

// The history of one name, asked only when the name moved, to tell an update
// by its owner from a new owner. The SDK types the address as `ua`; the new
// mint's indexer sends `address`.
const ZNS_EVENTS_PAGE = 100;
const ZNS_EVENTS_PAGES = 10;
ipcMain.handle("zns:events", async (_e, name, chain) => {
  if (typeof name !== "string" || !/^[a-z0-9]{1,62}$/.test(name)) return { ok: false };
  const client = getZnsClient(chain);
  if (!client) return { ok: false };
  let timer;
  const read = async () => {
    const events = [];
    for (let page = 0; page < ZNS_EVENTS_PAGES; page++) {
      const { events: batch, total } = await client.events({
        name,
        limit: ZNS_EVENTS_PAGE,
        offset: page * ZNS_EVENTS_PAGE,
      });
      if (!Array.isArray(batch)) return null;
      events.push(...batch);
      if (batch.length < ZNS_EVENTS_PAGE || events.length >= total) return events;
    }
    return null;
  };
  try {
    const events = await Promise.race([
      read(),
      new Promise((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error("ZNS events timed out")), ZNS_HISTORY_TIMEOUT_MS);
      }),
    ]);
    if (!events) return { ok: false };
    return {
      ok: true,
      events: events
        .filter((event) => event && event.name === name)
        .map((event) => ({
          action: event.action,
          address: typeof event.ua === "string" ? event.ua : event.address,
          height: event.height,
          index: event.actionIndex,
        })),
    };
  } catch {
    return { ok: false };
  } finally {
    clearTimeout(timer);
  }
});

ipcMain.handle("loadSettings", async () => {
  const all = settings.getSync("all");
  const requireDeviceAuth = await getRequireAuth();
  return { ...(all ?? {}), requireDeviceAuth };
});
/**
 * Turning device authentication off is asked here, like a spend: otherwise
 * the renderer could switch it off and then sign without being asked.
 * Turning it on asks nothing.
 */
ipcMain.handle("saveSettings", async (_e, kv) => {
  if (typeof kv?.key !== "string" || kv.key.length === 0) throw new Error("saveSettings: missing key");
  if (kv.key === "requireDeviceAuth") {
    const value = !!kv.value;
    if (!value && (await getRequireAuth())) {
      const confirmed = await confirmPresence("Turn off device authentication", {
        message: "Turn off device authentication?",
        detail: "Sending funds and showing the seed phrase will no longer ask for it.",
        button: "Turn off",
      });
      if (!confirmed) return { saved: false };
    }
    await setRequireAuth(value);
  } else if (kv.key.startsWith("requireDeviceAuth")) {
    throw new Error(`saveSettings: refusing key ${kv.key}`);
  } else {
    settings.setSync(`all.${kv.key}`, kv.value);
  }
  return { saved: true };
});

// Save a PNG via the user-selected save dialog. The renderer used to do this
// with an `<a download>` link, which required `files.downloads.read-write`.
// Apple flagged that entitlement as unused (2.4.5(i)) because we can achieve
// the same UX through the standard save panel — which only needs the
// `files.user-selected.read-write` entitlement we already have.
ipcMain.handle("save-png", async (_e, { dataUrl, suggestedName }) => {
  const mainWindow = BrowserWindow.getAllWindows()[0] ?? null;
  const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
    title: "Save QR code",
    defaultPath: suggestedName,
    filters: [{ name: "PNG image", extensions: ["png"] }],
  });
  if (canceled || !filePath) return { ok: false, reason: "cancelled" };
  try {
    const base64 = String(dataUrl).replace(/^data:image\/[a-z+-]+;base64,/, "");
    fs.writeFileSync(filePath, Buffer.from(base64, "base64"));
    return { ok: true, filePath };
  } catch (e) {
    return { ok: false, reason: String(e) };
  }
});
ipcMain.handle("wallets:all", async () => getWallets());
ipcMain.handle("wallets:get", async (_e, id) => getWallet(id));
ipcMain.handle("wallets:add", async (_e, wallet) => addWallet(wallet));
ipcMain.handle("wallets:update", async (_e, wallet) => updateWallet(wallet));
ipcMain.handle("wallets:setAddressTags", async (_e, id, tags) => setAddressTags(id, tags));
ipcMain.handle("wallets:setSavedBalance", async (_e, id, balance) => setSavedBalance(id, balance));
ipcMain.handle("wallets:setOrder", async (_e, ids) => setWalletOrder(ids));
ipcMain.handle("wallets:remove", async (_e, id) => removeWallet(id));
ipcMain.handle("wallets:clear", async () => clearWallets());
ipcMain.handle("get-app-data-path", () => app.getPath("appData"));

// The swap layer's HTTP, performed here for the same three reasons the ZNS
// resolver and the server registry are: the renderer's CSP forbids `connect-src`
// to external hosts, CORS blocks a file:// origin in the packaged app, and
// sandboxed builds grant network access at the app level.
//
// The host allowlist is what keeps this from being an open proxy. Without it a
// renderer could ask main to fetch anything, which would undo the CSP rather
// than work within it. Hosts are compared exactly, so a lookalike domain does
// not pass on a prefix.
//
// Maya and THORChain reads go over Nym. SwapKit still goes over clearnet, so a
// quote or a commit reaches the provider with none of the cover a send has; see
// docs/swap-privacy.md before changing how this request travels.
const SWAP_HTTP_HOSTS = new Set([
  "api.swapkit.dev",
  "midgard.mayachain.info",
  // THORChain's Midgard (`MidgardClient`).
  "gateway.liquify.com",
  // Maya's shielded memo config for ZEC deposits (`mayaShieldedMemo`).
  "mayanode.mayachain.info",
]);
const SWAP_HTTP_MAX_TIMEOUT_MS = 30000;
// Read-only GETs that carry no key: these go over Nym. SwapKit does not, until
// zingolib can send its x-api-key header and return Retry-After (#3481).
const SWAP_NYM_HOSTS = new Set(["midgard.mayachain.info", "gateway.liquify.com", "mayanode.mayachain.info"]);
const SWAP_NYM_TIMEOUT_MS = 60000;

// Electron's `net.fetch` rather than Node's: it goes through Chromium's network
// stack, so it takes the system proxy and the system certificate store, as the
// browser does. Node's fetch takes neither, and timed out on networks that
// reach SwapKit only through a proxy.

/**
 * A failed request as one line the renderer can show. IPC carries only an
 * error's message, so the cause (where Node and Chromium put the network
 * reason, `UND_ERR_CONNECT_TIMEOUT`, `ERR_PROXY_CONNECTION_FAILED`…) goes into
 * it; our own deadline is said as that.
 */
function fetchFailure(error, timedOut, deadlineMs) {
  if (timedOut) return new Error(`no answer within ${Math.round(deadlineMs / 1000)} s`);
  const cause = error?.cause;
  const detail = cause ? (cause.code ?? cause.message) : undefined;
  const message = error?.message ?? String(error);
  return new Error(detail && !message.includes(detail) ? `${message} (${detail})` : message);
}

ipcMain.handle("swapHttp:request", async (_e, request) => {
  const { url, method, headers, body, timeoutMs } = request ?? {};

  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error(`swapHttp: unparseable url`);
  }
  if (parsed.protocol !== "https:" || !SWAP_HTTP_HOSTS.has(parsed.hostname)) {
    throw new Error(`swapHttp: refusing ${parsed.protocol}//${parsed.hostname}`);
  }

  if (SWAP_NYM_HOSTS.has(parsed.hostname)) {
    if (method === "POST") throw new Error(`swapHttp: ${parsed.hostname} takes no POST`);
    try {
      const response = await nymFetch(url, { timeoutMs: SWAP_NYM_TIMEOUT_MS });
      return { ok: response.ok, status: response.status, text: response.text(), retryAfter: null };
    } catch (error) {
      throw fetchFailure(error, false, SWAP_NYM_TIMEOUT_MS);
    }
  }

  // The renderer aborts with an AbortController it cannot send across IPC, so
  // the deadline is applied here instead. Capped so a caller cannot pin a
  // socket open indefinitely.
  const controller = new AbortController();
  const deadline = Math.min(Number(timeoutMs) || SWAP_HTTP_MAX_TIMEOUT_MS, SWAP_HTTP_MAX_TIMEOUT_MS);
  const timer = setTimeout(() => controller.abort(), deadline);
  try {
    const response = await net.fetch(url, {
      method: method === "POST" ? "POST" : "GET",
      signal: controller.signal,
      headers: headers ?? {},
      ...(body !== undefined && body !== null && { body }),
    });
    const text = await response.text();
    if (response.ok) rememberLogoHosts(parsed, text);
    // `Retry-After` is the one header the swap layer reads: how long SwapKit
    // asks to be left alone after turning the app's key away for its quota.
    return { ok: response.ok, status: response.status, text, retryAfter: response.headers.get("retry-after") };
  } catch (error) {
    throw fetchFailure(error, controller.signal.aborted, deadline);
  } finally {
    clearTimeout(timer);
  }
});

// ZEC prices in currencies other than USD, from CoinGecko and Coinbase over
// Nym (zingolib fetches only the USD price). Exact hosts, GET only, for the same
// reasons as the swap layer above.
const FIAT_HTTP_HOSTS = new Set(["api.coingecko.com", "api.coinbase.com"]);
const FIAT_HTTP_TIMEOUT_MS = 60000;

ipcMain.handle("fiat:fetch", async (_e, url) => {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error("fiat: unparseable url");
  }
  if (parsed.protocol !== "https:" || !FIAT_HTTP_HOSTS.has(parsed.hostname)) {
    throw new Error(`fiat: refusing ${parsed.protocol}//${parsed.hostname}`);
  }
  try {
    const response = await nymFetch(url, { timeoutMs: FIAT_HTTP_TIMEOUT_MS });
    return { status: response.status, body: response.text() };
  } catch (error) {
    throw fetchFailure(error, false, FIAT_HTTP_TIMEOUT_MS);
  }
});

// The new-version notice: the newest release on GitHub, over Nym. Builds a
// store updates (Mac App Store, Flatpak) never ask, nor does a user who
// turned the notice off.
const RELEASE_FEED_TIMEOUT_MS = 60000;
const RELEASE_FEED_MAX_BYTES = 1024 * 1024;
const releaseCheck = createReleaseCheck({
  fetchText: async (url) => {
    const response = await nymFetch(url, { timeoutMs: RELEASE_FEED_TIMEOUT_MS, maxBody: RELEASE_FEED_MAX_BYTES });
    if (!response.ok) throw new Error(`releases feed HTTP ${response.status}`);
    return response.text();
  },
  store: {
    get: (key) => settings.getSync(key),
    set: (key, value) => settings.setSync(key, value),
  },
});

ipcMain.handle("updates:latest", async () => {
  if (process.mas === true || process.env.FLATPAK_ID || settings.getSync("all.updates_notify") === false) return null;
  try {
    return await releaseCheck.latest();
  } catch (error) {
    console.log(`releases feed: ${error?.message ?? error}`);
    return null;
  }
});

// Hosts SwapKit named as logo sources in its own catalog, which is the only
// authority on them: `logoURI` arrives inside the `/tokens` response, so an
// allowlist written here would be a guess that breaks when the CDN moves.
// Harvesting the answer as it passes through gives `swapLogo:get` a list that
// maintains itself and that the renderer cannot widen.
const swapLogoHosts = new Set();

// Read with a pattern rather than JSON.parse: the shape of a catalog entry has
// drifted across SwapKit revisions often enough that the executors carry
// fallback chains for it, while the field name has not moved. This also skips
// a second parse of a megabyte the renderer is about to parse anyway.
const LOGO_URI_PATTERN = /"logoURI"\s*:\s*"(https:\/\/[^"]+)"/g;

function rememberLogoHosts(parsedUrl, text) {
  if (!parsedUrl.pathname.startsWith("/tokens")) return;
  for (const [, logoUrl] of text.matchAll(LOGO_URI_PATTERN)) {
    try {
      swapLogoHosts.add(new URL(logoUrl).hostname);
    } catch {
      // A malformed entry names no host to allow. The token still lists; its
      // logo falls back to the letter avatar.
    }
  }
}

// Swap records persist encrypted at rest, matching what the mobile wallet gets
// from react-native-encrypted-storage: safeStorage derives its key from the OS
// keychain (DPAPI on Windows, Keychain on macOS, libsecret on Linux), so the
// file is unreadable outside the user's session. One file per key, so a corrupt
// entry cannot take the others down with it.
//
// Keys arrive from the renderer and become filenames, so anything outside the
// namespace SwapStore builds is refused rather than sanitized: a rewritten key
// would silently read and write the wrong bucket.
//
// The keys are colon-separated (`swap:records:<wallet fingerprint>`), and a
// colon cannot appear in a Windows filename, so it is percent-encoded on the
// way to disk. `%` is absent from the key alphabet, which keeps that mapping
// reversible: no two distinct keys can encode to the same filename.
const SWAP_KEY_PATTERN = /^[A-Za-z0-9_.:-]{1,128}$/;

function swapStoragePath(key) {
  // A key of only dots would encode to `.` or `..`, which name directories
  // rather than files.
  if (typeof key !== "string" || !SWAP_KEY_PATTERN.test(key) || /^\.+$/.test(key)) {
    throw new Error(`swapStorage: refusing key ${JSON.stringify(key)}`);
  }
  const fileName = `${key.replace(/:/g, "%3A")}.bin`;
  return path.join(app.getPath("userData"), "swap-storage", fileName);
}

async function assertSwapEncryption() {
  if (!(await safeStorage.isAsyncEncryptionAvailable())) {
    // Writing plaintext instead would be a silent downgrade of the guarantee
    // the mobile wallet makes, so the store fails loudly and its callers
    // surface the failure.
    throw new Error("swapStorage: OS encryption is unavailable");
  }
}

/**
 * The open wallet's UFVK, read here and kept here: the swap store needs only
 * its fingerprint (the bucket name) and the key derived from it. "" when no
 * wallet is open or it cannot be read.
 */
async function openWalletUfvk() {
  try {
    const raw = await requireNative("get_ufvk").get_ufvk();
    return raw ? (JSON.parse(raw).ufvk ?? "") : "";
  } catch (e) {
    console.log(`swapStorage: could not read the open wallet's UFVK ${e}`);
    return "";
  }
}

ipcMain.handle("wallet:fingerprint", async () => deriveWalletFingerprint(await openWalletUfvk()));

// The swap records of the wallet with this UFVK, removed markers included. A
// legacy file is read as it is: converting it is the open wallet's job.
async function swapRecordsOf(ufvk) {
  const fingerprint = deriveWalletFingerprint(ufvk);
  if (!fingerprint) throw new Error("swapStorage: no wallet fingerprint");
  let stored;
  try {
    stored = await fs.promises.readFile(swapStoragePath(recordsKeyFor(fingerprint)));
  } catch (e) {
    if (e.code === "ENOENT") return [];
    throw e;
  }
  let plaintext;
  if (isV2(stored)) {
    plaintext = decryptV2(stored, deriveRecordKey(ufvk));
  } else {
    await assertSwapEncryption();
    plaintext = (await safeStorage.decryptStringAsync(stored)).result;
  }
  const parsed = JSON.parse(plaintext);
  return Array.isArray(parsed) ? parsed : [];
}

// Records unreadable means the swap addresses are unknown: nothing is saved.
// True when the stored address changed.
async function saveAddressFrom(id, ufvk, addressesJson) {
  const address = pickSavedAddress(JSON.parse(addressesJson), swapAddressesOf(await swapRecordsOf(ufvk)));
  return address ? setSavedAddress(id, address) : false;
}

const backgroundSlot = createBackgroundSlot();

// The open wallet's addresses or swaps changed.
ipcMain.handle("wallets:refreshSavedAddress", async (_e, id) => {
  const stored = (await getWallets()).find((w) => w.id === id);
  if (!stored) return false;
  // Across a wallet switch the wallet open may not be this one yet.
  if (path.basename(requireNative("wallet_path").wallet_path()) !== stored.fileName) return false;
  const ufvk = await openWalletUfvk();
  if (!ufvk) return false;
  return saveAddressFrom(id, ufvk, await requireNative("get_unified_addresses").get_unified_addresses());
});

// Once per launch, for the wallets never opened since addresses were saved:
// each is opened offline in the background slot, one at a time, and closed.
let savedAddressBackfill = null;
ipcMain.handle("wallets:backfillSavedAddresses", (_e, openId) => {
  savedAddressBackfill ??= (async () => {
    const MIN_CONFIRMATIONS = 3;
    for (const wallet of await getWallets()) {
      if (wallet.id === openId || wallet.savedAddress || !wallet.fileName) continue;
      try {
        assertWalletName(wallet.fileName);
        const done = await backgroundSlot.borrow(async () => {
          const native = requireNative("background_addresses");
          await native.background_open(
            "",
            wallet.chain_name,
            wallet.performanceLevel,
            MIN_CONFIRMATIONS,
            wallet.fileName,
          );
          try {
            const { ufvk, addresses } = JSON.parse(await native.background_addresses());
            await saveAddressFrom(wallet.id, ufvk, JSON.stringify(addresses));
          } finally {
            await native.background_close();
          }
        });
        // Sync all holds the slot: the rest wait for the next launch.
        if (!done) return;
      } catch (e) {
        console.log(`saved address: wallet ${wallet.id} skipped: ${e?.message ?? e}`);
      }
    }
  })();
  return savedAddressBackfill;
});

ipcMain.handle("swapStorage:get", async (_e, key) => {
  const file = swapStoragePath(key);
  let stored;
  try {
    stored = await fs.promises.readFile(file);
  } catch (e) {
    if (e.code === "ENOENT") return null;
    throw e;
  }

  const recordKey = recordKeyForBucket(key, await openWalletUfvk());

  if (isV2(stored)) {
    if (!recordKey) throw new Error("swapStorage: this wallet's records need its own key to be read");
    return decryptV2(stored, recordKey);
  }

  // Written before the records were tied to the wallet. Readable only here,
  // by this installation, which is the problem this format replaces.
  await assertSwapEncryption();
  const { result: plaintext } = await safeStorage.decryptStringAsync(stored);

  // Converted the moment its wallet is open, which is the only moment its key
  // can be derived. Best effort: failing to rewrite loses nothing that the
  // read above did not already recover.
  if (recordKey) {
    try {
      await fs.promises.writeFile(file, encryptV2(plaintext, recordKey));
    } catch (err) {
      console.log(`swapStorage: could not convert ${key} to the portable format`, err);
    }
  }

  return plaintext;
});

ipcMain.handle("swapStorage:set", async (_e, key, value) => {
  const file = swapStoragePath(key);
  await fs.promises.mkdir(path.dirname(file), { recursive: true });

  const recordKey = recordKeyForBucket(key, await openWalletUfvk());
  if (recordKey) {
    await fs.promises.writeFile(file, encryptV2(String(value), recordKey));
    return;
  }

  // Not the open wallet's bucket — the delete flow clears one by name, or a
  // write lands across a wallet switch. What it writes is an empty array, so the
  // installation-bound format costs nothing there.
  await assertSwapEncryption();
  await fs.promises.writeFile(file, await safeStorage.encryptStringAsync(String(value)));
});

// Token logos, fetched here and handed back as data URIs.
//
// The renderer cannot load them directly: `img-src` allows 'self' and data:
// only. Widening it is not an option either, because the host is not ours to
// know — `logoURI` arrives inside SwapKit's catalog response, so any allowlist
// would be a guess that breaks silently when the CDN moves.
//
// Allowlisted the same way `swapHttp:request` is, from a list SwapKit writes
// rather than one hardcoded here: `rememberLogoHosts` collects the hosts named
// in the catalog as it passes through, and nothing else is fetched. The
// response is constrained on top of that, by an image content-type and a size
// cap, and a data URI rendered into an `<img>` executes nothing.
//
// Logos travel over Nym, so the CDNs the catalog names see a Nym exit, not the
// user's IP.
const SWAP_LOGO_MAX_BYTES = 256 * 1024;
const SWAP_LOGO_TIMEOUT_MS = 45000;
// A picker asks for dozens at once; each is its own Nym exit.
const SWAP_LOGO_PARALLEL = 3;
let swapLogoActive = 0;
const swapLogoQueue = [];
async function withLogoSlot(work) {
  if (swapLogoActive >= SWAP_LOGO_PARALLEL) await new Promise((resolve) => swapLogoQueue.push(resolve));
  swapLogoActive += 1;
  try {
    return await work();
  } finally {
    swapLogoActive -= 1;
    swapLogoQueue.shift()?.();
  }
}

/** An image's type from its first bytes: the answer over Nym carries no headers. */
function imageType(bytes) {
  const head = bytes.subarray(0, 16);
  if (head[0] === 0x89 && head.toString("latin1", 1, 4) === "PNG") return "image/png";
  if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return "image/jpeg";
  if (head.toString("latin1", 0, 4) === "GIF8") return "image/gif";
  if (head.toString("latin1", 0, 4) === "RIFF" && head.toString("latin1", 8, 12) === "WEBP") return "image/webp";
  const start = bytes.subarray(0, 256).toString("utf8").trimStart();
  if (start.startsWith("<svg") || (start.startsWith("<?xml") && start.includes("<svg"))) return "image/svg+xml";
  return null;
}

// Ceiling on everything the cache holds at once. A catalog runs to about a
// thousand tokens, so caching all of them at the per-logo maximum would reach
// hundreds of megabytes for pictures the size of a favicon. Sized to hold a
// realistic session's worth and evict rather than grow: a miss costs one
// refetch, which is what the cache was already doing before this entry existed.
const SWAP_LOGO_CACHE_MAX_BYTES = 16 * 1024 * 1024;

// Insertion-ordered, so the first key is the oldest and eviction reads off the
// front. Values are the data URI, or null for a logo that would not load.
const swapLogoCache = new Map();
let swapLogoCacheBytes = 0;

function cacheLogo(url, dataUri) {
  swapLogoCache.set(url, dataUri);
  swapLogoCacheBytes += dataUri === null ? 0 : dataUri.length;
  while (swapLogoCacheBytes > SWAP_LOGO_CACHE_MAX_BYTES) {
    const oldest = swapLogoCache.keys().next();
    if (oldest.done) break;
    const evicted = swapLogoCache.get(oldest.value);
    swapLogoCache.delete(oldest.value);
    swapLogoCacheBytes -= evicted === null ? 0 : evicted.length;
  }
}

ipcMain.handle("swapLogo:get", async (_e, url) => {
  if (swapLogoCache.has(url)) return swapLogoCache.get(url);

  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  // Only hosts SwapKit's own catalog named as logo sources. Before the catalog
  // has been through `swapHttp:request` the set is empty and every logo falls
  // back to its letter avatar, which is the right way round: a token is only
  // ever drawn from a catalog entry, so a URL arriving before one is a URL the
  // catalog did not supply.
  if (parsed.protocol !== "https:" || !swapLogoHosts.has(parsed.hostname)) return null;

  try {
    const response = await withLogoSlot(() =>
      nymFetch(url, { timeoutMs: SWAP_LOGO_TIMEOUT_MS, maxBody: SWAP_LOGO_MAX_BYTES }),
    );
    const contentType = response.ok ? imageType(response.bytes) : null;
    if (!contentType) {
      // SwapKit's CDN lists logos that 404. Remembering the refusal keeps the
      // picker from asking again every time it renders that token.
      cacheLogo(url, null);
      return null;
    }

    const dataUri = `data:${contentType};base64,${response.bytes.toString("base64")}`;
    cacheLogo(url, dataUri);
    return dataUri;
  } catch {
    // A logo that will not load is a missing picture, never an error worth
    // interrupting a swap for. The caller draws its fallback. Not remembered:
    // a timeout or a dropped connection says nothing about the URL.
    return null;
  }
});

ipcMain.handle("swapStorage:remove", async (_e, key) => {
  try {
    await fs.promises.unlink(swapStoragePath(key));
  } catch (e) {
    if (e.code !== "ENOENT") throw e;
  }
});

// Lazy: app.getPath() requires app.ready — IPC handlers only fire after ready so this is safe.
// In MAS the containerized path (~/Library/Containers/co.zingo.pc/...) is resolved at runtime.
/**
 * The address book is the bridge's only user, so it reaches the address book
 * and nothing else: its folder (to create it) and AddressBook.json. Not
 * settings.json beside it, where device authentication is kept when the OS
 * keychain is unavailable.
 */
let _fsAllowedPaths = null;
function getFsAllowedPaths() {
  if (!_fsAllowedPaths) {
    const dirs = [app.getPath("userData"), path.join(app.getPath("appData"), "Zingo PC")].map((p) => path.resolve(p));
    _fsAllowedPaths = new Set(dirs.flatMap((dir) => [dir, path.join(dir, "AddressBook.json")]));
  }
  return _fsAllowedPaths;
}
function assertFsPath(p) {
  if (typeof p !== "string" || !getFsAllowedPaths().has(path.resolve(p))) {
    throw new Error(`fs access denied: ${p}`);
  }
}
function assertWalletName(name) {
  if (typeof name !== "string" || name.length === 0) return;
  // Reject only what's actually unsafe as a filename across platforms:
  //   - path separators: / \
  //   - Windows-invalid chars: : * ? " < > |
  //   - control chars and DEL: \x00-\x1f \x7f
  // Everything else (spaces, parentheses, accented letters, etc.) is allowed
  // because it's a valid filename character on all major OSes.
  if (/[/\\:*?"<>|\x00-\x1f\x7f]/.test(name)) {
    throw new Error(`wallet_name rejected: invalid characters`);
  }
  // "." and ".." would resolve to current/parent dir — reject those literally.
  if (name === "." || name === "..") {
    throw new Error(`wallet_name rejected: invalid name`);
  }
}

ipcMain.handle("fs:existsSync", (_e, p) => {
  assertFsPath(p);
  return fs.existsSync(p);
});
ipcMain.handle("fs:mkdir", (_e, p, opts) => {
  assertFsPath(p);
  return fs.promises.mkdir(p, opts);
});
ipcMain.handle("fs:writeFile", (_e, p, data) => {
  assertFsPath(p);
  return fs.promises.writeFile(p, data);
});
ipcMain.handle("fs:readFile", (_e, p) => {
  assertFsPath(p);
  return fs.promises.readFile(p, "utf8");
});

// Lazily loads native.node in the main process (shared across all IPC handlers).
// Path mirrors preload.js: inside an asar, Electron redirects .node loads to
// app.asar.unpacked/ automatically (asarUnpack: ["build/native.node"]).
const _nativePath = __dirname.includes(".asar")
  ? path.join(__dirname, "native.node")
  : path.join(__dirname, "../src/native.node");

let _mainNative = null;
// Why the load error is kept instead of discarded: when native.node fails to
// load, every caller below fails separately — a wrong-architecture module gave
// four different "cannot read properties of null" further up, none of them
// naming the real cause, and the app looked frozen rather than broken. Windows
// says exactly what is wrong ("%1 is not a valid Win32 application" for an
// arch mismatch); this keeps that sentence and puts it in front of the user.
let _mainNativeError = null;
function getNative() {
  if (!_mainNative && !_mainNativeError) {
    try {
      _mainNative = require(_nativePath);
    } catch (e) {
      _mainNativeError = e;
      console.error(`FATAL: native module failed to load from ${_nativePath}: ${e && e.message}`);
    }
  }
  return _mainNative;
}

// Electron carries only the message of an error thrown by a handler. A native
// rejection also has a `code`, a node's refusal and the deshield of a swap
// deposit, so they cross inside the message, after this mark, and
// `src/rpc/ffi.ts` reads them back in the renderer.
const NATIVE_FAILURE_MARK = "zingolib-failure:";

function nativeFailure(error) {
  const failure = {
    code: typeof error?.code === "string" ? error.code : "Unknown",
    message: error instanceof Error ? error.message : String(error),
  };
  if (typeof error?.rejectCode === "number" && typeof error?.rejectReason === "string") {
    failure.reject = { code: error.rejectCode, reason: error.rejectReason };
  }
  if (error?.afterDeshield) failure.afterDeshield = error.afterDeshield;
  return failure;
}

function handleNative(channel, handler) {
  ipcMain.handle(channel, async (...args) => {
    try {
      return await handler(...args);
    } catch (error) {
      throw new Error(NATIVE_FAILURE_MARK + JSON.stringify(nativeFailure(error)));
    }
  });
}

// Throws the load failure rather than letting callers trip over a null.
function requireNative(method) {
  const native = getNative();
  if (native && typeof native[method] === "function") {
    return native;
  }
  if (_mainNativeError) {
    throw new Error(`native module failed to load (${_nativePath}): ${_mainNativeError.message}`);
  }
  throw new Error(`native.${method} not available`);
}

// Activates a security-scoped bookmark from the main process, which has
// com.apple.security.files.bookmarks.app-scope explicitly. Apple docs say
// app-scoped bookmark access applies to all processes in the app sandbox.
// Returns { ok } and, when the bookmark had gone stale and macOS handed back a
// replacement, { ok, refreshed } for the caller to store in its place.
function activateBookmarkInMainProcess(bookmarkB64, wdLog) {
  const native = getNative();
  if (!native || typeof native.start_security_scoped_access !== "function") {
    wdLog("main-process start_security_scoped_access unavailable");
    return { ok: false };
  }
  const access = native.start_security_scoped_access(bookmarkB64);
  wdLog(`main-process start_security_scoped_access=${access.ok}${access.refreshed ? " refreshed" : ""}`);
  return access;
}

// Sets the wallet base directory in the native (Rust) side directly from main.
// Done here instead of letting the renderer call set_wallet_base_dir over IPC so
// a compromised renderer cannot redirect wallet storage to an arbitrary path.
function setWalletBaseDirInMainProcess(walletPath, wdLog) {
  const native = getNative();
  if (native && typeof native.set_wallet_base_dir === "function") {
    const ok = native.set_wallet_base_dir(walletPath);
    wdLog(`main-process set_wallet_base_dir=${ok}`);
  }
}

// ── zingolib native IPC handlers (async no-param methods) ─────────────────
// These route native.node calls from the renderer through the main process.
// Sync no-param methods (deinitialize, etc.)
// and methods with parameters are handled in subsequent refactor phases.
const _NATIVE_NO_PARAM_METHODS = [
  "save_wallet_file",
  "wallet_path",
  "check_save_error",
  "get_latest_block_wallet",
  "get_value_transfers",
  "poll_sync",
  "run_sync",
  "pause_sync",
  "stop_sync",
  "status_sync",
  // the wallet synced behind the one on screen (native/src/background.rs)
  "background_run_sync",
  "background_poll_sync",
  "background_sync_caught_up",
  "background_stop_sync",
  "background_save",
  "run_rescan",
  "info_server",
  "wallet_kind",
  "get_version",
  "get_balance",
  "get_total_memobytes_to_address",
  "get_total_value_to_address",
  "get_total_spends_to_address",
  "get_spendable_balance_total",
  "set_option_wallet",
  "get_unified_addresses",
  "get_transparent_addresses",
  "create_new_transparent_address",
  "derive_refund_address",
  "reserve_refund_address",
  "get_wallet_save_required",
  "set_config_wallet_to_test",
  "get_config_wallet_performance",
  "get_wallet_version",
  "drain_orchard_to_ironwood",
  "drain_status",
  "get_ironwood_activation_height",
  "plan_orchard_drain",
  // private Ironwood migration (parts/buckets engine), all no-param
  "plan_ironwood_migration",
  "continue_note_splitting",
  "migration_status",
  "reconcile_migration",
  "broadcast_due_parts",
  "auto_broadcast_if_due",
  "catch_up_migration",
  "migrate_to_ironwood",
  "cancel_ironwood_migration",
  "execute_due_parts_status",
];

for (const method of _NATIVE_NO_PARAM_METHODS) {
  handleNative(`native:${method}`, () => requireNative(method)[method]());
}

// Sync no-param methods (also routed to main — become async over IPC)
for (const method of [
  "deinitialize",
  "get_developer_donation_address",
  "get_zennies_for_zingo_donation_address",
]) {
  handleNative(`native:${method}`, () => requireNative(method)[method]());
}

// Methods with parameters
handleNative("native:wallet_exists", (_e, server_uri, chain_hint, perf, min_conf, wallet_name) => {
  assertWalletName(wallet_name);
  return requireNative("wallet_exists").wallet_exists(server_uri, chain_hint, perf, min_conf, wallet_name);
});
handleNative("native:locate_wallet", (_e, uri, chain, perf, minConf, name, lastKnown) => {
  assertWalletName(name);
  const last = typeof lastKnown === "string" ? lastKnown : "";
  return requireNative("locate_wallet").locate_wallet(uri, chain, perf, minConf, name, last);
});
handleNative("native:init_new", (_e, server_uri, chain_hint, perf, min_conf, wallet_name) => {
  assertWalletName(wallet_name);
  return requireNative("init_new").init_new(server_uri, chain_hint, perf, min_conf, wallet_name);
});
handleNative("native:init_from_seed", (_e, seed, birthday, server_uri, chain_hint, perf, min_conf, wallet_name) => {
  assertWalletName(wallet_name);
  return requireNative("init_from_seed").init_from_seed(
    seed,
    birthday,
    server_uri,
    chain_hint,
    perf,
    min_conf,
    wallet_name,
  );
});
handleNative("native:init_from_ufvk", (_e, ufvk, birthday, server_uri, chain_hint, perf, min_conf, wallet_name) => {
  assertWalletName(wallet_name);
  return requireNative("init_from_ufvk").init_from_ufvk(
    ufvk,
    birthday,
    server_uri,
    chain_hint,
    perf,
    min_conf,
    wallet_name,
  );
});
handleNative("native:init_from_b64", (_e, server_uri, chain_hint, perf, min_conf, wallet_name) => {
  assertWalletName(wallet_name);
  return requireNative("init_from_b64").init_from_b64(server_uri, chain_hint, perf, min_conf, wallet_name);
});
handleNative("native:background_open", (_e, server_uri, chain_hint, perf, min_conf, wallet_name) => {
  assertWalletName(wallet_name);
  return backgroundSlot.open(() =>
    requireNative("background_open").background_open(server_uri, chain_hint, perf, min_conf, wallet_name),
  );
});
handleNative("native:background_close", () =>
  backgroundSlot.close(() => requireNative("background_close").background_close()),
);
handleNative("native:get_latest_block_server", (_e, server_uri) =>
  requireNative("get_latest_block_server").get_latest_block_server(server_uri),
);
handleNative("native:change_server", (_e, server_uri) => requireNative("change_server").change_server(server_uri));
handleNative("native:get_lightd_info_server", (_e, server_uri) =>
  requireNative("get_lightd_info_server").get_lightd_info_server(server_uri),
);
handleNative("native:parse_address", (_e, address) => requireNative("parse_address").parse_address(address));
handleNative("native:check_my_address", (_e, address) => requireNative("check_my_address").check_my_address(address));
handleNative("native:parse_ufvk", (_e, ufvk) => requireNative("parse_ufvk").parse_ufvk(ufvk));
handleNative("native:get_messages", (_e, address) => requireNative("get_messages").get_messages(address));
handleNative("native:zec_price", async () => {
  try {
    const price = await requireNative("zec_price").zec_price();
    noteMixnetPrice(null);
    return price;
  } catch (e) {
    noteMixnetPrice(e && e.message ? e.message : String(e));
    throw e;
  }
});
// --- Mixnet: zingolib's in-process Nym client (ADR 0024) -------------------
// The wallet runs its own Nym client, always: zingolib sends only over the
// mixnet. Main turns the wallet's network status into the RPCMixnetStatusType
// snapshot the renderer projects.
const mixnet = {
  // The last snapshot and Nym state seen, to journal changes once.
  snapshot: { mode: "unattached" },
  nym: null,
};

const mixnetJournal = createJournal();
const MIXNET_POLL_MS = 2000;

function noteMixnet(level, source, text) {
  mixnetJournal.note(level, source, text);
}

let lastMixnetPriceFailure = null;
function noteMixnetPrice(failure) {
  if (failure === lastMixnetPriceFailure) return;
  if (failure) noteMixnet("warn", "price", `the price fetch failed: ${failure}`);
  else noteMixnet("info", "price", "the price fetch answered over the mixnet");
  lastMixnetPriceFailure = failure;
}

// The open wallet's network status, or null with no wallet open or offline.
async function readNetworkStatus() {
  try {
    return JSON.parse(await requireNative("network_status").network_status());
  } catch {
    return null;
  }
}

function nymLine(nym) {
  if (!nym) return "none";
  if (nym.state === "reconnecting") return `reconnecting (attempt ${nym.attempt}: ${nym.cause})`;
  return nym.state;
}

function snapshotFor(network) {
  const nym = network && network.nym;
  if (!nym) return { mode: "unattached" };
  switch (nym.state) {
    case "starting":
      return { mode: "bootstrapping" };
    case "ready":
      return { mode: "ready" };
    case "stalled":
      return { mode: "bootstrapping", retrying: true, bootstrap_detail: "the Nym client stalled" };
    case "reconnecting":
      return { mode: "bootstrapping", retrying: true, bootstrap_detail: `attempt ${nym.attempt}: ${nym.cause}` };
    default:
      return { mode: "died" };
  }
}

// Reads the status, journals what changed and pushes a changed snapshot to the window.
async function refreshMixnet() {
  const network = await readNetworkStatus();
  const nym = network ? network.nym : null;
  const line = nymLine(nym);
  if (line !== nymLine(mixnet.nym)) {
    const level =
      nym && nym.state === "stopped"
        ? "error"
        : nym && nym.state !== "ready" && nym.state !== "starting"
          ? "warn"
          : "info";
    noteMixnet(level, "nym", `${nymLine(mixnet.nym)} → ${line}`);
  }
  mixnet.nym = nym;
  const snapshot = snapshotFor(network);
  if (JSON.stringify(snapshot) !== JSON.stringify(mixnet.snapshot)) {
    mixnet.snapshot = snapshot;
    const win = BrowserWindow.getAllWindows()[0];
    if (win && !win.isDestroyed()) win.webContents.send("mixnet-status", snapshot);
  }
  return { network, snapshot };
}

app.whenReady().then(() => {
  const native = getNative();
  if (native && typeof native.set_nym_cache_dir === "function") {
    native.set_nym_cache_dir(path.join(app.getPath("userData"), "nym"));
  }
  setInterval(refreshMixnet, MIXNET_POLL_MS);
});

ipcMain.handle("mixnet:get-status", async () => (await refreshMixnet()).snapshot);

ipcMain.handle("mixnet:doctor-state", async () => {
  const { network, snapshot } = await refreshMixnet();
  return {
    at: Date.now(),
    app: app.getVersion(),
    platform: `${process.platform} ${os.release()} ${process.arch}`,
    online: net.isOnline(),
    status: snapshot,
    network,
    journal: mixnetJournal.list(),
  };
});

// A wake, an unlock or the Nym Doctor: zingolib re-reads the network and, when
// it moved, restarts the Nym client at once. A lost client on the same network
// is restarted by zingolib itself. Windows reports one unlock twice at the same
// instant: told once.
const NETWORK_NUDGE_GAP_MS = 2000;
let lastNetworkNudge = 0;
async function nudgeNetwork(reason) {
  const now = Date.now();
  if (now - lastNetworkNudge < NETWORK_NUDGE_GAP_MS) return;
  lastNetworkNudge = now;
  noteMixnet("info", "network", `told zingolib the network may have changed after ${reason}`);
  try {
    await requireNative("os_reported_change").os_reported_change();
  } catch (e) {
    noteMixnet("error", "network", `the wallet refused the report: ${e && e.message ? e.message : e}`);
  }
}
ipcMain.handle("mixnet:restart", async () => {
  await nudgeNetwork("the user asked from the Nym Doctor");
  await refreshMixnet();
});

// No crash reporter, deliberately — not an omission.
//
// A minidump carries process memory, and this app has no process that can be
// dumped safely. The main process loads native.node, so it holds the opened
// wallet — seed, spending keys, the lot — for the whole session. The renderer
// holds the seed phrase as an ordinary string while one is being created,
// restored or read back. The usual mitigation, collecting only from the
// process without secrets, has nothing to point at here.
//
// Local-only collection is not the middle ground it looks like. It writes a
// file that may contain a seed and then invites the user to send it: a crash
// is exactly when someone attaches whatever the app produced to an issue
// without reading it. The console silencing in src/index.tsx exists to stop a
// careless log line reaching startup.log; a dump would be that leak without
// needing anyone to be careless.
//
// `chrome_crashpad_handler` still ships and is signed to run — a sandboxed
// app's helper has to carry app-sandbox and inherit whether or not we ask it
// for anything, and signing it wrongly is its own bug (it was, until
// a6050956). Shipped and idle is the intended state.
//
// If this is ever wanted, the order matters: stop holding the seed in plain
// memory for longer than the moment it is needed, and only then turn
// collection on. The other way round ships the hazard first.
app.whenReady().then(() => {
  // Waking and unlocking are the two moments a laptop's network is known to
  // move. Not every OS emits both, so both are handled.
  powerMonitor.on("resume", () => nudgeNetwork("system resume"));
  powerMonitor.on("unlock-screen", () => nudgeNetwork("screen unlock"));
});

handleNative("native:remove_transaction", (_e, txid) => requireNative("remove_transaction").remove_transaction(txid));
handleNative("native:get_spendable_balance_with_address", (_e, address) =>
  requireNative("get_spendable_balance_with_address").get_spendable_balance_with_address(address),
);
handleNative("native:create_new_unified_address", (_e, receivers) =>
  requireNative("create_new_unified_address").create_new_unified_address(receivers),
);
handleNative("native:set_config_wallet_to_prod", (_e, perf, min_conf) =>
  requireNative("set_config_wallet_to_prod").set_config_wallet_to_prod(perf, min_conf),
);
/**
 * Spending is authorized here, never in the renderer. With requireDeviceAuth
 * off nothing is asked: the user chose that. With it on, the OS prompt, or the
 * native dialog when this install has none, never a silent yes.
 *
 * A shield pays this same wallet, so the confirm right after a successful
 * shield proposal is not asked. Any other proposal, or a failed shield that
 * may have left an earlier one stored, clears that.
 *
 * The Send screen asks first (`spend:authorize`), so its progress starts only
 * after the person answered. That answer is spent by the next confirm alone,
 * and only within SPEND_AUTHORIZATION_MS.
 */
const SPEND_DECLINED = "The transaction was not authorized.";
const SPEND_AUTHORIZATION_MS = 2 * 60 * 1000;
let shieldProposed = false;
let spendInFlight = false;
let spendAuthorizedAt = 0;
const askSpend = async (reason) =>
  !(await getRequireAuth()) ||
  (await confirmPresence(reason, {
    message: `${reason}?`,
    detail: "Funds will leave this wallet.",
    button: "Authorize",
  }));
/** Takes the authorization the Send screen asked for, which holds for one confirm. */
function takeSpendAuthorization() {
  const at = spendAuthorizedAt;
  spendAuthorizedAt = 0;
  const elapsed = Date.now() - at;
  return at > 0 && elapsed >= 0 && elapsed <= SPEND_AUTHORIZATION_MS;
}
async function guardedSpend(reason, run, preauthorized = false) {
  if (spendInFlight) throw new Error("A transaction is already waiting for authorization.");
  spendInFlight = true;
  try {
    if (!(preauthorized || (await askSpend(reason))))
      throw Object.assign(new Error(SPEND_DECLINED), { code: "SpendDeclined" });
    return await run();
  } finally {
    spendInFlight = false;
  }
}
ipcMain.handle("spend:authorize", async () => {
  if (spendInFlight) throw new Error("A transaction is already waiting for authorization.");
  spendInFlight = true;
  spendAuthorizedAt = 0;
  try {
    const authorized = await askSpend("Authorize transaction");
    spendAuthorizedAt = authorized ? Date.now() : 0;
    return authorized;
  } finally {
    spendInFlight = false;
  }
});

handleNative("native:shield", async () => {
  shieldProposed = false;
  const answer = await requireNative("shield").shield();
  shieldProposed = true;
  return answer;
});
handleNative("native:decline", () => {
  shieldProposed = false;
  return requireNative("decline").decline();
});
handleNative("native:confirm", async () => {
  const shield = shieldProposed;
  shieldProposed = false;
  const preauthorized = takeSpendAuthorization();
  if (shield) return requireNative("confirm").confirm();
  try {
    return await guardedSpend("Authorize transaction", () => requireNative("confirm").confirm(), preauthorized);
  } catch (e) {
    // The proposal nobody authorized would hold sync paused.
    if (e?.code === "SpendDeclined") await requireNative("decline").decline();
    throw e;
  }
});
handleNative("native:send", (_e, send_json) => {
  shieldProposed = false;
  return requireNative("send").send(send_json);
});
handleNative("native:send_all_shielded_funds", (_e, address, memo) => {
  shieldProposed = false;
  return requireNative("send_all_shielded_funds").send_all_shielded_funds(address, memo);
});
// Previews store no proposal, so they leave `shieldProposed` alone.
handleNative("native:preview_send", (_e, send_json) => requireNative("preview_send").preview_send(send_json));
handleNative("native:preview_send_all_shielded_funds", (_e, address, memo) =>
  requireNative("preview_send_all_shielded_funds").preview_send_all_shielded_funds(address, memo),
);
handleNative("native:preview_shield", () => requireNative("preview_shield").preview_shield());
// A deposit the provider must be able to attribute: the memo rides in an
// OP_RETURN, and an empty one still asks for the transparent hop, which is
// what gives the deposit a sender to read.
handleNative("native:send_swap_deposit", (_e, vault_address, amount, memo_hex) => {
  shieldProposed = false;
  return guardedSpend("Authorize swap deposit", () =>
    requireNative("send_swap_deposit").send_swap_deposit(vault_address, amount, memo_hex),
  );
});
handleNative("native:resume_swap_deposit", (_e, op_return_txid) => {
  shieldProposed = false;
  return guardedSpend("Authorize swap deposit", () =>
    requireNative("resume_swap_deposit").resume_swap_deposit(op_return_txid),
  );
});
handleNative("native:pending_swap_deposit", () => requireNative("pending_swap_deposit").pending_swap_deposit());
handleNative("native:delete_wallet", (_e, server_uri, chain_hint, perf, min_conf, wallet_name) => {
  assertWalletName(wallet_name);
  return requireNative("delete_wallet").delete_wallet(server_uri, chain_hint, perf, min_conf, wallet_name);
});
handleNative("native:start_ironwood_migration", (_e, consented_plan_hash, per_bucket) =>
  requireNative("start_ironwood_migration").start_ironwood_migration(consented_plan_hash, per_bucket),
);
handleNative("native:reschedule_parts", (_e, per_bucket) =>
  requireNative("reschedule_parts").reschedule_parts(per_bucket),
);
handleNative("native:execute_due_parts", (_e, spacing_ms) =>
  requireNative("execute_due_parts").execute_due_parts(spacing_ms),
);

ipcMain.handle("wallet-dir:request", async () => {
  const wdLog = (msg) => {
    try {
      const logPath = require("path").join(app.getPath("userData"), "startup.log");
      require("fs").appendFileSync(logPath, `${new Date().toISOString()} [wallet-dir] ${msg}\n`);
    } catch (_) {}
  };
  try {
    // process.mas is set by Electron in ALL processes (main + renderer) for MAS/TestFlight builds.
    // APP_SANDBOX_CONTAINER_ID is only reliable in renderer processes, not in the main process.
    wdLog(`handler entered — process.mas=${process.mas} platform=${process.platform}`);
    if (process.platform !== "darwin" || !process.mas) {
      wdLog("returning null (not MAS darwin)");
      return null;
    }

    // os.homedir() inside MAS sandbox returns the container home, not the real user home.
    // os.userInfo().username is reliable regardless of sandbox and gives the real username.
    const realHome = path.join("/Users", os.userInfo().username);
    const zcashDir = path.join(realHome, "Library", "Application Support", "Zcash");
    const mainWindow = BrowserWindow.getAllWindows()[0] ?? null;
    wdLog(`zcashDir=${zcashDir} mainWindow=${mainWindow ? "ok" : "null"}`);

    // Return stored bookmark if available (subsequent launches).
    // settings.get() is async in electron-settings v4 — always use getSync() here to
    // avoid returning an unresolved Promise which fails IPC structured clone.
    const storedBookmark = settings.getSync("all.walletDirBookmark");
    wdLog(
      `storedBookmark type=${typeof storedBookmark} hasValue=${typeof storedBookmark === "string" && storedBookmark.length > 0}`,
    );
    if (typeof storedBookmark === "string" && storedBookmark.length > 0) {
      const access = activateBookmarkInMainProcess(storedBookmark, wdLog);
      if (access.ok) {
        if (access.refreshed) settings.setSync("all.walletDirBookmark", access.refreshed);
        const storedPath = String(settings.getSync("all.walletDirPath") ?? "");
        setWalletBaseDirInMainProcess(storedPath, wdLog);
        return { path: storedPath };
      }
      // The folder moved, was renamed, or the grant is gone. Every wallet read
      // that follows would fail on a path the sandbox refuses, so drop the
      // bookmark and ask for the folder again.
      wdLog("stored bookmark grants no access, asking for the folder again");
      settings.unsetSync("all.walletDirBookmark");
    }

    // First launch: info dialog → folder picker loop
    wdLog("showing first-launch dialog");
    while (true) {
      const { response } = await dialog.showMessageBox(mainWindow, {
        type: "info",
        title: "Wallet folder access",
        message: "Zingo needs access to the wallet folder",
        detail: `Your wallets are stored in:\n${zcashDir}\n\nIn the next screen, select that folder and click "Confirm".`,
        buttons: ["Continue", "Quit Zingo"],
        defaultId: 0,
        cancelId: 1,
      });

      if (response === 1) {
        app.quit();
        return null;
      }

      const { canceled, filePaths, bookmarks } = await dialog.showOpenDialog(mainWindow, {
        title: "Select wallet folder",
        message: 'Select the "Zcash" folder and click "Confirm"',
        buttonLabel: "Confirm",
        defaultPath: zcashDir,
        properties: ["openDirectory", "createDirectory"],
        securityScopedBookmarks: true,
      });

      if (canceled || filePaths.length === 0) {
        const { response: r2 } = await dialog.showMessageBox(mainWindow, {
          type: "warning",
          title: "Access required",
          message: "Zingo cannot run without access to the wallet folder.",
          buttons: ["Retry", "Quit Zingo"],
          defaultId: 0,
          cancelId: 1,
        });
        if (r2 === 1) {
          app.quit();
          return null;
        }
        continue;
      }

      const selectedPath = filePaths[0];
      let finalPath = selectedPath;
      let finalBookmark = bookmarks[0];
      if (path.basename(selectedPath) !== "Zcash") {
        // First-launch MAS users don't have a `Zcash` folder yet (the DMG version
        // would auto-create it; in sandbox we can't write there until the user
        // grants a bookmark). Offer to create it inside whatever they picked,
        // using their bookmark as the trusted access root.
        const { response } = await dialog.showMessageBox(mainWindow, {
          type: "question",
          title: "Create the Zcash folder?",
          message: `"${path.basename(selectedPath)}" is not the Zcash folder.`,
          detail:
            `Zingo PC stores its wallets in a folder called "Zcash" — typically inside Application Support, ` +
            `shared with other Zcash apps. ` +
            `You can either create one inside "${path.basename(selectedPath)}" now, or go back and pick a different folder.`,
          buttons: ["Create Zcash folder here", "Pick a different folder"],
          defaultId: 0,
          cancelId: 1,
        });
        if (response !== 0) {
          continue;
        }
        if (finalBookmark) {
          activateBookmarkInMainProcess(finalBookmark, wdLog);
        }
        const newZcashPath = path.join(selectedPath, "Zcash");
        try {
          fs.mkdirSync(newZcashPath, { recursive: true });
        } catch (e) {
          wdLog(`mkdir failed: ${e}`);
          await dialog.showMessageBox(mainWindow, {
            type: "error",
            title: "Could not create the Zcash folder",
            message: `Failed to create "${newZcashPath}".`,
            detail: String(e),
            buttons: ["Retry"],
          });
          continue;
        }
        finalPath = newZcashPath;
      }

      // If the user landed somewhere other than the canonical shared location
      // (e.g. they created a Zcash folder on the Desktop, or have a custom setup),
      // surface that explicitly: other Zcash apps won't share wallets from here,
      // and they may want to go back and pick again.
      if (finalPath !== zcashDir) {
        const { response } = await dialog.showMessageBox(mainWindow, {
          type: "warning",
          title: "Non-standard wallet folder",
          message: "This is not the standard Zcash wallet folder.",
          detail:
            `You selected:\n${finalPath}\n\n` +
            `The standard location used by Zcash apps is:\n${zcashDir}\n\n` +
            `Wallets stored elsewhere won't be shared with other Zcash apps (zecwallet, etc.). ` +
            `You can continue with your choice, or go back and pick a different folder.`,
          buttons: ["Continue with this folder", "Pick a different folder"],
          defaultId: 1,
          cancelId: 1,
        });
        if (response !== 0) {
          continue;
        }
      }

      if (finalBookmark) {
        const access = activateBookmarkInMainProcess(finalBookmark, wdLog);
        if (!access.ok) {
          await dialog.showMessageBox(mainWindow, {
            type: "error",
            title: "Could not access the folder",
            message: `Zingo could not get access to "${finalPath}".`,
            detail: "Select the folder again, or pick a different one.",
            buttons: ["Retry"],
          });
          continue;
        }
        if (access.refreshed) finalBookmark = access.refreshed;
      }
      settings.setSync("all.walletDirBookmark", finalBookmark);
      settings.setSync("all.walletDirPath", finalPath);
      setWalletBaseDirInMainProcess(finalPath, wdLog);
      wdLog(`bookmark stored, path=${finalPath}`);
      return { path: finalPath };
    }
  } catch (e) {
    wdLog(`ERROR: ${e}`);
    console.error("wallet-dir:request handler error:", e);
    return null;
  }
});

// MAS only: the wallet folder the user picked, for Settings to show. Empty elsewhere.
ipcMain.handle("wallet-dir:path", () => {
  if (process.platform !== "darwin" || !process.mas) return "";
  return String(settings.getSync("all.walletDirPath") ?? "");
});

// MAS only: let the user re-pick the wallet folder (e.g. they picked the wrong one).
// Stores the new bookmark, then restarts so the wallet is reloaded from the new path.
ipcMain.handle("wallet-dir:change", async () => {
  if (process.platform !== "darwin" || !process.mas) return { ok: false, reason: "not-mas" };

  const mainWindow = BrowserWindow.getAllWindows()[0] ?? null;

  const { response } = await dialog.showMessageBox(mainWindow, {
    type: "warning",
    title: "Change wallet folder",
    message: "Change wallet folder location?",
    detail:
      "Zingo PC will close and reopen with the new wallet folder. " +
      "Make sure your wallets exist in the folder you select.",
    buttons: ["Continue", "Cancel"],
    defaultId: 0,
    cancelId: 1,
  });
  if (response !== 0) return { ok: false, reason: "cancelled" };

  const realHome = path.join("/Users", os.userInfo().username);
  const defaultPath = path.join(realHome, "Library", "Application Support", "Zcash");

  while (true) {
    const { canceled, filePaths, bookmarks } = await dialog.showOpenDialog(mainWindow, {
      title: "Select wallet folder",
      message: 'Select the "Zcash" folder and click "Confirm"',
      buttonLabel: "Confirm",
      defaultPath,
      properties: ["openDirectory", "createDirectory"],
      securityScopedBookmarks: true,
    });

    if (canceled || !filePaths || filePaths.length === 0 || !bookmarks || bookmarks.length === 0) {
      return { ok: false, reason: "cancelled" };
    }

    const selectedPath = filePaths[0];
    let finalPath = selectedPath;
    let finalBookmark = bookmarks[0];
    if (path.basename(selectedPath) !== "Zcash") {
      const { response } = await dialog.showMessageBox(mainWindow, {
        type: "question",
        title: "Create the Zcash folder?",
        message: `"${path.basename(selectedPath)}" is not the Zcash folder.`,
        detail:
          `Zingo PC stores its wallets in a folder called "Zcash". ` +
          `You can either create one inside "${path.basename(selectedPath)}" now, or go back and pick a different folder.`,
        buttons: ["Create Zcash folder here", "Pick a different folder"],
        defaultId: 0,
        cancelId: 1,
      });
      if (response !== 0) {
        continue;
      }
      if (finalBookmark) {
        activateBookmarkInMainProcess(finalBookmark, () => {});
      }
      const newZcashPath = path.join(selectedPath, "Zcash");
      try {
        fs.mkdirSync(newZcashPath, { recursive: true });
      } catch (e) {
        await dialog.showMessageBox(mainWindow, {
          type: "error",
          title: "Could not create the Zcash folder",
          message: `Failed to create "${newZcashPath}".`,
          detail: String(e),
          buttons: ["Retry"],
        });
        continue;
      }
      finalPath = newZcashPath;
    }

    // Same non-canonical safeguard as on first launch: if the user landed
    // outside ~/Library/Application Support/Zcash, ask explicitly before saving.
    if (finalPath !== defaultPath) {
      const { response } = await dialog.showMessageBox(mainWindow, {
        type: "warning",
        title: "Non-standard wallet folder",
        message: "This is not the standard Zcash wallet folder.",
        detail:
          `You selected:\n${finalPath}\n\n` +
          `The standard location used by Zcash apps is:\n${defaultPath}\n\n` +
          `Wallets stored elsewhere won't be shared with other Zcash apps (zecwallet, etc.). ` +
          `You can continue with your choice, or go back and pick a different folder.`,
        buttons: ["Continue with this folder", "Pick a different folder"],
        defaultId: 1,
        cancelId: 1,
      });
      if (response !== 0) {
        continue;
      }
    }

    settings.setSync("all.walletDirBookmark", finalBookmark);
    settings.setSync("all.walletDirPath", finalPath);

    // app.relaunch() is unreliable in MAS sandbox (can leave the container in a
    // broken state that crashes the next launch at _libsecinit_appsandbox).
    // Ask the user to reopen the app manually instead.
    await dialog.showMessageBox(mainWindow, {
      type: "info",
      title: "Restart required",
      message: "Wallet folder updated.",
      detail: "Zingo PC will now close. Please reopen it to use the new wallet folder.",
      buttons: ["Quit"],
    });
    app.quit();
    return { ok: true };
  }
});

// Import data from another installation: open folder picker and list which of the
// 3 known files (settings.json, wallets.json, AddressBook.json) are present.
ipcMain.handle("import:scan", async () => {
  const isInSandbox = process.mas || !!process.env.FLATPAK_ID;
  if (!isInSandbox) return { ok: false, reason: "not-sandboxed" };

  const mainWindow = BrowserWindow.getAllWindows()[0] ?? null;

  let defaultPath;
  if (process.mas) {
    const realHome = path.join("/Users", os.userInfo().username);
    defaultPath = path.join(realHome, "Library", "Application Support", "Zingo PC");
  } else {
    // Flatpak: the standard Linux Electron userData for .deb / AppImage
    defaultPath = path.join(os.homedir(), ".config", "Zingo PC");
  }

  const { canceled, filePaths } = await dialog.showOpenDialog(mainWindow, {
    title: "Select source folder",
    message: "Select the data folder from your previous Zingo PC installation.",
    buttonLabel: "Open",
    defaultPath,
    properties: ["openDirectory"],
  });

  if (canceled || !filePaths || filePaths.length === 0) {
    return { ok: false, reason: "cancelled" };
  }

  const sourceDir = filePaths[0];
  const userData = app.getPath("userData");

  if (path.resolve(sourceDir) === path.resolve(userData)) {
    await dialog.showMessageBox(mainWindow, {
      type: "warning",
      title: "Invalid folder",
      message: "Cannot import from the current installation's own folder.",
      detail: "Please select a different Zingo PC data folder.",
      buttons: ["OK"],
    });
    return { ok: false, reason: "same-folder" };
  }

  // Only count files that are actually importable from the interactive modal.
  // settings.json is migrated only on first-launch (with currentwalletid nulled),
  // not via this flow — so a folder with just settings.json should be treated as
  // having nothing to import.
  const fileNames = ["wallets.json", "AddressBook.json"];
  const present = fileNames.filter((f) => fs.existsSync(resolveDataFile(sourceDir, f)));
  // A folder of swaps alone is worth importing: the history of them, and the
  // tracking of any still in flight, exist nowhere else.
  if (listSwapFiles(swapStorageDir(sourceDir)).length > 0) present.push("swap-storage");

  if (present.length === 0) {
    await dialog.showMessageBox(mainWindow, {
      type: "info",
      title: "Nothing to import",
      message: "No importable data found in this folder.",
      detail:
        "The selected folder doesn't contain a wallets.json, an AddressBook.json " +
        "or a swap history from a previous Zingo PC installation.",
      buttons: ["OK"],
    });
    return { ok: false, reason: "no-data-found", sourceDir };
  }

  // Remember the user-confirmed path so import:apply can verify it wasn't
  // swapped by the renderer. Only set on the success path — a "no-data-found"
  // return does not authorize an apply.
  _lastScanSourceDir = path.resolve(sourceDir);
  return { ok: true, sourceDir, present };
});

// Apply user's per-file choices (replace / merge / skip). Restarts the app on success.
ipcMain.handle("import:apply", async (_e, { sourceDir, choices }) => {
  const isInSandbox = process.mas || !!process.env.FLATPAK_ID;
  if (!isInSandbox) return { ok: false, reason: "not-sandboxed" };

  if (typeof sourceDir !== "string" || !sourceDir) return { ok: false, reason: "bad-source" };
  if (!choices || typeof choices !== "object") return { ok: false, reason: "bad-choices" };

  // sourceDir MUST match what the user selected in import:scan's system dialog.
  // Without this check a compromised renderer could pass an arbitrary directory
  // and have its wallets.json / AddressBook.json / settings.json copied into
  // userData, overwriting the user's data with attacker-supplied content.
  if (_lastScanSourceDir === null || path.resolve(sourceDir) !== _lastScanSourceDir) {
    return { ok: false, reason: "not-scanned" };
  }

  const userData = app.getPath("userData");
  if (path.resolve(sourceDir) === path.resolve(userData)) {
    return { ok: false, reason: "same-folder" };
  }

  const logImp = (msg) => {
    try {
      fs.appendFileSync(path.join(userData, "startup.log"), `${new Date().toISOString()} [import] ${msg}\n`);
    } catch (_) {}
  };

  const results = {};

  const copyResolved = (name) => {
    const dest = resolveDataFile(userData, name);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(resolveDataFile(sourceDir, name), dest);
  };

  // settings.json: replace or skip (merging a config object doesn't make sense)
  if (choices.settings === "replace") {
    try {
      copyResolved("settings.json");
      results.settings = "replaced";
    } catch (err) {
      results.settings = `failed: ${err?.message ?? err}`;
    }
  } else {
    results.settings = "skipped";
  }

  // wallets.json: replace, merge (dedupe by fileName, keep existing on duplicate), or skip.
  // electron-json-storage stores a plain array on disk: [WalletType, ...]
  // (older code used a {wallets:[...]} wrapper — handle both for safety).
  const toList = (parsed) => (Array.isArray(parsed) ? parsed : Array.isArray(parsed?.wallets) ? parsed.wallets : []);
  if (choices.wallets === "replace") {
    try {
      copyResolved("wallets.json");
      results.wallets = "replaced";
    } catch (err) {
      results.wallets = `failed: ${err?.message ?? err}`;
    }
  } else if (choices.wallets === "merge") {
    try {
      const srcList = toList(JSON.parse(fs.readFileSync(resolveDataFile(sourceDir, "wallets.json"), "utf8")));

      const destPath = resolveDataFile(userData, "wallets.json");
      const destList = fs.existsSync(destPath) ? toList(JSON.parse(fs.readFileSync(destPath, "utf8"))) : [];

      // Dedup key combines chain_name + fileName: the same fileName in different
      // network subfolders (mainnet/, testnet3/, regtest/) refers to physically
      // distinct .dat files and must NOT be treated as a duplicate.
      const walletKey = (w) => `${w?.chain_name ?? "main"}:${w?.fileName}`;
      const existingKeys = new Set(destList.map(walletKey));
      const nextId = (destList.reduce((max, w) => Math.max(max, w.id ?? 0), 0) || 0) + 1;
      let added = 0;
      let skipped = 0;
      for (const w of srcList) {
        if (!w || !w.fileName) continue;
        const k = walletKey(w);
        if (existingKeys.has(k)) {
          skipped++;
          continue;
        }
        destList.push({ ...w, id: nextId + added });
        existingKeys.add(k);
        added++;
      }

      fs.mkdirSync(path.dirname(destPath), { recursive: true });
      // Write as a plain array — that's the format electron-json-storage reads.
      fs.writeFileSync(destPath, JSON.stringify(destList));
      results.wallets = `merged: ${added} added, ${skipped} duplicates skipped`;
    } catch (err) {
      results.wallets = `failed: ${err?.message ?? err}`;
    }
  } else {
    results.wallets = "skipped";
  }

  // AddressBook.json: replace, merge (dedupe by address, keep existing on duplicate), or skip
  if (choices.addressBook === "replace") {
    try {
      copyResolved("AddressBook.json");
      results.addressBook = "replaced";
    } catch (err) {
      results.addressBook = `failed: ${err?.message ?? err}`;
    }
  } else if (choices.addressBook === "merge") {
    try {
      const src = JSON.parse(fs.readFileSync(resolveDataFile(sourceDir, "AddressBook.json"), "utf8"));
      const srcList = Array.isArray(src) ? src : [];

      const destPath = resolveDataFile(userData, "AddressBook.json");
      const dest = fs.existsSync(destPath) ? JSON.parse(fs.readFileSync(destPath, "utf8")) : [];
      const destList = Array.isArray(dest) ? dest : [];

      const existingAddrs = new Set(destList.map((e) => e?.address));
      let added = 0;
      let skipped = 0;
      for (const e of srcList) {
        if (!e || !e.address) continue;
        if (existingAddrs.has(e.address)) {
          skipped++;
          continue;
        }
        destList.push(e);
        existingAddrs.add(e.address);
        added++;
      }

      fs.writeFileSync(destPath, JSON.stringify(destList));
      results.addressBook = `merged: ${added} added, ${skipped} duplicates skipped`;
    } catch (err) {
      results.addressBook = `failed: ${err?.message ?? err}`;
    }
  } else {
    results.addressBook = "skipped";
  }

  // Swap history: replace, merge (keep ours on a collision), or skip.
  if (choices.swaps === "replace" || choices.swaps === "merge") {
    try {
      results.swaps = (await importSwapStorage(sourceDir, choices.swaps)).status;
    } catch (err) {
      results.swaps = `failed: ${err?.message ?? err}`;
    }
  } else {
    results.swaps = "skipped";
  }

  logImp(`from=${sourceDir} ${JSON.stringify(results)}`);

  // app.relaunch() is unreliable in MAS sandbox — ask the user to reopen instead.
  const mainWindow = BrowserWindow.getAllWindows()[0] ?? null;
  await dialog.showMessageBox(mainWindow, {
    type: "info",
    title: "Import complete",
    message: "Data imported.",
    detail: "Zingo PC will now close. Please reopen it to use the imported data.",
    buttons: ["Quit"],
  });
  app.quit();
  return { ok: true, results };
});

// Renderer calls this once the wallet is loaded to claim any pending zcash: URI.
ipcMain.handle("get-pending-uri", () => {
  const uri = pendingZcashUri;
  pendingZcashUri = null;
  return uri;
});

ipcMain.on("apprestart", (event) => {
  if (!isTrustedSender(event)) return;
  app.relaunch({ args: process.argv.slice(1).concat(["--relaunch"]) });
  app.exit(0);
});

ipcMain.on("appquitdone", (event) => {
  if (!isTrustedSender(event)) return;
  waitingForClose = false;
  proceedToClose = true;
  // app.quit() triggers the full Electron teardown, which in Electron 40 crashes
  // the InProc GPU thread during cleanup of the rust_png/fontations subsystem
  // (a known upstream bug). The wallet has already been saved by the renderer
  // before sending appquitdone, so a hard exit here is safe and avoids the
  // user-visible crash dialog.
  app.exit(0);
});

function createWindow() {
  // Reset close state for the new window
  waitingForClose = false;
  proceedToClose = false;

  const mainWindow = new BrowserWindow({
    width: 1350,
    height: 700,
    minWidth: 1150,
    minHeight: 600,
    autoHideMenuBar: true,
    maxWidth: 1500,
    maxHeight: 800,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      // Chromium's spellchecker downloads its dictionaries from Google, off Nym.
      spellcheck: false,
      nodeIntegrationInWorker: false,
      preload: path.join(__dirname, "preload.js"),
      // A minimized wallet has to keep syncing, and by default Chromium will
      // not let it. Once the window is out of sight it throttles the page's
      // timers, and the renderer's five-second work cycle — the sync poll, the
      // wallet save, the server health probe, all of it — drops to one wake-up
      // per minute.
      //
      // Measured, not inferred. A run left minimized reported eight stalls of
      // 59993, 60000, 59999, 59997, 60001, 60000, 59997ms: exactly a minute
      // each, to the millisecond, which is a scheduler's quantum and not
      // anything blocking. Over the same nine minutes the main process's own
      // loop probe never once fired, so nothing was stuck — the renderer was
      // simply not being run.
      //
      // It is the same symptom as a wallet that stops for a minute at a time
      // and then catches up in a burst, which is what sent us looking at thread
      // pools and lock contention. Those were real and are fixed; this was the
      // rest of it, and no amount of work on the native side would have touched
      // it, because nothing was slow. The renderer was asleep.
      backgroundThrottling: false,
    },
  });

  const ignore = process.platform !== "darwin";
  mainWindow.webContents.setIgnoreMenuShortcuts(ignore);

  // Block new windows — open https:// URLs in the system browser instead.
  // Prevents a compromised renderer from spawning a window that inherits the preload.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith("https://")) shell.openExternal(url);
    return { action: "deny" };
  });

  // Block navigation away from the app URL.
  // Prevents the renderer from loading an external page inside the Electron window.
  mainWindow.webContents.on("will-navigate", (event, url) => {
    if (!url.startsWith(APP_ORIGIN)) event.preventDefault();
  });

  // Load from localhost if in development
  // Otherwise load index.html file
  mainWindow.loadURL(isDev ? "http://localhost:3000" : `file://${path.join(__dirname, "../build/index.html")}`);

  // Diagnostic logging for MAS/sandbox builds — writes to userData so we can
  // read it from ~/Library/Containers/co.zingo.pc/Data/Library/Application Support/Zingo PC/startup.log
  //
  // Declared out here rather than inside the block: the sandbox warning below
  // guards on `typeof log === "function"`, and a `const` inside the block is
  // not something that guard can see — so the warning it protects never
  // reached the log it was written for.
  let log = null;
  if (!isDev) {
    const logPath = path.join(app.getPath("userData"), "startup.log");
    const ts = () => new Date().toISOString();
    log = (msg) => {
      try {
        require("fs").appendFileSync(logPath, `${ts()} ${msg}\n`);
      } catch (_) {}
    };
    log(`=== startup bundleVersion=${app.getVersion()} ===`);
    mainWindow.webContents.on("did-start-loading", () => log("did-start-loading"));
    mainWindow.webContents.on("did-finish-load", () => log("did-finish-load OK"));
    mainWindow.webContents.on("did-fail-load", (_e, code, desc, url) =>
      log(`did-fail-load code=${code} desc=${desc} url=${url}`),
    );
    mainWindow.webContents.on("dom-ready", () => log("dom-ready"));
    mainWindow.webContents.on("render-process-gone", (_e, details) =>
      log(`render-process-gone reason=${details.reason} exitCode=${details.exitCode}`),
    );
    app.on("render-process-gone", (_e, _wc, details) =>
      log(`app render-process-gone reason=${details.reason} exitCode=${details.exitCode}`),
    );
    mainWindow.webContents.on("console-message", (_e, level, message, line, sourceId) => {
      const src = sourceId ? sourceId.split("/").slice(-1)[0] : "?";
      log(`console[${level}] ${src}:${line} ${message}`);
    });
  }

  menuLabels = { ...MENU_EN, ...cleanMenuLabels(settings.getSync("menuLabels")) };
  menuBuilder = new MenuBuilder(mainWindow);
  menuBuilder.buildMenu();

  if (sandboxDisabled) {
    // Only written in a packaged build, which is where the log exists.
    if (log) log("WARNING: Chromium sandbox disabled (unprivileged_userns_clone=0)");
    mainWindow.webContents.once("did-finish-load", () => {
      dialog.showMessageBox(mainWindow, {
        type: "warning",
        title: "Security Warning",
        message: "Chromium sandbox is disabled",
        detail:
          "Zingo PC is running without the Chromium process sandbox because your system " +
          "has user namespaces disabled (unprivileged_userns_clone=0).\n\n" +
          "This reduces the security isolation of the application. " +
          "For full security, install the .deb package instead of the AppImage — " +
          "it enables the sandbox automatically via the chrome-sandbox SUID helper.",
        buttons: ["OK"],
      });
    });
  }

  mainWindow.on("close", (event) => {
    // If we are clear to close, then return and allow everything to close
    if (proceedToClose) {
      return;
    }

    // If we're already waiting for close, don't allow another close event to actually close the window
    if (waitingForClose) {
      console.log("Waiting for close... Timeout in 10s");
      event.preventDefault();
      return;
    }

    waitingForClose = true;
    event.preventDefault();

    mainWindow.webContents.send("appquitting");

    // Failsafe: if the renderer doesn't respond within 3s, force quit.
    // Use app.exit(0) for the same reason as the appquitdone path — app.quit()
    // triggers the full Electron teardown which is slow and can crash the
    // InProc GPU cleanup on Electron 40. A 3s save_wallet_file is already
    // longer than what the user is comfortable waiting for at shutdown.
    setTimeout(() => {
      waitingForClose = false;
      proceedToClose = true;
      console.log("Timeout, quitting");
      app.exit(0);
    }, 3 * 1000);
  });

  // Open DevTools if in dev mode
  if (isDev) {
    mainWindow.webContents.openDevTools({ mode: "detach" });
  }
}

// "in-process-gpu" forced the GPU into the browser process — historically added
// in 2022 to work around an old issue, but in modern Electron + sandbox:true
// renderers it causes:
//   - Windows: blank white/blue windows (GPU paint never initializes)
//   - macOS:   shutdown crash in Chrome_InProcGpuThread (rust_png/fontations)
// Removing it puts Chromium back on its default out-of-process GPU.
// app.commandLine.appendSwitch("in-process-gpu");

// Windows/Linux cold start: the zcash: URI arrives via env var (set by the
// zingo-pc-uri.sh wrapper on Linux, which avoids passing it as a positional
// argv that Electron's runtime misinterprets as the app-module path) or as a
// direct argv entry on Windows.
if (process.platform !== "darwin") {
  const envUri = process.env.ZINGO_PC_URI;
  const coldStartUri =
    envUri && envUri.startsWith("zcash:") ? envUri : process.argv.find((a) => a.startsWith("zcash:"));
  if (coldStartUri) pendingZcashUri = coldStartUri;
}

// Resolves the on-disk path for a known data file.
// wallets.json lives in electron-json-storage's "storage" subdirectory; the rest
// are at the userData root.
function resolveDataFile(rootDir, name) {
  if (name === "wallets.json") return path.join(rootDir, "storage", "wallets.json");
  return path.join(rootDir, name);
}

function swapStorageDir(rootDir) {
  return path.join(rootDir, "swap-storage");
}

/** The per-wallet swap files a folder holds, if any. */
function listSwapFiles(dir) {
  try {
    return fs.readdirSync(dir).filter((name) => name.endsWith(SWAP_FILE_SUFFIX));
  } catch (_) {
    return [];
  }
}

/**
 * Bring another installation's swap history into this one.
 *
 * A file written in the portable format is copied as it is: its key comes from
 * the wallet, so it opens here as soon as that wallet does. A file in the old
 * installation-bound format is copied only if this installation can open it —
 * a Flatpak reading what the deb wrote through the same host keyring can, the
 * App Store build reading what the DMG build wrote cannot — because copying
 * bytes nobody here can decrypt would turn a swap history into an error where
 * it used to be a list. Either way it says which.
 *
 * `mode` is "replace" (what is here gives way to the other installation's) or
 * "merge". Merging record by record needs both sides open at once, which is
 * possible only for the old format; a portable file whose wallet is not the
 * open one cannot be read here at all, so "merge" keeps what is here and takes
 * only the wallets this installation has no file for.
 */
async function importSwapStorage(sourceDir, mode) {
  const srcDir = swapStorageDir(sourceDir);
  const destDir = swapStorageDir(app.getPath("userData"));
  const files = listSwapFiles(srcDir);

  if (files.length === 0) return { status: "nothing to import", wallets: 0 };

  let wallets = 0;
  let kept = 0;
  let unreadable = 0;

  const readLegacy = async (buffer) => {
    try {
      if (!(await safeStorage.isAsyncEncryptionAvailable())) return null;
      const { result } = await safeStorage.decryptStringAsync(buffer);
      return JSON.parse(result);
    } catch (_) {
      return null;
    }
  };

  for (const file of files) {
    const destFile = path.join(destDir, file);
    let incoming;
    try {
      incoming = await fs.promises.readFile(path.join(srcDir, file));
    } catch (_) {
      unreadable += 1;
      continue;
    }

    const portable = isV2(incoming);
    const incomingRecords = portable ? null : await readLegacy(incoming);

    if (!portable && incomingRecords === null) {
      // Encrypted by an installation whose key this one cannot reach.
      unreadable += 1;
      continue;
    }

    const haveOne = fs.existsSync(destFile);

    if (haveOne && mode === "merge") {
      const ours = portable
        ? null
        : await readLegacy(await fs.promises.readFile(destFile).catch(() => Buffer.alloc(0)));
      if (ours === null || incomingRecords === null) {
        // One of the two is sealed until its wallet is open. Ours stays.
        kept += 1;
        continue;
      }
      const merged = mergeSwapRecords(ours, incomingRecords);
      try {
        await fs.promises.mkdir(destDir, { recursive: true });
        await fs.promises.writeFile(destFile, await safeStorage.encryptStringAsync(JSON.stringify(merged.records)));
        wallets += 1;
      } catch (_) {
        unreadable += 1;
      }
      continue;
    }

    try {
      await fs.promises.mkdir(destDir, { recursive: true });
      await fs.promises.writeFile(destFile, incoming);
      wallets += 1;
    } catch (_) {
      unreadable += 1;
    }
  }

  if (wallets === 0) {
    if (unreadable > 0) return { status: "failed: encrypted by the other installation", wallets: 0 };
    return { status: kept > 0 ? "kept this installation's own" : "nothing to import", wallets: 0 };
  }

  const notes = [];
  if (kept > 0) notes.push(`${kept} kept`);
  if (unreadable > 0) notes.push(`${unreadable} unreadable`);
  return {
    status: `${mode === "replace" ? "replaced" : "merged"}: ${wallets} wallets${notes.length ? ` (${notes.join(", ")})` : ""}`,
    wallets,
  };
}

// One-shot migration from a previous DMG (non-sandboxed) install:
// copies settings.json / wallets.json / AddressBook.json into the MAS container.
// MAS sandbox cannot read the DMG userData silently — the user picks the folder
// via NSOpenPanel (the default path is pre-set so it's effectively one click).
async function maybeRunDmgToMasMigration() {
  if (process.platform !== "darwin" || !process.mas) return;

  const userData = app.getPath("userData");
  const marker = path.join(userData, ".dmg-migration-checked");
  const fileNames = ["settings.json", "wallets.json", "AddressBook.json"];

  if (fs.existsSync(marker)) return;

  // Container already has data: write the marker and skip (handles upgrades from
  // a prior MAS build that pre-dates this migration code).
  if (fileNames.some((f) => fs.existsSync(resolveDataFile(userData, f)))) {
    try {
      fs.writeFileSync(marker, new Date().toISOString());
    } catch (_) {}
    return;
  }

  const markChecked = () => {
    try {
      fs.writeFileSync(marker, new Date().toISOString());
    } catch (_) {}
  };
  const logMig = (msg) => {
    try {
      fs.appendFileSync(path.join(userData, "startup.log"), `${new Date().toISOString()} [migration] ${msg}\n`);
    } catch (_) {}
  };

  const { response: choice } = await dialog.showMessageBox(null, {
    type: "question",
    title: "Migrate from previous installation?",
    message: "Did you previously use Zingo PC?",
    detail:
      "If you used a previous version of Zingo PC (installed from the website's DMG), " +
      "click Migrate to import your wallets, address book, and settings.\n\n" +
      "If this is a fresh install, click Skip.",
    buttons: ["Migrate", "Skip"],
    defaultId: 0,
    cancelId: 1,
  });

  if (choice !== 0) {
    markChecked();
    logMig("user chose skip");
    return;
  }

  const realHome = path.join("/Users", os.userInfo().username);
  const defaultPath = path.join(realHome, "Library", "Application Support", "Zingo PC");

  while (true) {
    const { canceled, filePaths } = await dialog.showOpenDialog(null, {
      title: "Select your previous Zingo PC data folder",
      message: 'Select the "Zingo PC" folder inside ~/Library/Application Support and click "Open".',
      buttonLabel: "Open",
      defaultPath,
      properties: ["openDirectory"],
    });

    if (canceled || !filePaths || filePaths.length === 0) {
      markChecked();
      logMig("user cancelled folder picker");
      return;
    }

    const sourceDir = filePaths[0];

    if (path.resolve(sourceDir) === path.resolve(userData)) {
      await dialog.showMessageBox(null, {
        type: "warning",
        title: "Invalid folder",
        message: "Cannot migrate from the current installation's own folder.",
        detail: "Please select your previous DMG installation's data folder.",
        buttons: ["OK"],
      });
      continue;
    }

    const present = fileNames.filter((f) => fs.existsSync(resolveDataFile(sourceDir, f)));

    if (present.length === 0) {
      const { response: retry } = await dialog.showMessageBox(null, {
        type: "warning",
        title: "No Zingo PC data found",
        message: "Selected folder does not contain Zingo PC data.",
        detail:
          "None of settings.json, wallets.json or AddressBook.json was found. " +
          "Try selecting your previous Zingo PC data folder, or click Skip.",
        buttons: ["Try again", "Skip"],
        defaultId: 0,
        cancelId: 1,
      });
      if (retry !== 0) {
        markChecked();
        logMig("user gave up after empty folder");
        return;
      }
      continue;
    }

    const copied = [];
    const failed = [];
    for (const f of present) {
      try {
        const destPath = resolveDataFile(userData, f);
        fs.mkdirSync(path.dirname(destPath), { recursive: true });
        if (f === "settings.json") {
          // currentwalletid from the old install points to a wallet id that may not
          // exist in this install — null it so the app opens the first wallet found.
          const parsed = JSON.parse(fs.readFileSync(resolveDataFile(sourceDir, f), "utf8"));
          if (parsed && parsed.all && "currentwalletid" in parsed.all) {
            parsed.all.currentwalletid = null;
          }
          fs.writeFileSync(destPath, JSON.stringify(parsed));
        } else {
          fs.copyFileSync(resolveDataFile(sourceDir, f), destPath);
        }
        copied.push(f);
      } catch (err) {
        failed.push(`${f} (${err?.message ?? err})`);
      }
    }

    // The swaps the other installation holds, which no file above carries.
    // Re-encrypted under this installation’s key, so the App Store build —
    // whose sandbox cannot reach the keychain item the DMG build wrote — says
    // so rather than leaving behind bytes it could never open.
    const swaps = await importSwapStorage(sourceDir, "merge");
    if (swaps.wallets > 0) copied.push("swap history");
    else if (swaps.status.startsWith("failed")) failed.push(`swap history (${swaps.status.replace("failed: ", "")})`);
    markChecked();
    logMig(`from=${sourceDir} copied=${copied.join(",")} failed=${failed.join(",")}`);

    await dialog.showMessageBox(null, {
      type: copied.length > 0 ? "info" : "error",
      title: "Migration result",
      message: copied.length > 0 ? "Migration complete." : "Migration failed.",
      detail:
        (copied.length > 0 ? `Imported: ${copied.join(", ")}\n` : "") +
        (failed.length > 0 ? `Failed: ${failed.join(", ")}\n` : "") +
        "\nZingo PC will now ask for access to your Zcash wallet folder.",
      buttons: ["OK"],
    });

    return;
  }
}

// One-shot migration for a Flatpak install that follows a previous
// deb/AppImage (non-sandboxed) install. Flatpak redirects userData into its
// per-app sandbox (~/.var/app/co.zingo.pc/config/Zingo PC), so a fresh Flatpak
// starts with an EMPTY wallets.json even though the old ~/.config/Zingo PC data
// (and the .dat wallet files it points at) are intact. Unlike MAS, the manifest
// grants --filesystem=home, so we read the old folder directly (a confirm, not a
// folder picker). Only the deb/AppImage -> Flatpak direction is handled; the
// reverse is rare and intentionally left out. settings.json carries
// all.walletDirPath, so migrating it reconnects the app to the existing .dat
// wallet files (reachable via --filesystem=home) with no copy of the wallets.
async function maybeRunDebAppImageToFlatpakMigration() {
  if (process.platform !== "linux" || !process.env.FLATPAK_ID) return;

  const userData = app.getPath("userData");
  const marker = path.join(userData, ".flatpak-migration-checked");
  const fileNames = ["settings.json", "wallets.json", "AddressBook.json"];

  if (fs.existsSync(marker)) return;

  const markChecked = () => {
    try {
      fs.writeFileSync(marker, new Date().toISOString());
    } catch (_) {}
  };
  const logMig = (msg) => {
    try {
      fs.appendFileSync(path.join(userData, "startup.log"), `${new Date().toISOString()} [migration] ${msg}\n`);
    } catch (_) {}
  };

  // Sandbox already has data: nothing to import; mark and skip (also handles
  // upgrades from a prior Flatpak build predating this code).
  if (fileNames.some((f) => fs.existsSync(resolveDataFile(userData, f)))) {
    markChecked();
    return;
  }

  // The old non-sandbox location. os.userInfo().homedir is the real home from
  // the passwd db (reliable inside the Flatpak sandbox, where $HOME may differ).
  const sourceDir = path.join(os.userInfo().homedir, ".config", "Zingo PC");
  const present = fileNames.filter((f) => fs.existsSync(resolveDataFile(sourceDir, f)));

  // No previous data → fresh install; don't bother the user.
  if (present.length === 0) {
    markChecked();
    logMig(`no previous data at ${sourceDir}`);
    return;
  }

  const { response: choice } = await dialog.showMessageBox(null, {
    type: "question",
    title: "Import previous installation?",
    message: "A previous Zingo PC installation was found.",
    detail:
      "The Flatpak version stores its data in a separate location, so your wallets " +
      "from the deb/AppImage version are not visible yet. Click Import to bring over " +
      "your wallets, address book, and settings.\n\nIf this is a fresh install, click Skip.",
    buttons: ["Import", "Skip"],
    defaultId: 0,
    cancelId: 1,
  });

  if (choice !== 0) {
    markChecked();
    logMig("user chose skip");
    return;
  }

  const copied = [];
  const failed = [];
  for (const f of present) {
    try {
      const destPath = resolveDataFile(userData, f);
      fs.mkdirSync(path.dirname(destPath), { recursive: true });
      if (f === "settings.json") {
        // currentwalletid from the old install may point to an id we don't have
        // yet — null it so the app opens the first wallet found.
        const parsed = JSON.parse(fs.readFileSync(resolveDataFile(sourceDir, f), "utf8"));
        if (parsed && parsed.all && "currentwalletid" in parsed.all) {
          parsed.all.currentwalletid = null;
        }
        fs.writeFileSync(destPath, JSON.stringify(parsed));
      } else {
        fs.copyFileSync(resolveDataFile(sourceDir, f), destPath);
      }
      copied.push(f);
    } catch (err) {
      failed.push(`${f} (${err?.message ?? err})`);
    }
  }

  // The swaps the other installation holds, which no file above carries.
  // Re-encrypted under this installation’s key, so the App Store build —
  // whose sandbox cannot reach the keychain item the DMG build wrote — says
  // so rather than leaving behind bytes it could never open.
  const swaps = await importSwapStorage(sourceDir, "merge");
  if (swaps.wallets > 0) copied.push("swap history");
  else if (swaps.status.startsWith("failed")) failed.push(`swap history (${swaps.status.replace("failed: ", "")})`);
  markChecked();
  logMig(`from=${sourceDir} copied=${copied.join(",")} failed=${failed.join(",")}`);

  await dialog.showMessageBox(null, {
    type: copied.length > 0 ? "info" : "error",
    title: "Migration result",
    message: copied.length > 0 ? "Import complete." : "Import failed.",
    detail:
      (copied.length > 0 ? `Imported: ${copied.join(", ")}\n` : "") +
      (failed.length > 0 ? `Failed: ${failed.join(", ")}\n` : "") +
      "\nZingo PC will now use your previous wallets and settings.",
    buttons: ["OK"],
  });
}

// Create a new browser window by invoking the createWindow
// function once the Electron application is initialized.
// Install REACT_DEVELOPER_TOOLS as well if isDev
app.whenReady().then(async () => {
  /** settings.json, the address book and the swap records are the user's alone. */
  if (process.platform !== "win32") {
    try {
      fs.chmodSync(app.getPath("userData"), 0o700);
    } catch (e) {
      console.warn("[perm] chmod userData failed:", e?.message ?? e);
    }
  }

  // Register zcash: protocol handler at runtime.
  // - MAS: handled declaratively via protocols in package.json (sandbox forbids this call).
  // - Flatpak: handled declaratively via the manifest .desktop file (sandbox forbids this call).
  // - Windows/Linux packaged: the installer registers it, but calling this too doesn't hurt.
  // - Dev mode on any platform: needed because electron-builder hasn't run.
  const isInSandbox = process.mas || !!process.env.FLATPAK_ID;
  if (!isInSandbox) {
    if (process.defaultApp) {
      // Dev mode on Windows/Linux: register so URIs reach this instance via second-instance.
      // Skipped on macOS: cold-start doesn't work in dev anyway, and registering here would
      // overwrite the installed app's (DMG/TF) handler in the Launch Services database.
      if (process.platform !== "darwin") {
        app.setAsDefaultProtocolClient("zcash", process.execPath, [app.getAppPath()]);
      }
    } else {
      // On Linux, the packaged Electron binary treats any positional argument
      // as the app-module path (defaultApp mode), so passing the zcash: URI
      // directly as argv causes a crash.  Register the wrapper script instead;
      // it forwards the URI via the ZINGO_PC_URI env var and starts the binary
      // with no positional arguments.
      if (process.platform === "linux") {
        const wrapperPath = path.join(path.dirname(process.execPath), "resources", "zingo-pc-uri.sh");
        if (fs.existsSync(wrapperPath)) {
          app.setAsDefaultProtocolClient("zcash", wrapperPath);
        } else {
          app.setAsDefaultProtocolClient("zcash");
        }
      } else {
        app.setAsDefaultProtocolClient("zcash");
      }
    }
  }

  // Before a wallet opens Nym cannot carry the request, so this only warms the
  // registry from its cache.
  serverRegistry.load("main");

  if (isDev) {
    try {
      // v4: export nombrado
      const mod = await import("electron-devtools-installer");
      const installExtension = mod.installExtension ?? mod.default; // compat v3/v4
      const { REACT_DEVELOPER_TOOLS } = mod;

      if (typeof installExtension !== "function") {
        throw new TypeError("installExtension export not found");
      }

      const ext = await installExtension(REACT_DEVELOPER_TOOLS);
      console.log(`React DevTools instalado: ${ext?.name ?? ext}`);
    } catch (e) {
      console.warn("Devtools not installed (ok in prod):", e?.message ?? e);
    }
  }

  // CSP via HTTP headers — takes priority over the meta-tag in index.html.
  // Production is strict (no unsafe-inline). Dev keeps HMR working.
  const CSP_PRODUCTION = [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self'",
    "img-src 'self' data:",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'none'",
    "frame-src 'none'",
  ].join("; ");

  const CSP_DEVELOPMENT = [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "connect-src 'self' http://localhost:* ws://localhost:*",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'none'",
    "frame-src 'none'",
  ].join("; ");

  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    callback({
      responseHeaders: {
        ...details.responseHeaders,
        "Content-Security-Policy": [isDev ? CSP_DEVELOPMENT : CSP_PRODUCTION],
      },
    });
  });

  // Deny every renderer permission but one. Zingo PC uses no microphone,
  // geolocation, notifications, MIDI, USB, clipboard-read or any other
  // web-platform permission; the exception is the camera, video only, asked by
  // the app's own page, for reading a payment QR code in Send. The frames are
  // decoded in the renderer and never stored or sent. On macOS the OS asks the
  // user as well (camera:request-access below), and the MAS entitlement is
  // camera only.
  const fromAppPage = (url) =>
    typeof url === "string" && (isDev ? url.startsWith("http://localhost:3000") : url.startsWith("file://"));
  session.defaultSession.setPermissionRequestHandler((_webContents, permission, callback, details) => {
    const mediaTypes = (details && details.mediaTypes) || [];
    const cameraOnly = permission === "media" && mediaTypes.length > 0 && mediaTypes.every((type) => type === "video");
    callback(cameraOnly && details.isMainFrame !== false && fromAppPage(details.requestingUrl));
  });
  session.defaultSession.setPermissionCheckHandler(
    (_webContents, permission, requestingOrigin, details) =>
      permission === "media" &&
      (details && details.mediaType) === "video" &&
      fromAppPage(requestingOrigin || (details && details.requestingUrl)),
  );

  await maybeRunDmgToMasMigration();
  await maybeRunDebAppImageToFlatpakMigration();

  createWindow();
});

// Add a new listener that tries to quit the application when
// it no longer has any open windows. This listener is a no-op
// on macOS due to the operating system's window management behavior.
app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});

// Add a new listener that creates a new browser window only if
// when the application has no visible windows after being activated.
// For example, after launching the application for the first time,
// or re-launching the already running application.
app.on("activate", () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    createWindow();
  }
});

// The code above has been adapted from a starter example in the Electron docs:
// https://www.electronjs.org/docs/tutorial/quick-start#create-the-main-script-file
