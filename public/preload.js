// With sandbox: true on BrowserWindow, only a subset of Electron's API is available
// in the preload — `shell` and `clipboard` are NOT available here, so they are
// proxied to the main process via IPC (see ALLOWED_INVOKE below).
const { contextBridge, ipcRenderer } = require("electron");

// All native methods run in the main process — every call is an IPC round-trip.
// This allows sandbox:true on BrowserWindow and correct security-scoped bookmark handling.
const _ALL_NATIVE_METHODS = [
  // async, no params
  "save_wallet_file",
  "check_save_error",
  "get_latest_block_wallet",
  "get_value_transfers",
  "poll_sync",
  "run_sync",
  "pause_sync",
  "stop_sync",
  "status_sync",
  "background_run_sync",
  "background_poll_sync",
  "background_sync_caught_up",
  "background_stop_sync",
  "background_save",
  "background_close",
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
  "shield",
  "confirm",
  "decline",
  "preview_shield",
  "drain_orchard_to_ironwood",
  "drain_status",
  "get_ironwood_activation_height",
  "plan_orchard_drain",
  // private Ironwood migration (parts/buckets engine), no params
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
  // sync no-param (become async via IPC)
  "deinitialize",
  "get_developer_donation_address",
  "get_zennies_for_zingo_donation_address",
  // async with params
  "get_latest_block_server",
  "change_server",
  "get_lightd_info_server",
  "parse_address",
  "check_my_address",
  "parse_ufvk",
  "get_messages",
  "zec_price",
  "remove_transaction",
  "get_spendable_balance_with_address",
  "create_new_unified_address",
  "set_config_wallet_to_prod",
  "send",
  "preview_send",
  "send_all_shielded_funds",
  "preview_send_all_shielded_funds",
  "send_swap_deposit",
  "resume_swap_deposit",
  "pending_swap_deposit",
  "delete_wallet",
  "start_ironwood_migration",
  "reschedule_parts",
  "execute_due_parts",
  // sync with params (become async via IPC)
  "wallet_exists",
  "locate_wallet",
  "wallet_path",
  "init_new",
  "init_from_seed",
  "init_from_ufvk",
  "init_from_b64",
  "background_open",
];

const nativeForRenderer = {};
for (const method of _ALL_NATIVE_METHODS) {
  nativeForRenderer[method] = (...args) => ipcRenderer.invoke(`native:${method}`, ...args);
}

// Allowed IPC channels that main → renderer can push.
const ALLOWED_RECEIVE = new Set([
  "about",
  "payuri",
  "blockexplorer",
  "fiatcurrency",
  "seed",
  "rescan",
  "syncallwallets",
  "addnewwallet",
  "settingswallet",
  "deletewallet",
  "appquitting",
  "appsecurity",
  "syncall-settings",
  "change-wallet-dir",
  "import-data",
  "mixnet-status",
  "mixnet-settings",
  "insight",
  "shield",
  "opensettings",
  "language",
  "backupseed",
  "migration",
]);

// Allowed IPC channels that renderer → main can invoke/send.
const ALLOWED_INVOKE = new Set([
  "menu:labels",
  "menu:migration",
  "loadSettings",
  "saveSettings",
  "wallets:all",
  "wallets:get",
  "wallets:add",
  "wallets:update",
  "wallets:setAddressTags",
  "wallets:setSavedBalance",
  "wallets:setOrder",
  "wallets:refreshSavedAddress",
  "wallets:backfillSavedAddresses",
  "wallets:remove",
  "wallets:clear",
  "get-app-data-path",
  "get-pending-uri",
  "apprestart",
  "appquitdone",
  "auth:check",
  // Reading a payment QR with the camera, in Send.
  "camera:request-access",
  "auth:verify",
  "spend:authorize",
  "secrets:reveal",
  "wallet:fingerprint",
  "power:keep-awake",
  "wallet-dir:request",
  "fs:existsSync",
  "fs:mkdir",
  "fs:writeFile",
  "fs:readFile",
  "shell:openExternal",
  "shell:openPaymentUri",
  "clipboard:writeText",
  "wallet-dir:change",
  "wallet-dir:path",
  "import:scan",
  "import:apply",
  "zns:resolve",
  "zns:events",
  "servers:fetchList",
  "fiat:fetch",
  "updates:latest",
  "save-png",
  "mixnet:get-status",
  "mixnet:doctor-state",
  "mixnet:restart",
  // The swap store's encrypted-at-rest persistence. Encryption happens in
  // main, with a key derived from the wallet the records belong to, so they
  // move with it (public/swapCrypto.js).
  "swapStorage:get",
  "swapStorage:set",
  "swapStorage:remove",
  // The swap layer's outbound HTTP, allowlisted by host in main.
  "swapHttp:request",
  // Token logos, returned as data URIs so img-src need not be widened.
  "swapLogo:get",
]);

contextBridge.exposeInMainWorld("electronAPI", {
  native: nativeForRenderer,
  isSandboxed: process.platform === "darwin" && process.mas === true,
  // Flatpak, sandboxed too: Import Data is offered there as on the Mac App Store.
  isFlatpak: !!(process.env && process.env.FLATPAK_ID),

  clipboard: {
    writeText: (text) => ipcRenderer.invoke("clipboard:writeText", text),
  },

  shell: {
    openExternal: (url) => {
      // Only allow https:// URLs to prevent protocol injection.
      // Main process re-validates as defense in depth.
      if (typeof url === "string" && url.startsWith("https://")) {
        return ipcRenderer.invoke("shell:openExternal", url);
      }
    },
    // A payment link for another wallet. Main validates the scheme and shape.
    openPaymentUri: (uri) => ipcRenderer.invoke("shell:openPaymentUri", uri),
  },

  ipcRenderer: {
    // Returns the way to cancel the subscription, and that return is the whole
    // point of it.
    //
    // contextBridge proxies every function that crosses the boundary, so the
    // object this side registers is never the object the renderer holds. A
    // renderer calling off() with its own callback asks the emitter to remove
    // something it has never seen, which it does not do and does not complain
    // about: the listener stays, the next mount adds another, and eventually
    // the emitter says eleven have accumulated.
    //
    // The disposer is made here, closing over the exact function registered
    // here. Nothing has to be matched, so nothing can fail to match.
    on: (channel, listener) => {
      if (!ALLOWED_RECEIVE.has(channel)) {
        return () => {};
      }
      const registered = (...args) => listener(...args);
      ipcRenderer.on(channel, registered);
      return () => ipcRenderer.off(channel, registered);
    },
    invoke: (channel, ...args) => {
      if (ALLOWED_INVOKE.has(channel)) {
        return ipcRenderer.invoke(channel, ...args);
      }
      return Promise.reject(new Error(`IPC channel not allowed: ${channel}`));
    },
    send: (channel, ...args) => {
      if (ALLOWED_INVOKE.has(channel)) {
        ipcRenderer.send(channel, ...args);
      }
    },
  },

  fs: {
    existsSync: (p) => ipcRenderer.invoke("fs:existsSync", p),
    promises: {
      mkdir: (p, opts) => ipcRenderer.invoke("fs:mkdir", p, opts),
      writeFile: (p, data) => ipcRenderer.invoke("fs:writeFile", p, data),
      readFile: (p) => ipcRenderer.invoke("fs:readFile", p),
    },
  },
});
