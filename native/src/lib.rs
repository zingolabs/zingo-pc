#[macro_use]
extern crate lazy_static;

#[cfg(target_os = "macos")]
extern "C" {
    fn check_mac_auth_available() -> std::ffi::c_int;
    fn verify_mac_auth_sync(reason: *const std::ffi::c_char) -> std::ffi::c_int;
    fn start_security_scoped_access(
        bookmark_b64: *const std::ffi::c_char,
        refreshed_out: *mut std::ffi::c_char,
        refreshed_cap: std::ffi::c_int,
    ) -> std::ffi::c_int;
}

mod background;
#[cfg(test)]
mod lock_discipline_tests;

/// How long a single indexer request may take before it is abandoned.
const INDEXER_REQUEST_TIMEOUT: std::time::Duration = std::time::Duration::from_secs(30);

static WALLET_BASE_DIR: once_cell::sync::OnceCell<std::path::PathBuf> = once_cell::sync::OnceCell::new();

/// How much room a refreshed security-scoped bookmark gets, base64 encoded.
#[cfg(target_os = "macos")]
const REFRESHED_BOOKMARK_CAP: usize = 16 * 1024;

use neon::prelude::*;

use std::num::NonZeroU32;
use std::sync::RwLock;
use std::fs::remove_file;
use std::any::Any;
use std::panic::{self, PanicHookInfo, UnwindSafe};
use std::backtrace::Backtrace;
use std::sync::Once;
use std::sync::Mutex;
use once_cell::sync::Lazy;

use bip0039::Mnemonic;
use json::object;

use zcash_address::unified::{Container, Encoding, Ufvk};
use zcash_keys::address::Address;
use zcash_keys::keys::UnifiedFullViewingKey;
use zip32::AccountId;
use zingolib::wallet::migration::{MigrationParams, MigrationPhase, SigningStrategy, plan_hash};
use zingolib::lightclient::migrate::{
    BatchProgressHandle, ImmediateMigrationPhase, ImmediateMigrationProgressHandle, SplitStep,
};
use zcash_protocol::consensus::{NetworkType, NetworkUpgrade, Parameters};

use pepper_sync::config::SyncConfig;
use pepper_sync::config::{PerformanceLevel, TransparentAddressDiscovery};
use pepper_sync::keys::transparent;
use pepper_sync::wallet::{KeyIdInterface, SyncMode};
use pepper_sync::error::{SyncModeError, SyncRecoveryObservables};
use zingolib::config::{ChainType, ClientConfig, WalletConfig, construct_indexer_uri};
use zingolib::data::PollReport;
use zingolib::lightclient::LightClient;
use zingolib::lightclient::error::{LightClientError, SendError};
use zingolib::utils::{conversion::address_from_str, conversion::txid_from_hex_encoded_str};
use zingolib::wallet::keys::unified::{ReceiverSelection, UnifiedKeyStore};
use zingolib::wallet::keys::WalletAddressRef;
use zingolib::wallet::WalletSettings;
use zingolib::perspective::sync_progress::{SessionReport, SyncProgress};
use zingolib::data::receivers::Receivers;
use zcash_address::ZcashAddress;
use zcash_protocol::{value::Zatoshis};
use tokio::runtime::Runtime;
use zcash_protocol::memo::MemoBytes;
use zingolib::data::receivers::transaction_request_from_receivers;
use zingolib::mixnet::ExitNodeId;
use zingolib::wallet::transparent::OpReturnData;
use zingolib::ActivationHeights;
use zl_netutils::{GrpcIndexer, Indexer};

// Minimal `log` backend so zingolib's log records surface instead of vanishing
// (nothing registered a logger before, so every log::warn!/info! was dropped —
// including the migration path's "skipping part N: <SkipReason>" that explains
// why a part won't broadcast). Writes to stderr; run the app from a terminal to
// read it. Kept quiet by default: warnings/errors always, and info only from the
// migration modules, so a normal sync doesn't flood the console.
struct StderrLogger;

impl log::Log for StderrLogger {
    fn enabled(&self, meta: &log::Metadata) -> bool {
        meta.level() <= log::Level::Info
    }

    fn log(&self, record: &log::Record) {
        let keep = record.level() <= log::Level::Warn || record.target().contains("migrat");
        if keep {
            eprintln!("[zingolib {} {}] {}", record.level(), record.target(), record.args());
        }
    }

    fn flush(&self) {}
}

static STDERR_LOGGER: StderrLogger = StderrLogger;

#[neon::main]
fn main(mut cx: ModuleContext) -> NeonResult<()> {
    install_panic_hook_once();
    // Install once; a second module init (unlikely) just keeps the first.
    let _ = log::set_logger(&STDERR_LOGGER).map(|()| log::set_max_level(log::LevelFilter::Info));

    cx.export_function("set_wallet_base_dir", set_wallet_base_dir)?;
    cx.export_function("start_security_scoped_access", neon_start_security_scoped_access)?;
    cx.export_function("deinitialize", deinitialize)?;
    cx.export_function("wallet_exists", wallet_exists)?;
    cx.export_function("locate_wallet", locate_wallet)?;
    cx.export_function("wallet_path", wallet_path)?;
    cx.export_function("init_new", init_new)?;
    cx.export_function("init_from_seed", init_from_seed)?;
    cx.export_function("init_from_ufvk", init_from_ufvk)?;
    cx.export_function("init_from_b64", init_from_b64)?;
    cx.export_function("save_wallet_file", save_wallet_file)?;
    cx.export_function("check_save_error", check_save_error)?;
    cx.export_function("get_developer_donation_address", get_developer_donation_address)?;
    cx.export_function("get_zennies_for_zingo_donation_address", get_zennies_for_zingo_donation_address)?;
    cx.export_function("get_seed", get_seed)?;
    cx.export_function("get_ufvk", get_ufvk)?;
    cx.export_function("get_latest_block_server", get_latest_block_server)?;
    cx.export_function("get_lightd_info_server", get_lightd_info_server)?;
    cx.export_function("get_latest_block_wallet", get_latest_block_wallet)?;
    cx.export_function("get_value_transfers", get_value_transfers)?;
    cx.export_function("poll_sync", poll_sync)?;
    cx.export_function("run_sync", run_sync)?;
    cx.export_function("pause_sync", pause_sync)?;
    cx.export_function("stop_sync", stop_sync)?;
    cx.export_function("status_sync", status_sync)?;
    cx.export_function("background_open", background::open)?;
    cx.export_function("background_run_sync", background::run_sync)?;
    cx.export_function("background_poll_sync", background::poll_sync)?;
    cx.export_function("background_sync_caught_up", background::sync_caught_up)?;
    cx.export_function("background_stop_sync", background::stop_sync)?;
    cx.export_function("background_save", background::save)?;
    cx.export_function("background_close", background::close)?;
    cx.export_function("run_rescan", run_rescan)?;
    cx.export_function("info_server", info_server)?;
    cx.export_function("wallet_kind", wallet_kind)?;
    cx.export_function("parse_address", parse_address)?;
    cx.export_function("check_my_address", check_my_address)?;
    cx.export_function("parse_ufvk", parse_ufvk)?;
    cx.export_function("get_version", get_version)?;
    cx.export_function("get_messages", get_messages)?;
    cx.export_function("get_balance", get_balance)?;
    cx.export_function("get_total_memobytes_to_address", get_total_memobytes_to_address)?;
    cx.export_function("get_total_value_to_address", get_total_value_to_address)?;
    cx.export_function("get_total_spends_to_address", get_total_spends_to_address)?;
    cx.export_function("zec_price_over_mixnet", zec_price_over_mixnet)?;
    cx.export_function("mixnet_fetch", mixnet_fetch)?;
    cx.export_function("mixnet_status", mixnet_status)?;
    cx.export_function("detach_mixnet", detach_mixnet)?;
    cx.export_function("mixnet_doctor_snapshot", mixnet_doctor_snapshot)?;
    cx.export_function("mixnet_probe_tunnel", mixnet_probe_tunnel)?;
    cx.export_function("mixnet_probe_direct", mixnet_probe_direct)?;
    cx.export_function("attach_mixnet", attach_mixnet)?;
    cx.export_function("stop_mixnet", stop_mixnet)?;
    cx.export_function("drain_orchard_to_ironwood", drain_orchard_to_ironwood)?;
    cx.export_function("drain_status", drain_status)?;
    cx.export_function("get_ironwood_activation_height", get_ironwood_activation_height)?;
    cx.export_function("plan_orchard_drain", plan_orchard_drain)?;
    cx.export_function("plan_ironwood_migration", plan_ironwood_migration)?;
    cx.export_function("start_ironwood_migration", start_ironwood_migration)?;
    cx.export_function("continue_note_splitting", continue_note_splitting)?;
    cx.export_function("reschedule_parts", reschedule_parts)?;
    cx.export_function("migration_status", migration_status)?;
    cx.export_function("reconcile_migration", reconcile_migration)?;
    cx.export_function("broadcast_due_parts", broadcast_due_parts)?;
    cx.export_function("auto_broadcast_if_due", auto_broadcast_if_due)?;
    cx.export_function("catch_up_migration", catch_up_migration)?;
    cx.export_function("migrate_to_ironwood", migrate_to_ironwood)?;
    cx.export_function("cancel_ironwood_migration", cancel_ironwood_migration)?;
    cx.export_function("execute_due_parts", execute_due_parts)?;
    cx.export_function("execute_due_parts_status", execute_due_parts_status)?;
    cx.export_function("remove_transaction", remove_transaction)?;
    cx.export_function("get_spendable_balance_with_address", get_spendable_balance_with_address)?;
    cx.export_function("get_spendable_balance_total", get_spendable_balance_total)?;
    cx.export_function("set_option_wallet", set_option_wallet)?;
    cx.export_function("get_unified_addresses", get_unified_addresses)?;
    cx.export_function("get_transparent_addresses", get_transparent_addresses)?;
    cx.export_function("create_new_unified_address", create_new_unified_address)?;
    cx.export_function("create_new_transparent_address", create_new_transparent_address)?;
    cx.export_function("derive_refund_address", derive_refund_address)?;
    cx.export_function("reserve_refund_address", reserve_refund_address)?;
    cx.export_function("get_wallet_save_required", get_wallet_save_required)?;
    cx.export_function("set_config_wallet_to_test", set_config_wallet_to_test)?;
    cx.export_function("set_config_wallet_to_prod", set_config_wallet_to_prod)?;
    cx.export_function("get_config_wallet_performance", get_config_wallet_performance)?;
    cx.export_function("get_wallet_version", get_wallet_version)?;
    cx.export_function("send", send)?;
    cx.export_function("send_swap_deposit", send_swap_deposit)?;
    cx.export_function("resume_swap_deposit", resume_swap_deposit)?;
    cx.export_function("pending_swap_deposit", pending_swap_deposit)?;
    cx.export_function("shield", shield)?;
    cx.export_function("clear_proposal", clear_proposal)?;
    cx.export_function("confirm", confirm)?;
    cx.export_function("delete_wallet", delete_wallet)?;

    #[cfg(target_os = "windows")]
    cx.export_function("checkWindowsHello", check_windows_hello)?;
    #[cfg(target_os = "windows")]
    cx.export_function("verifyWindowsUser", verify_windows_user)?;

    #[cfg(target_os = "macos")]
    cx.export_function("checkMacAuth", check_mac_auth)?;
    #[cfg(target_os = "macos")]
    cx.export_function("verifyMacUser", verify_mac_user)?;

    Ok(())
}

// Returns "available", "not_configured", or "not_supported".
// Uses .get() (blocking) — the availability check is fast and shows no UI.
#[cfg(target_os = "windows")]
fn check_windows_hello(mut cx: FunctionContext) -> JsResult<JsString> {
    use windows::Security::Credentials::UI::{UserConsentVerifier, UserConsentVerifierAvailability};

    let status = std::panic::catch_unwind(|| {
        match UserConsentVerifier::CheckAvailabilityAsync() {
            Ok(op) => match op.get() {
                Ok(s) if s == UserConsentVerifierAvailability::Available => "available",
                Ok(s) if s == UserConsentVerifierAvailability::NotConfiguredForUser => "not_configured",
                _ => "not_supported",
            },
            Err(_) => "not_supported",
        }
    });

    Ok(cx.string(status.unwrap_or("not_supported")))
}

// Returns a Promise<{success: boolean}> after showing the Windows Hello prompt.
// Runs on a background thread so the UI prompt does not block the Node event loop.
#[cfg(target_os = "windows")]
fn verify_windows_user(mut cx: FunctionContext) -> JsResult<JsPromise> {
    use windows::Security::Credentials::UI::{UserConsentVerificationResult, UserConsentVerifier};
    use windows::core::HSTRING;

    let reason: String = cx.argument::<JsString>(0)?.value(&mut cx);
    let channel = cx.channel();
    let (deferred, promise) = cx.promise();

    std::thread::spawn(move || {
        let success = std::panic::catch_unwind(|| {
            let h = HSTRING::from(reason.as_str());
            match UserConsentVerifier::RequestVerificationAsync(&h) {
                Ok(op) => match op.get() {
                    Ok(r) => r == UserConsentVerificationResult::Verified,
                    Err(_) => false,
                },
                Err(_) => false,
            }
        })
        .unwrap_or(false);

        deferred.settle_with(&channel, move |mut cx| {
            let obj = cx.empty_object();
            let v = cx.boolean(success);
            obj.set(&mut cx, "success", v)?;
            Ok(obj)
        });
    });

    Ok(promise)
}

#[cfg(target_os = "macos")]
fn check_mac_auth(mut cx: FunctionContext) -> JsResult<JsString> {
    let available = unsafe { check_mac_auth_available() != 0 };
    Ok(cx.string(if available { "available" } else { "not_supported" }))
}

#[cfg(target_os = "macos")]
fn verify_mac_user(mut cx: FunctionContext) -> JsResult<JsPromise> {
    use std::ffi::CString;

    let reason: String = cx.argument::<JsString>(0)?.value(&mut cx);
    let channel = cx.channel();
    let (deferred, promise) = cx.promise();

    std::thread::spawn(move || {
        let c_reason = CString::new(reason.as_str())
            .unwrap_or_else(|_| CString::new("Authenticate").unwrap());
        let success = unsafe { verify_mac_auth_sync(c_reason.as_ptr()) != 0 };

        deferred.settle_with(&channel, move |mut cx| {
            let obj = cx.empty_object();
            let v = cx.boolean(success);
            obj.set(&mut cx, "success", v)?;
            Ok(obj)
        });
    });

    Ok(promise)
}

#[derive(Debug, thiserror::Error)]
pub enum ZingolibError {
    #[error("Error: Lightclient is not initialized")]
    LightclientNotInitialized,
    #[error("Error: Lightclient lock poisoned")]
    LightclientLockPoisoned,
    #[error("Error: panic: {0}")]
    Panic(String),
    #[error("Error: saving wallet: {0}")]
    Save(String),
    #[error("Error: initializing wallet: {0}")]
    Init(String),
    #[error("Error: sync: {0}")]
    Sync(String),
    #[error("Error: rescan: {0}")]
    Rescan(String),
    #[error("Error: read: {0}")]
    Read(String),
}

pub fn with_panic_guard<T, F>(f: F) -> Result<T, ZingolibError>
where
    F: FnOnce() -> Result<T, ZingolibError> + UnwindSafe,
{
    install_panic_hook_once();
    match panic::catch_unwind(f) {
        Ok(res) => res,
        Err(payload) => Err(ZingolibError::Panic(format_panic_text(payload))),
    }
}

#[derive(Clone, Default)]
struct PanicReport {
    msg: String,
    file: Option<String>,
    line: Option<u32>,
    col:  Option<u32>,
    backtrace: Option<String>,
}

static LAST_PANIC: Lazy<Mutex<PanicReport>> =
    Lazy::new(|| Mutex::new(PanicReport::default()));

fn set_last_panic(report: PanicReport) {
    if let Ok(mut r) = LAST_PANIC.lock() {
        *r = report;
    }
}

fn take_last_panic() -> PanicReport {
    if let Ok(mut r) = LAST_PANIC.lock() {
        let out = r.clone();
        *r = PanicReport::default();
        out
    } else {
        PanicReport::default()
    }
}

static PANIC_HOOK_ONCE: Once = Once::new();

fn install_panic_hook_once() {
    PANIC_HOOK_ONCE.call_once(|| {
        panic::set_hook(Box::new(|info: &PanicHookInfo<'_>| {
            let payload = if let Some(s) = info.payload().downcast_ref::<&str>() {
                (*s).to_string()
            } else if let Some(s) = info.payload().downcast_ref::<String>() {
                s.clone()
            } else {
                info.to_string()
            };

            let (file, line, col) = info.location()
                .map(|l| (Some(l.file().to_string()), Some(l.line()), Some(l.column())))
                .unwrap_or((None, None, None));

            let bt = Backtrace::force_capture().to_string();

            set_last_panic(PanicReport {
                msg: payload,
                file, line, col,
                backtrace: Some(bt),
            });
        }));
    });
}

fn clean_backtrace(bt_raw: &str) -> String {
    const DROP: &[&str] = &[
        "<unknown>"
    ];

    let mut out = String::new();

    for line in bt_raw.lines() {
        let l = line.trim();
        if l.is_empty() { continue; }
        if DROP.iter().any(|d| l.contains(d)) { continue; }

        out.push_str(line);
        out.push('\n');
    }

    out
}

fn format_panic_text(payload: Box<dyn Any + Send>) -> String {
    let rpt = take_last_panic();

    let fallback = if let Some(s) = payload.downcast_ref::<&str>() {
        (*s).to_string()
    } else if let Some(s) = payload.downcast_ref::<String>() {
        s.clone()
    } else {
        "unknown panic payload".to_string()
    };

    let mut out = String::new();

    if let (Some(f), Some(l), Some(c)) = (rpt.file.as_ref(), rpt.line, rpt.col) {
        out.push_str(&format!("{f}:{l}:{c}: "));
    }
    if !rpt.msg.is_empty() {
        out.push_str(&rpt.msg);
    } else {
        out.push_str(&fallback);
    }

    if let Some(bt) = rpt.backtrace {
        let cleaned = clean_backtrace(&bt);
        if !cleaned.is_empty() {
            out.push_str("\nBacktrace:\n");
            out.push_str(&cleaned);
        }
    }

    out
}

// We'll use a MUTEX to store a global lightclient instance,
// so we don't have to keep creating it. We need to store it here, in rust
// because we can't return such a complex structure back to JS
lazy_static! {
    static ref LIGHTCLIENT: RwLock<Option<LightClient>> = RwLock::new(None);
}

// A clone of the active drain's live-progress handle, grabbed before the drain
// takes the wallet write lock. Read by `drain_status()` without the client lock,
// so the "executing" screen can poll progress while the drain (which holds the
// lock across its whole run) is in flight. Follows the LAST_PANIC global pattern.
static DRAIN_PROGRESS: Lazy<Mutex<Option<ImmediateMigrationProgressHandle>>> = Lazy::new(|| Mutex::new(None));

// A clone of the active execute_due_parts batch's live-progress handle, read by
// execute_due_parts_status() without the client lock. Same pattern as DRAIN_PROGRESS.
static BATCH_PROGRESS: Lazy<Mutex<Option<BatchProgressHandle>>> = Lazy::new(|| Mutex::new(None));

lazy_static! {
    pub static ref RT: Runtime = tokio::runtime::Runtime::new().unwrap();
}

fn with_lightclient_write<F, R>(f: F) -> R
where
    F: FnOnce(&mut Option<LightClient>) -> R,
{
    let mut guard = match LIGHTCLIENT.write() {
        Ok(g) => g,
        Err(poisoned) => {
            log::warn!("LIGHTCLIENT RwLock poisoned; recovering and clearing poison");
            let g = poisoned.into_inner();
            LIGHTCLIENT.clear_poison();
            g
        }
    };
    f(&mut guard)
}

/// Ends the outgoing client's sync session before the client is dropped.
///
/// Dropping a `LightClient` does not end its sync engine: the engine runs as a
/// detached task on `RT`, and the handle the client holds only detaches it when
/// it goes. Until continuous sync that was invisible, because an engine reached
/// the chain tip and returned on its own; now it never does. Every wallet this
/// session opened — a server change is one, and each opens the wallet again —
/// left its engine scanning a wallet nobody reads any more, and talking to the
/// server the user had just walked away from, for as long as the app stayed up.
///
/// Setting the mode is all it takes: the engine reads it on its next tick and
/// winds itself down, so no one has to wait here for it.
fn retire_client(slot: &Option<LightClient>) {
    if let Some(outgoing) = slot {
        // `SyncNotRunning` is the ordinary case — a client that never synced,
        // or one whose engine has already ended.
        let _ = outgoing.stop_sync();
    }
}

fn reset_lightclient() {
    with_lightclient_write(|slot| {
        retire_client(slot);
        *slot = None;
    });
}

fn store_client(lightclient: LightClient) -> Result<(), ZingolibError> {
    with_lightclient_write(|slot| {
        retire_client(slot);
        *slot = Some(lightclient);
    });
    Ok(())
}

/// Sets the wallet base directory, answering false when one was already set.
fn set_wallet_base_dir(mut cx: FunctionContext) -> JsResult<JsBoolean> {
    let path_str = cx.argument::<JsString>(0)?.value(&mut cx);
    let stored = WALLET_BASE_DIR.set(std::path::PathBuf::from(path_str)).is_ok();
    Ok(cx.boolean(stored))
}

fn neon_start_security_scoped_access(mut cx: FunctionContext) -> JsResult<JsObject> {
    let out = cx.empty_object();
    #[cfg(target_os = "macos")]
    {
        let bookmark_b64 = cx.argument::<JsString>(0)?.value(&mut cx);
        let c_str = match std::ffi::CString::new(bookmark_b64) {
            Ok(s) => s,
            Err(_) => {
                let refused = cx.boolean(false);
                out.set(&mut cx, "ok", refused)?;
                return Ok(out);
            }
        };
        let mut refreshed = vec![0u8; REFRESHED_BOOKMARK_CAP];
        let status = unsafe {
            start_security_scoped_access(
                c_str.as_ptr(),
                refreshed.as_mut_ptr() as *mut std::ffi::c_char,
                REFRESHED_BOOKMARK_CAP as std::ffi::c_int,
            )
        };
        let granted = cx.boolean(status != 0);
        out.set(&mut cx, "ok", granted)?;
        if status == 2 {
            let end = refreshed.iter().position(|b| *b == 0).unwrap_or(refreshed.len());
            if let Ok(text) = std::str::from_utf8(&refreshed[..end]) {
                let text = cx.string(text);
                out.set(&mut cx, "refreshed", text)?;
            }
        }
        return Ok(out);
    }
    #[cfg(not(target_os = "macos"))]
    {
        let granted = cx.boolean(true);
        out.set(&mut cx, "ok", granted)?;
        Ok(out)
    }
}

// Builds the pieces shared by every wallet-construction entry point: a
// `ClientConfigBuilder` primed with chain type, wallet dir/name and (unless
// Offline) the indexer URI, plus the resolved `WalletSettings` and the parsed
// lightwalletd URI. Each caller finishes the config by calling
// `.set_wallet_config(..)` with the variant it needs (NewSeed / MnemonicPhrase
// / Ufvk / Read) before `.build()`.
fn construct_uri_load_config(
    uri: String,
    chain_hint: String,
    performance_level: String,
    min_confirmations: f64,
    wallet_name: String,
) -> Result<(zingolib::config::ClientConfigBuilder, WalletSettings, http::Uri), ZingolibError> {
    // if uri is empty -> Offline Mode.
    let lightwalletd_uri = construct_indexer_uri(uri.clone())
        .map_err(|e| ZingolibError::Init(format!("Invalid server uri: {e}")))?;

    let chaintype = match chain_hint.as_str() {
        "main" => ChainType::Mainnet,
        "test" => ChainType::Testnet,
        "regtest" => ChainType::Regtest(ActivationHeights::default()),
        _ => return Err(ZingolibError::Init("Not a valid chain hint!".to_string())),
    };
    let performancetype = match performance_level.as_str() {
        "Maximum" => PerformanceLevel::Maximum,
        "High" => PerformanceLevel::High,
        "Medium" => PerformanceLevel::Medium,
        "Low" => PerformanceLevel::Low,
        _ => return Err(ZingolibError::Init("Not a valid performance level!".to_string())),
    };
    let wallet_dir = WALLET_BASE_DIR.get().cloned().map(|mut dir| {
        match chaintype {
            ChainType::Testnet => { dir.push("testnet3"); dir }
            ChainType::Regtest(_) => { dir.push("regtest"); dir }
            ChainType::Mainnet => dir,
        }
    });

    let wallet_settings = WalletSettings {
        sync_config: SyncConfig {
            // The gap limit decides how far past the last address in use the
            // scan keeps looking. At 1 a wallet whose owner skipped an address
            // stops there and misses everything beyond it, which is the fault
            // Arlo reported. The default looks ten ahead; what made 1 tempting
            // was the cost of the discovery pass, and continuous sync pays that
            // once per session rather than once per launch.
            transparent_address_discovery: TransparentAddressDiscovery::default(),
            performance_level: performancetype,
            // Continuous sync (zingolib ADR 0051): reaching the tip leaves the
            // engine running, checking for new blocks, instead of returning and
            // waiting to be launched again. It is what zingolib defaults to,
            // written here so this app says what it wants rather than
            // inheriting it.
            shutdown_on_completion: false,
        },
        // `min_confirmations` comes from the renderer through IPC. Reject 0 (and
        // anything that casts to 0 — negatives, NaN, fractional values <1) instead
        // of unwrapping, which would panic and abort the wallet process.
        min_confirmations: NonZeroU32::try_from(min_confirmations as u32)
            .map_err(|_| ZingolibError::Init("min_confirmations must be >= 1".to_string()))?,
    };

    let mut builder = ClientConfig::builder()
        .set_chain_type(chaintype)
        .set_wallet_name(wallet_name);
    if let Some(dir) = wallet_dir {
        builder = builder.set_wallet_dir(dir);
    }
    // Empty uri means Offline Mode: leave the indexer unset so the resulting
    // LightClient starts offline (no network traffic on construction).
    if !uri.is_empty() {
        builder = builder.set_indexer_uri(lightwalletd_uri.clone());
    }

    Ok((builder, wallet_settings, lightwalletd_uri))
}

// reset lightclient
fn deinitialize(mut cx: FunctionContext) -> JsResult<JsString> {
    reset_lightclient();

    Ok(cx.string("OK"))
}

/// Where the wallet named `wallet_name` is looked for now, and whether it is
/// there and at `last_known_path`, the path it was last opened from. The
/// renderer says so when a wallet cannot be found, instead of a bare ENOENT.
fn locate_wallet(mut cx: FunctionContext) -> JsResult<JsString> {
    let server_uri = cx.argument::<JsString>(0)?.value(&mut cx);
    let chain_hint = cx.argument::<JsString>(1)?.value(&mut cx);
    let performance_level = cx.argument::<JsString>(2)?.value(&mut cx);
    let min_confirmations = cx.argument::<JsNumber>(3)?.value(&mut cx);
    let wallet_name = cx.argument::<JsString>(4)?.value(&mut cx);
    let last_known_path = cx.argument::<JsString>(5)?.value(&mut cx);

    let res: Result<String, ZingolibError> = with_panic_guard(|| {
        let (builder, _wallet_settings, _lightwalletd_uri) =
            construct_uri_load_config(server_uri, chain_hint, performance_level, min_confirmations, wallet_name)?;
        let config = builder
            .set_wallet_config(WalletConfig::Read)
            .build()
            .map_err(|e| ZingolibError::Init(cause_chain(&e)))?;
        let path = config.get_wallet_path();
        Ok(object! {
            "path" => path.display().to_string(),
            "exists" => path.exists(),
            "last_known_exists" => !last_known_path.is_empty() && std::path::Path::new(&last_known_path).is_file(),
        }
        .pretty(2))
    });

    match res {
        Ok(v) => Ok(cx.string(v)),
        Err(e) => cx.throw_error(e.to_string()),
    }
}

/// The file the open wallet was read from, which the renderer keeps as the
/// wallet's last known path.
fn wallet_path(mut cx: FunctionContext) -> JsResult<JsString> {
    let res = with_initialized_lightclient_read(|lightclient| Ok(lightclient.wallet_path().display().to_string()));
    match res {
        Ok(v) => Ok(cx.string(v)),
        Err(e) => cx.throw_error(e.to_string()),
    }
}

// Check if there is an existing wallet
fn wallet_exists(mut cx: FunctionContext) -> JsResult<JsBoolean> {
    let server_uri = cx.argument::<JsString>(0)?.value(&mut cx);
    let chain_hint = cx.argument::<JsString>(1)?.value(&mut cx);
    let performance_level = cx.argument::<JsString>(2)?.value(&mut cx);
    let min_confirmations = cx.argument::<JsNumber>(3)?.value(&mut cx);
    let wallet_name = cx.argument::<JsString>(4)?.value(&mut cx);

    let res: Result<bool, ZingolibError> = with_panic_guard(|| {
        let (builder, _wallet_settings, _lightwalletd_uri) = construct_uri_load_config(
            server_uri.clone(),
            chain_hint.clone(),
            performance_level.clone(),
            min_confirmations,
            wallet_name.clone(),
        )?;

        let config = builder
            .set_wallet_config(WalletConfig::Read)
            .build()
            .map_err(|e| ZingolibError::Init(cause_chain(&e)))?;
        Ok(config.get_wallet_path().exists())
    });

    match res {
        Ok(v) => Ok(cx.boolean(v)),
        Err(e) => cx.throw_error(e.to_string()),
    }
}

// Create a new wallet and return the seed for the newly created wallet.
fn init_new(mut cx: FunctionContext) -> JsResult<JsString> {
    let server_uri = cx.argument::<JsString>(0)?.value(&mut cx);
    let chain_hint = cx.argument::<JsString>(1)?.value(&mut cx);
    let performance_level = cx.argument::<JsString>(2)?.value(&mut cx);
    let min_confirmations = cx.argument::<JsNumber>(3)?.value(&mut cx);
    let wallet_name = cx.argument::<JsString>(4)?.value(&mut cx);

    let res: Result<String, ZingolibError> = with_panic_guard(|| {
        reset_lightclient();
        let (builder, wallet_settings, lightwalletd_uri) =
            construct_uri_load_config(server_uri, chain_hint, performance_level, min_confirmations, wallet_name)?;
        // Fetch the current chain tip from the server; the NewSeed wallet
        // derives its birthday from this height (chain_height - 100).
        let chain_height = RT.block_on(async move {
            // `GetClientError::Transport` is `transparent` over tonic's
            // `transport::Error`, whose Display is the bare words "transport
            // error" — the DNS/TLS/refused-connection cause that names what
            // actually failed lives in `source()`.
            let mut indexer = GrpcIndexer::new(lightwalletd_uri)
                .await
                .map_err(|e| cause_chain(&e))?;
            indexer
                .get_latest_block(INDEXER_REQUEST_TIMEOUT)
                .await
                .map(|block_id| block_id.height as u32)
                .map_err(|e| cause_chain(&e))
        })
        .map_err(ZingolibError::Init)?;
        let config = builder
            .set_wallet_config(WalletConfig::NewSeed {
                no_of_accounts: NonZeroU32::try_from(1).expect("hard-coded integer"),
                chain_height,
                wallet_settings,
            })
            .build()
            .map_err(|e| ZingolibError::Init(cause_chain(&e)))?;
        let mut lightclient = match RT.block_on(async { LightClient::new(config, false).await }) {
            Ok(l) => l,
            Err(e) => return Err(ZingolibError::Init(cause_chain(&e))),
        };
        // save the wallet file here
        RT.block_on(async { lightclient.save_task().await });
        let _ = store_client(lightclient);

        opened_wallet_string()
    });

    match res {
        Ok(v) => Ok(cx.string(v)),
        Err(e) => cx.throw_error(e.to_string()),
    }
}

// Restore a wallet from the seed phrase
fn init_from_seed_string(
    seed: String,
    birthday: f64,
    server_uri: String,
    chain_hint: String,
    performance_level: String,
    min_confirmations: f64,
    wallet_name: String,
) -> Result<String, ZingolibError> {
    with_panic_guard(|| {
        reset_lightclient();
        let (builder, wallet_settings, _lightwalletd_uri) =
            construct_uri_load_config(server_uri, chain_hint, performance_level, min_confirmations, wallet_name)?;
        // Validate the phrase up front to surface a specific error before any
        // config/disk work; the resolved phrase is then handed to the wallet.
        let mnemonic = Mnemonic::<bip0039::English>::from_phrase(seed)
            .map_err(|e| ZingolibError::Init(cause_chain(&e)))?;
        let config = builder
            .set_wallet_config(WalletConfig::MnemonicPhrase {
                mnemonic_phrase: mnemonic.phrase().to_string(),
                no_of_accounts: NonZeroU32::try_from(1).expect("hard-coded integer"),
                birthday: birthday as u32,
                wallet_settings,
            })
            .build()
            .map_err(|e| ZingolibError::Init(cause_chain(&e)))?;
        let mut lightclient = match RT.block_on(async { LightClient::new(config, false).await }) {
            Ok(l) => l,
            Err(e) => return Err(ZingolibError::Init(cause_chain(&e))),
        };
        // save the wallet file here
        RT.block_on(async { lightclient.save_task().await });
        let _ = store_client(lightclient);

        opened_wallet_string()
    })
}

fn init_from_seed(mut cx: FunctionContext) -> JsResult<JsString> {
    let seed = cx.argument::<JsString>(0)?.value(&mut cx);
    let birthday = cx.argument::<JsNumber>(1)?.value(&mut cx);
    let server_uri = cx.argument::<JsString>(2)?.value(&mut cx);
    let chain_hint = cx.argument::<JsString>(3)?.value(&mut cx);
    let performance_level = cx.argument::<JsString>(4)?.value(&mut cx);
    let min_confirmations = cx.argument::<JsNumber>(5)?.value(&mut cx);
    let wallet_name = cx.argument::<JsString>(6)?.value(&mut cx);

    match init_from_seed_string(
        seed,
        birthday,
        server_uri,
        chain_hint,
        performance_level,
        min_confirmations,
        wallet_name,
    ) {
        Ok(v) => Ok(cx.string(v)),
        Err(e) => cx.throw_error(e.to_string()),
    }
}

fn init_from_ufvk(mut cx: FunctionContext) -> JsResult<JsString> {
    let ufvk = cx.argument::<JsString>(0)?.value(&mut cx);
    let birthday = cx.argument::<JsNumber>(1)?.value(&mut cx);
    let server_uri = cx.argument::<JsString>(2)?.value(&mut cx);
    let chain_hint = cx.argument::<JsString>(3)?.value(&mut cx);
    let performance_level = cx.argument::<JsString>(4)?.value(&mut cx);
    let min_confirmations = cx.argument::<JsNumber>(5)?.value(&mut cx);
    let wallet_name = cx.argument::<JsString>(6)?.value(&mut cx);

    let res: Result<String, ZingolibError> = with_panic_guard(|| {
        reset_lightclient();
        let (builder, wallet_settings, _lightwalletd_uri) =
            construct_uri_load_config(server_uri, chain_hint, performance_level, min_confirmations, wallet_name)?;
        let config = builder
            .set_wallet_config(WalletConfig::Ufvk {
                ufvk,
                birthday: birthday as u32,
                wallet_settings,
            })
            .build()
            .map_err(|e| ZingolibError::Init(cause_chain(&e)))?;
        let mut lightclient = match RT.block_on(async { LightClient::new(config, false).await }) {
            Ok(l) => l,
            Err(e) => return Err(ZingolibError::Init(cause_chain(&e))),
        };
        // save the wallet file here
        RT.block_on(async { lightclient.save_task().await });
        let _ = store_client(lightclient);

        opened_wallet_string()
    });

    match res {
        Ok(v) => Ok(cx.string(v)),
        Err(e) => cx.throw_error(e.to_string()),
    }
}

/// Opens the wallet file `config` names and starts its save task.
fn open_wallet_file(config: zingolib::config::ClientConfig) -> Result<LightClient, ZingolibError> {
    let mut lightclient = match RT.block_on(async { LightClient::new(config, false).await }) {
        Ok(l) => l,
        Err(e) => return Err(ZingolibError::Init(cause_chain(&e))),
    };

    // A wallet opened here carries the gap limit it was created with, and
    // every wallet this app made until now was made with 1: the scan stops
    // one address past the last one in use, so an owner who skipped an
    // address loses sight of everything beyond it. Raised to the default
    // on open, never lowered, so a wallet that already looks further keeps
    // doing so.
    RT.block_on(async {
        let mut wallet = lightclient.wallet().write().await;
        let wanted = TransparentAddressDiscovery::default().gap_limit;
        if wallet.wallet_settings.sync_config.transparent_address_discovery.gap_limit < wanted {
            wallet.wallet_settings.sync_config.transparent_address_discovery.gap_limit = wanted;
            wallet.mark_dirty();
        }
    });

    // save the wallet file here
    RT.block_on(async { lightclient.save_task().await });
    Ok(lightclient)
}

fn init_from_b64(mut cx: FunctionContext) -> JsResult<JsString> {
    let server_uri = cx.argument::<JsString>(0)?.value(&mut cx);
    let chain_hint = cx.argument::<JsString>(1)?.value(&mut cx);
    let performance_level = cx.argument::<JsString>(2)?.value(&mut cx);
    let min_confirmations = cx.argument::<JsNumber>(3)?.value(&mut cx);
    let wallet_name = cx.argument::<JsString>(4)?.value(&mut cx);

    let res: Result<String, ZingolibError> = with_panic_guard(|| {
        let (builder, _wallet_settings, _lightwalletd_uri) =
            construct_uri_load_config(server_uri, chain_hint, performance_level, min_confirmations, wallet_name)?;
        // Read the existing wallet file from disk (Read variant).
        let config = builder
            .set_wallet_config(WalletConfig::Read)
            .build()
            .map_err(|e| ZingolibError::Init(cause_chain(&e)))?;
        // Before the wallet that was open is let go: a refusal here leaves it
        // where it was.
        background::refuse_a_file_it_holds(&config.get_wallet_path())?;
        reset_lightclient();
        let lightclient = open_wallet_file(config)?;
        let _ = store_client(lightclient);

        opened_wallet_string()
    });

    match res {
        Ok(v) => Ok(cx.string(v)),
        Err(e) => cx.throw_error(e.to_string()),
    }
}

fn write_to_path(wallet_path: &std::path::Path, bytes: &[u8]) -> std::io::Result<()> {
    let temp_wallet_path: std::path::PathBuf = wallet_path.with_extension(
        wallet_path
            .extension()
            .map(|e| format!("{}.tmp", e.to_string_lossy()))
            .unwrap_or_else(|| "tmp".to_string()),
    );
    let file = std::fs::OpenOptions::new()
        .create(true)
        .truncate(true)
        .write(true)
        .open(&temp_wallet_path)
        .map_err(|e| std::io::Error::new(e.kind(), format!("open temp {:?}: {}", temp_wallet_path, e)))?;

    let mut writer = std::io::BufWriter::new(file);
    std::io::Write::write_all(&mut writer, bytes)
        .map_err(|e| std::io::Error::new(e.kind(), format!("write temp {:?}: {}", temp_wallet_path, e)))?;

    let file = writer.into_inner()
        .map_err(|e| std::io::Error::other(format!("into_inner: {}", e)))?;

    file.sync_all()
        .map_err(|e| std::io::Error::new(e.kind(), format!("sync temp {:?}: {}", temp_wallet_path, e)))?;

    std::fs::rename(&temp_wallet_path, wallet_path)
        .map_err(|e| std::io::Error::new(e.kind(), format!("rename {:?} -> {:?}: {}", temp_wallet_path, wallet_path, e)))?;

    #[cfg(unix)]
    {
        if let Some(parent) = wallet_path.parent() {
            let wallet_dir = std::fs::File::open(parent)
                .map_err(|e| std::io::Error::new(e.kind(), format!("open dir {:?}: {}", parent, e)))?;
            wallet_dir.sync_all()
                .map_err(|e| std::io::Error::new(e.kind(), format!("sync dir {:?}: {}", parent, e)))?;
        }
    }

    Ok(())
}

/// Writes `lightclient`'s wallet to its file.
fn save_wallet_report(lightclient: &mut LightClient) -> Result<String, ZingolibError> {
    // Failures travel on the typed error channel; only benign
    // status strings (which never begin with "error") cross on
    // the data channel, so no success can resemble a failure.
    RT.block_on(async move {
        let wallet_path = lightclient.wallet_path();
        let mut wallet = lightclient.wallet().write().await;
        match wallet.save() {
            Ok(Some(wallet_bytes)) => {
                write_to_path(&wallet_path, &wallet_bytes)
                    .map_err(|e| ZingolibError::Save(format!("writing wallet file: {e}")))?;
                Ok(format!("Wallet saved successfully. Size: {} bytes.", wallet_bytes.len()))
            }
            Ok(None) => Ok("Wallet is empty. Nothing to save.".to_string()),
            Err(e) => Err(ZingolibError::Save(cause_chain(&e))),
        }
    })
}

fn save_wallet_file(mut cx: FunctionContext) -> JsResult<JsPromise> {
    spawn_promise(&mut cx, move || -> Result<String, ZingolibError> {
        with_initialized_lightclient(save_wallet_report)
    })
}

fn check_save_error(mut cx: FunctionContext) -> JsResult<JsPromise> {
    spawn_promise(&mut cx, move || -> Result<String, ZingolibError> {
        with_initialized_lightclient(|lightclient| {
            RT.block_on(async move {
                match lightclient.check_save_error().await {
                    Ok(()) => Ok(String::new()),
                    Err(e) => Err(ZingolibError::Save(format!(
                        "save failed. {}\nRestarting save task...",
                        cause_chain(&e)
                    ))),
                }
            })
        })
    })
}

// FFI-exposed but currently has no JS caller. Reserved for an upcoming UI
// feature; review input validation here when the JS caller is wired up.
fn get_developer_donation_address(mut cx: FunctionContext) -> JsResult<JsString> {
    let res: Result<String, ZingolibError> = with_panic_guard(|| {
        let resp = zingolib::DEVELOPER_DONATION_ADDRESS.to_string();

        Ok(resp)
    });

    match res {
        Ok(v) => Ok(cx.string(v)),
        Err(e) => cx.throw_error(e.to_string()),
    }
}

// FFI-exposed but currently has no JS caller. Reserved for an upcoming UI
// feature; review input validation here when the JS caller is wired up.
fn get_zennies_for_zingo_donation_address(mut cx: FunctionContext) -> JsResult<JsString> {
    let res: Result<String, ZingolibError> = with_panic_guard(|| {
        let resp = zingolib::ZENNIES_FOR_ZINGO_DONATION_ADDRESS.to_string();

        Ok(resp)
    });

    match res {
        Ok(v) => Ok(cx.string(v)),
        Err(e) => cx.throw_error(e.to_string()),
    }
}

/// What creating, restoring or opening a wallet answers: the birthday, and the
/// height it was raised from when zingolib raised it. Never the seed or the
/// viewing key; those are read only on request (secrets:reveal).
fn opened_wallet_string() -> Result<String, ZingolibError> {
    with_initialized_lightclient_read(|lightclient| {
        RT.block_on(async move {
            let wallet = lightclient.wallet().read().await;
            let mut answer = object! {
                "birthday" => u32::from(wallet.birthday())
            };
            if let Some(from) = wallet.birthday_adjusted_from() {
                answer["birthday_adjusted_from"] = u32::from(from).into();
            }
            Ok(answer.pretty(2).to_string())
        })
    })
}

fn get_seed_string() -> Result<String, ZingolibError> {
    with_initialized_lightclient_read(|lightclient| {
        RT.block_on(async move {
            let wallet = lightclient.wallet().read().await;
            match wallet.recovery_info() {
                Some(recovery_info) => serde_json::to_string_pretty(&recovery_info).map_err(|e| {
                    ZingolibError::Read(format!("get seed: failed to serialize. {e}"))
                }),
                None => Err(ZingolibError::Read(
                    "get seed: no mnemonic found. wallet loaded from key.".to_string(),
                )),
            }
        })
    })
}

fn get_seed(mut cx: FunctionContext) -> JsResult<JsPromise> {
    spawn_promise(&mut cx, get_seed_string)
}

// Reads, so it takes the read lock. It held the write one, which put it behind
// every other holder for no reason it needed: the swap store binds off this
// call on a wallet switch, exactly when sync is starting and contending, and
// the wait showed up as a wallet's swaps arriving late enough to look missing.
fn get_ufvk_string() -> Result<String, ZingolibError> {
    with_initialized_lightclient_read(|lightclient| {
        RT.block_on(async move {
            let wallet = lightclient.wallet().read().await;
            let ufvk: UnifiedFullViewingKey = wallet
                .unified_key_store
                .get(&AccountId::ZERO)
                .expect("account 0 must always exist")
                .try_into()
                .map_err(|e: zingolib::wallet::error::KeyError| {
                    ZingolibError::Read(cause_chain(&e))
                })?;
            let mut answer = object! {
                "ufvk" => zingolib::wallet::keys::unified::encode_ufvk(&ufvk, &wallet.chain_type()),
                "birthday" => u32::from(wallet.birthday())
            };
            // As the seed path's RecoveryInfo does: the height the wallet held
            // before zingolib raised it to Sapling activation, when it did.
            if let Some(from) = wallet.birthday_adjusted_from() {
                answer["birthday_adjusted_from"] = u32::from(from).into();
            }
            Ok(answer.pretty(2).to_string())
        })
    })
}

fn get_ufvk(mut cx: FunctionContext) -> JsResult<JsPromise> {
    spawn_promise(&mut cx, get_ufvk_string)
}

/// Flattens an error and everything it was caused by into one line.
///
/// `thiserror`'s `#[from]` variants print their own label and nothing else, so
/// a cause three levels down never reaches the log. The sync failure this was
/// written for is exactly that: `SyncError` prints "server error",
/// `ServerError` under it prints "server request failed", and the
/// `tonic::Status` under *that* — the only one that names the gRPC code and
/// what the server actually said — prints nothing, because nobody asks it to.
/// `to_string()` returns the least useful of the three.
///
/// A wallet that could not sync against a server answering `get_latest_block`
/// in 140ms told us "sync: server error" every five seconds for an hour, which
/// is indistinguishable from every other server failure there is.
///
/// Causes left to right, joined with an arrow — the same shape the mixnet
/// surface already uses for its `cause_chain`.
fn cause_chain(error: &dyn std::error::Error) -> String {
    let mut chain = vec![error.to_string()];
    let mut cause = error.source();
    while let Some(source) = cause {
        let text = source.to_string();
        // Some errors print their own cause and also expose it through
        // `source()`. Walking both then says everything twice — "zero-valued
        // transparent outputs are disallowed by consensus ← zero-valued
        // transparent outputs are disallowed by consensus" — which reads as a
        // fault in the reporting rather than the report. A layer that adds
        // nothing to the one above it is not worth a segment.
        if !chain.last().is_some_and(|last| last.contains(&text)) {
            chain.push(text);
        }
        cause = source.source();
    }
    chain.join(" ← ")
}

#[cfg(test)]
mod cause_chain_tests {
    use super::cause_chain;

    // The three-level shape this exists for: pepper-sync's `SyncError` wrapping
    // `ServerError` wrapping the `tonic::Status` that names what went wrong.
    // Each outer level's Display prints only its own label.
    #[derive(Debug, thiserror::Error)]
    #[error("status: Unavailable, message: \"connection refused\"")]
    struct Status;

    #[derive(Debug, thiserror::Error)]
    #[error("server request failed")]
    struct RequestFailed(#[from] Status);

    #[derive(Debug, thiserror::Error)]
    #[error("server error")]
    struct ServerError(#[from] RequestFailed);

    #[test]
    fn the_chain_reaches_the_cause_that_to_string_hides() {
        let error = ServerError(RequestFailed(Status));
        assert_eq!(
            error.to_string(),
            "server error",
            "the outermost label is all Display gives, which is the problem"
        );
        assert_eq!(
            cause_chain(&error),
            "server error ← server request failed ← status: Unavailable, message: \"connection refused\"",
        );
    }

    // A wrapper that prints its own cause and also exposes it. Walking both
    // would say everything twice.
    #[derive(Debug, thiserror::Error)]
    #[error("outer: {0}")]
    struct Echoing(#[from] Status);

    #[test]
    fn a_layer_that_repeats_its_cause_earns_no_segment() {
        assert_eq!(
            cause_chain(&Echoing(Status)),
            "outer: status: Unavailable, message: \"connection refused\"",
        );
    }

    #[test]
    fn an_error_with_no_cause_reads_as_itself() {
        assert_eq!(cause_chain(&Status), "status: Unavailable, message: \"connection refused\"");
    }
}

/// Runs `work` off the JS thread and settles the returned promise with its
/// answer.
///
/// The reason this is not `cx.task` — which is shorter and does the same thing
/// — is that `cx.task` schedules on libuv's thread pool, and that pool holds
/// **four** threads. Every endpoint here blocks its thread for the whole of a
/// wallet operation, so four blocked calls are enough to leave nothing for the
/// fifth, whatever the fifth is: a balance, a status, the server health probe
/// that needs no wallet lock at all.
///
/// Measured, not deduced. A wallet whose sync held the exclusive lock for 55
/// seconds queued four calls behind it, and the health probe against a server
/// answering in 180ms was billed 40.6 seconds — finishing 166ms after the sync
/// released, because that is when a thread came free. The green light was not
/// reporting the server. It was reporting our own queue.
///
/// Raising `UV_THREADPOOL_SIZE` does not fix it: libuv reads that when it
/// creates the pool, which is during Electron's boot, before any of the app's
/// own JavaScript runs. Setting it from the main script is measurably inert,
/// and there is nowhere to set it for an installed .exe.
///
/// So the work goes to tokio's blocking pool instead — hundreds of threads,
/// the same runtime these endpoints already block on, and nothing to do with
/// libuv. `verify_windows_user` and `verify_mac_user` have always settled
/// their promises this way; this is that pattern, named.
///
/// It does not shorten a single call. A sync that holds the lock for a minute
/// still holds it. What it stops is one slow endpoint taking every other
/// endpoint down with it.
fn spawn_promise<'a, C, F>(cx: &mut C, work: F) -> JsResult<'a, JsPromise>
where
    C: Context<'a>,
    F: FnOnce() -> Result<String, ZingolibError> + Send + 'static,
{
    let (deferred, promise) = cx.promise();
    let channel = cx.channel();
    RT.spawn_blocking(move || {
        let answer = work();
        deferred.settle_with(&channel, move |mut cx| match answer {
            Ok(msg) => Ok(cx.string(msg)),
            Err(err) => cx.throw_error(err.to_string()),
        });
    });
    Ok(promise)
}

/// Runs `f` against the initialized global lightclient under the exclusive
/// lock, with the two infrastructure failures mapped to their typed variants.
///
/// Every endpoint that changes the wallet goes through here rather than
/// spelling out the guard: fifty-three sites each wrote their own, so which
/// lock an endpoint took was a fact you had to read the body to learn.
///
/// Taking the exclusive lock is a promise that the work inside is short.
/// Network work does not belong here — hold this across a request and every
/// other endpoint waits for the timeout, which is exactly how a wallet freezes
/// for a minute while the server it is talking to answers other processes in
/// a tenth of a second. Do the slow part outside, take this to commit.
fn with_initialized_lightclient<T, F>(f: F) -> Result<T, ZingolibError>
where
    F: FnOnce(&mut LightClient) -> Result<T, ZingolibError> + std::panic::UnwindSafe,
{
    with_panic_guard(|| {
        let mut guard = LIGHTCLIENT
            .write()
            .map_err(|_| ZingolibError::LightclientLockPoisoned)?;
        match &mut *guard {
            Some(lightclient) => f(lightclient),
            None => Err(ZingolibError::LightclientNotInitialized),
        }
    })
}

/// Shared-lock sibling, for endpoints that only read wallet state.
///
/// They answer concurrently with each other, which the exclusive lock forbade:
/// a balance could not be read while a status was being read. The type is what
/// keeps this honest — the closure gets `&LightClient`, so an endpoint that
/// needs to mutate cannot compile against it.
///
/// It does not rescue them from a writer. A reader still waits for whoever
/// holds the exclusive lock, so this is worth having and is not on its own a
/// cure for an endpoint that keeps that lock across a network call.
fn with_initialized_lightclient_read<T, F>(f: F) -> Result<T, ZingolibError>
where
    F: FnOnce(&LightClient) -> Result<T, ZingolibError> + std::panic::UnwindSafe,
{
    with_panic_guard(|| {
        let guard = LIGHTCLIENT
            .read()
            .map_err(|_| ZingolibError::LightclientLockPoisoned)?;
        match &*guard {
            Some(lightclient) => f(lightclient),
            None => Err(ZingolibError::LightclientNotInitialized),
        }
    })
}

fn get_latest_block_server(mut cx: FunctionContext) -> JsResult<JsPromise> {
    let server_uri = cx.argument::<JsString>(0)?.value(&mut cx);

    spawn_promise(&mut cx, move || -> Result<String, ZingolibError> {
        with_panic_guard(|| {
            let lightwalletd_uri: http::Uri = match server_uri.parse() {
                Ok(uri) => uri,
                Err(e) => {
                    return Err(ZingolibError::Read(format!("failed to parse uri. {e}")));
                }
            };
            match RT.block_on(async move {
                // "transport error" alone says nothing about which server
                // the user typed is unreachable, or why. Walk the chain.
                let mut indexer = GrpcIndexer::new(lightwalletd_uri)
                    .await
                    .map_err(|e| cause_chain(&e))?;
                indexer
                    .get_latest_block(INDEXER_REQUEST_TIMEOUT)
                    .await
                    .map_err(|e| cause_chain(&e))
            }) {
                Ok(block_id) => Ok(block_id.height.to_string()),
                Err(e) => Err(ZingolibError::Read(e)),
            }
        })
    })
}

/// The lightd info of any server, without a wallet: what the Server panel's
/// custom test reads to tell the user which network a typed URI is on.
fn get_lightd_info_server(mut cx: FunctionContext) -> JsResult<JsPromise> {
    let server_uri = cx.argument::<JsString>(0)?.value(&mut cx);

    spawn_promise(&mut cx, move || -> Result<String, ZingolibError> {
        with_panic_guard(|| {
            let lightwalletd_uri: http::Uri = match server_uri.parse() {
                Ok(uri) => uri,
                Err(e) => {
                    return Err(ZingolibError::Read(format!("failed to parse uri. {e}")));
                }
            };
            match RT.block_on(async move {
                let mut indexer = GrpcIndexer::new(lightwalletd_uri)
                    .await
                    .map_err(|e| cause_chain(&e))?;
                indexer
                    .get_lightd_info(INDEXER_REQUEST_TIMEOUT)
                    .await
                    .map_err(|e| cause_chain(&e))
            }) {
                Ok(info) => Ok(serde_json::json!({
                    "version": info.version,
                    "vendor": info.vendor,
                    "chain_name": info.chain_name,
                    "block_height": info.block_height,
                    "sapling_activation_height": info.sapling_activation_height,
                    "consensus_branch_id": info.consensus_branch_id,
                })
                .to_string()),
                Err(e) => Err(ZingolibError::Read(e)),
            }
        })
    })
}

fn get_latest_block_wallet_string() -> Result<String, ZingolibError> {
    with_initialized_lightclient_read(|lightclient| {
        Ok(RT.block_on(async move {
            let wallet = lightclient.wallet().read().await;
            object! { "height" => json::JsonValue::from(wallet.sync_state.last_known_chain_height().map_or(0, u32::from))}.pretty(2)
        }))
    })
}

fn get_latest_block_wallet(mut cx: FunctionContext) -> JsResult<JsPromise> {
    spawn_promise(&mut cx, get_latest_block_wallet_string)
}

fn get_value_transfers_string() -> Result<String, ZingolibError> {
    with_initialized_lightclient_read(|lightclient| {
        RT.block_on(async move {
            match lightclient
                .wallet()
                .read()
                .await
                .value_transfers(true)
                .await
            {
                Ok(value_transfers) => Ok(json::JsonValue::from(value_transfers).pretty(2)),
                Err(e) => Err(ZingolibError::Read(cause_chain(&e))),
            }
        })
    })
}

fn get_value_transfers(mut cx: FunctionContext) -> JsResult<JsPromise> {
    spawn_promise(&mut cx, get_value_transfers_string)
}

/// What zingolib recommends doing about a failed sync, as a stable token.
///
/// The library classifies every sync failure into one of three, and the three
/// want different things from this app: a dropped connection is worth retrying
/// against the same server, a server returning data the wallet cannot use is
/// worth trying elsewhere, and the rest needs the user. Reading the token is
/// how the renderer tells them apart — the alternative is matching on the
/// error's prose, which is how a wallet ends up retrying a server that will
/// never work for it.
fn recovery_token(recovery: SyncRecoveryObservables) -> &'static str {
    match recovery {
        SyncRecoveryObservables::MaybeRecoverableServer => "maybe_recoverable_server",
        SyncRecoveryObservables::ServerUnavailable => "server_unavailable",
        SyncRecoveryObservables::Abort => "abort",
    }
}

/// Where `lightclient`'s sync session stands, as the renderer reads it.
fn poll_sync_report(lightclient: &mut LightClient) -> Result<String, ZingolibError> {
    match lightclient.poll_sync() {
        PollReport::NoHandle => Ok("Sync task has not been launched.".to_string()),
        PollReport::NotReady => Ok("Sync task is not complete.".to_string()),
        PollReport::Ready(result) => match result {
            Ok(sync_result) => {
                Ok(json::object! { "sync_complete" => json::JsonValue::from(SessionReport::from(sync_result)) }
                    .pretty(2))
            }
            // A failed session crosses on the data channel rather than
            // as a throw, because the verdict travels with it and a
            // thrown string has nowhere to carry one.
            Err(e) => Ok(json::object! {
                "sync_failed" => json::object! {
                    "recovery" => recovery_token(e.recovery_recommendation()),
                    "reason" => cause_chain(&e),
                }
            }
            .pretty(2)),
        },
        // A panicked sync task is a bug, not a server to retry or switch
        // away from, so it halts the cycle like any failure that holds.
        PollReport::Panicked(text) => Ok(json::object! {
            "sync_failed" => json::object! {
                "recovery" => recovery_token(SyncRecoveryObservables::Abort),
                "reason" => format!("the sync task panicked: {text}"),
            }
        }
        .pretty(2)),
    }
}

fn poll_sync(mut cx: FunctionContext) -> JsResult<JsPromise> {
    spawn_promise(&mut cx, move || -> Result<String, ZingolibError> {
        with_initialized_lightclient(poll_sync_report)
    })
}

/// Launches `lightclient`'s sync session, or resumes it when it is paused.
fn launch_sync(lightclient: &mut LightClient) -> Result<String, ZingolibError> {
    if lightclient.sync_mode() == SyncMode::Paused {
        // resume_sync can race: sync_mode() was Paused a moment
        // ago but the task may have advanced before we got here.
        // Return the error typed instead of `expect` — panicking
        // would poison the client's lock.
        match lightclient.resume_sync() {
            Ok(_) => Ok("Resuming sync task...".to_string()),
            Err(e) => Err(ZingolibError::Sync(cause_chain(&e))),
        }
    } else {
        RT.block_on(async move {
            match lightclient.sync().await {
                Ok(_) => Ok("Launching sync task...".to_string()),
                // Launching is idempotent: a concurrent launch
                // means the desired state — a running sync —
                // already holds, so it reports as status, not
                // failure.
                Err(LightClientError::SyncModeError(
                    SyncModeError::SyncAlreadyRunning,
                )) => Ok("Sync task already running.".to_string()),
                Err(e) => Err(ZingolibError::Sync(cause_chain(&e))),
            }
        })
    }
}

fn run_sync(mut cx: FunctionContext) -> JsResult<JsPromise> {
    spawn_promise(&mut cx, move || -> Result<String, ZingolibError> {
        with_initialized_lightclient(launch_sync)
    })
}

// FFI-exposed but currently has no JS caller. Reserved for an upcoming UI
// feature; review input validation here when the JS caller is wired up.
fn pause_sync(mut cx: FunctionContext) -> JsResult<JsPromise> {
    spawn_promise(&mut cx, move || -> Result<String, ZingolibError> {
        with_initialized_lightclient(|lightclient| {
            match lightclient.pause_sync() {
                Ok(_) => Ok("Pausing sync task...".to_string()),
                Err(e) => Err(ZingolibError::Sync(cause_chain(&e))),
            }
        })
    })
}

/// Asks `lightclient`'s sync session to stop.
fn stop_sync_report(lightclient: &mut LightClient) -> Result<String, ZingolibError> {
    match lightclient.stop_sync() {
        Ok(_) => Ok("Stopping sync task...".to_string()),
        // Stopping when nothing is running is a no-op, not a failure.
        // Callers bracket a drain/spend with stop_sync and the sync
        // loop may already be idle; surfacing this as an error made the
        // migration falsely report "failed".
        Err(pepper_sync::error::SyncModeError::SyncNotRunning) => {
            Ok("Sync already stopped.".to_string())
        }
        Err(e) => Err(ZingolibError::Sync(cause_chain(&e))),
    }
}

fn stop_sync(mut cx: FunctionContext) -> JsResult<JsPromise> {
    spawn_promise(&mut cx, move || -> Result<String, ZingolibError> {
        with_initialized_lightclient(stop_sync_report)
    })
}

/// The sync engine's status: the one it last published, or computed from the
/// wallet when it has published none.
///
/// The engine publishes on every scan result and on every new-block check
/// (zingolib #2773 exposed the receiver it publishes through), and
/// `latest_sync_status` is a clone of that value — no wallet lock, nothing
/// recomputed. This endpoint is on the five-second cycle, and it was doing the
/// whole computation over the wallet every time to arrive at what the engine
/// had already worked out.
///
/// The fallback is what answers before a session has published anything: a
/// wallet just opened, or one whose engine is not running. That case is worth
/// the computation, which is why it is still here.
fn status_sync_string() -> Result<String, ZingolibError> {
    with_initialized_lightclient_read(|lightclient| {
        if let Some(published) = lightclient.latest_sync_status() {
            return Ok(json::JsonValue::from(SyncProgress::from(published)).pretty(2));
        }
        RT.block_on(async move {
            match pepper_sync::sync_status(&*lightclient.wallet().read().await).await {
                Ok(status) => Ok(json::JsonValue::from(SyncProgress::from(status)).pretty(2)),
                Err(e) => Err(ZingolibError::Sync(cause_chain(&e))),
            }
        })
    })
}

fn status_sync(mut cx: FunctionContext) -> JsResult<JsPromise> {
    spawn_promise(&mut cx, status_sync_string)
}

/// Whether the session this client is running has scanned up to the chain tip
/// it found, and how far along it is.
///
/// Read from the engine's published status alone: false and no percentage
/// until it has published one. `status_sync` cannot answer this: before a
/// session's first publish it falls back to the wallet's stored state, which
/// says "complete" for a wallet that was at the tip the last time it ran,
/// however far the chain has moved since. A continuous session never ends on
/// its own, so this is the only signal that one has reached the tip.
fn caught_up_report(lightclient: &LightClient) -> Result<String, ZingolibError> {
    let Some(status) = lightclient.latest_sync_status() else {
        return Ok(object! { "caught_up" => false, "percent" => json::Null }.pretty(2));
    };
    let caught_up = status.is_complete();
    let percent = SyncProgress::from(status).percentage_total_outputs_scanned;
    Ok(object! { "caught_up" => caught_up, "percent" => percent }.pretty(2))
}

fn run_rescan(mut cx: FunctionContext) -> JsResult<JsPromise> {
    spawn_promise(&mut cx, move || -> Result<String, ZingolibError> {
        with_initialized_lightclient(|lightclient| {
            RT.block_on(async move {
                match lightclient.rescan().await {
                    Ok(_) => Ok("Launching rescan...".to_string()),
                    Err(e) => Err(ZingolibError::Rescan(cause_chain(&e))),
                }
            })
        })
    })
}

fn info_server(mut cx: FunctionContext) -> JsResult<JsPromise> {
    spawn_promise(&mut cx, move || -> Result<String, ZingolibError> {
        // `info` takes the client mutably, so this holds the exclusive lock
        // across a network call — and a call that never returns holds it for
        // good. That is how a connection that died silently froze the whole
        // wallet with nothing in red: this waited, and every other endpoint
        // waited behind it. Bounded like every other indexer request here, so
        // the worst it can do is fail.
        with_initialized_lightclient(|lightclient| {
            RT.block_on(async move {
                let answer = match tokio::time::timeout(INDEXER_REQUEST_TIMEOUT, lightclient.info()).await {
                    Ok(answer) => answer,
                    Err(_) => return Err(ZingolibError::Read("the server did not answer in time".to_string())),
                };
                match answer {
                    // `ServerInfo` doesn't derive `Serialize` (and its
                    // `server_uri` is an `http::Uri`), so build the JSON
                    // the renderer expects (`RPCInfoType`) by hand.
                    Ok(info) => Ok(serde_json::json!({
                        "version": info.version,
                        "git_commit": info.git_commit,
                        "server_uri": info.server_uri.to_string(),
                        "vendor": info.vendor,
                        "taddr_support": info.taddr_support,
                        "chain_name": info.chain_name,
                        "sapling_activation_height": info.sapling_activation_height,
                        "consensus_branch_id": info.consensus_branch_id,
                        "latest_block_height": info.latest_block_height,
                    })
                    .to_string()),
                    Err(e) => Err(ZingolibError::Read(cause_chain(&e))),
                }
            })
        })
    })
}

fn wallet_kind_string() -> Result<String, ZingolibError> {
    with_initialized_lightclient_read(|lightclient| {
        Ok(RT.block_on(async move {
            let wallet = lightclient.wallet().read().await;
            if wallet.mnemonic_phrase().is_some() {
                object! {"kind" => "Loaded from seed or mnemonic phrase",
                        "transparent" => true,
                        "sapling" => true,
                        "orchard" => true,
                }
                .pretty(2)
            } else {
                match wallet
                    .unified_key_store
                    .get(&AccountId::ZERO)
                    .expect("account 0 must always exist")
                {
                    UnifiedKeyStore::Spend(_) => object! {
                        "kind" => "Loaded from unified spending key",
                        "transparent" => true,
                        "sapling" => true,
                        "orchard" => true,
                    }
                    .pretty(2),
                    UnifiedKeyStore::View(ufvk) => object! {
                        "kind" => "Loaded from unified full viewing key",
                        "transparent" => ufvk.p2pkh().is_some(),
                        "sapling" => ufvk.sapling().is_some(),
                        "orchard" => ufvk.orchard().is_some(),
                    }
                    .pretty(2),
                    UnifiedKeyStore::Empty => object! {
                        "kind" => "No keys found",
                        "transparent" => false,
                        "sapling" => false,
                        "orchard" => false,
                    }
                    .pretty(2),
                }
            }
        }))
    })
}

fn wallet_kind(mut cx: FunctionContext) -> JsResult<JsPromise> {
    spawn_promise(&mut cx, wallet_kind_string)
}

/// Whether `address` was derived by the open wallet's keys, in the JSON the
/// mobile binding answers (zingolib ffi `check_my_address`).
fn ownership_report(
    ownership: Result<Option<WalletAddressRef>, zingolib::wallet::error::KeyError>,
) -> Result<String, ZingolibError> {
    let ownership = match ownership {
        Err(unreadable) => return Err(ZingolibError::Read(cause_chain(&unreadable))),
        Ok(None) => object! { "is_wallet_address" => false },
        Ok(Some(WalletAddressRef::Unified {
            account_id,
            address_index,
            has_orchard,
            has_sapling,
            has_transparent,
            encoded_address,
        })) => object! {
            "is_wallet_address" => true,
            "address_type" => "unified",
            "address_index" => address_index,
            "account_id" => u32::from(account_id),
            "has_orchard" => has_orchard,
            "has_sapling" => has_sapling,
            "has_transparent" => has_transparent,
            "encoded_address" => encoded_address,
        },
        Ok(Some(WalletAddressRef::OrchardInternal {
            account_id,
            diversifier_index,
            encoded_address,
        })) => object! {
            "is_wallet_address" => true,
            "address_type" => "orchard_internal",
            "account_id" => u32::from(account_id),
            "diversifier_index" => u128::from(diversifier_index).to_string(),
            "encoded_address" => encoded_address,
        },
        Ok(Some(WalletAddressRef::SaplingExternal {
            account_id,
            diversifier_index,
            encoded_address,
        })) => object! {
            "is_wallet_address" => true,
            "address_type" => "sapling",
            "account_id" => u32::from(account_id),
            "diversifier_index" => u128::from(diversifier_index).to_string(),
            "encoded_address" => encoded_address,
        },
        Ok(Some(WalletAddressRef::Transparent {
            account_id,
            scope,
            address_index,
            encoded_address,
        })) => object! {
            "is_wallet_address" => true,
            "address_type" => "transparent",
            "account_id" => u32::from(account_id),
            "scope" => scope.to_string(),
            "address_index" => address_index.index(),
            "encoded_address" => encoded_address,
        },
    };
    Ok(ownership.pretty(2))
}

fn check_my_address(mut cx: FunctionContext) -> JsResult<JsPromise> {
    let address = cx.argument::<JsString>(0)?.value(&mut cx);

    spawn_promise(&mut cx, move || -> Result<String, ZingolibError> {
        with_initialized_lightclient_read(|lightclient| {
            RT.block_on(async move {
                let wallet = lightclient.wallet().read().await;
                ownership_report(wallet.is_address_derived_by_keys(&address))
            })
        })
    })
}

fn parse_address(mut cx: FunctionContext) -> JsResult<JsPromise> {
    let address = cx.argument::<JsString>(0)?.value(&mut cx);

    spawn_promise(&mut cx, move || -> Result<String, ZingolibError> {
        with_panic_guard(|| {
            if address.is_empty() {
                // Empty input is invalid; report it with the same structured
                // status the decode-failure path uses, never as error prose.
                Ok(object! {
                    "status" => "Invalid address",
                    "chain_name" => json::JsonValue::Null,
                    "address_kind" => json::JsonValue::Null,
                }
                .pretty(2))
            } else {
                fn make_decoded_chain_pair(
                    address: &str,
                ) -> Option<(zcash_client_backend::address::Address, ChainType)> {
                    [
                        ChainType::Mainnet,
                        ChainType::Testnet,
                        ChainType::Regtest(ActivationHeights::default()),
                    ]
                    .iter()
                    .find_map(|chain| Address::decode(chain, address).zip(Some(*chain)))
                }
                if let Some((recipient_address, chain_name)) = make_decoded_chain_pair(&address) {
                    let chain_name_string = match chain_name {
                        ChainType::Mainnet => "main",
                        ChainType::Testnet => "test",
                        ChainType::Regtest(_) => "regtest",
                    };
                    match recipient_address {
                        Address::Sapling(_) => Ok(object! {
                            "status" => "success",
                            "chain_name" => chain_name_string,
                            "address_kind" => "sapling",
                        }
                        .pretty(2)),
                        Address::Transparent(_) => Ok(object! {
                            "status" => "success",
                            "chain_name" => chain_name_string,
                            "address_kind" => "transparent",
                        }
                        .pretty(2)),
                        Address::Tex(_) => Ok(object! {
                            "status" => "success",
                            "chain_name" => chain_name_string,
                            "address_kind" => "tex",
                        }
                        .pretty(2)),
                        Address::Unified(ua) => {
                            let mut receivers_available = vec![];
                            if ua.sapling().is_some() {
                                receivers_available.push("sapling")
                            }
                            if ua.transparent().is_some() {
                                receivers_available.push("transparent")
                            }
                            if ua.orchard().is_some() {
                                receivers_available.push("orchard");
                                Ok(object! {
                                    "status" => "success",
                                    "chain_name" => chain_name_string,
                                    "address_kind" => "unified",
                                    "receivers_available" => receivers_available,
                                    "only_orchard_ua" => zcash_keys::address::UnifiedAddress::from_receivers(ua.orchard().cloned(), None, None, None, None).expect("To construct UA").encode(&chain_name),
                                }
                                .pretty(2))
                            } else {
                                Ok(object! {
                                    "status" => "success",
                                    "chain_name" => chain_name_string,
                                    "address_kind" => "unified",
                                    "receivers_available" => receivers_available,
                                }
                                .pretty(2))
                            }
                        }
                    }
                } else {
                    Ok(object! {
                        "status" => "Invalid address",
                        "chain_name" => json::JsonValue::Null,
                        "address_kind" => json::JsonValue::Null,
                    }
                    .pretty(2))
                }
            }
        })
    })
}

// Validates a Unified Full Viewing Key for the renderer. Called from
// AddNewWallet.doRestoreUfvkWallet before init_from_ufvk to give the user a
// specific error (invalid key / wrong network) instead of the generic failure
// that would otherwise come back from init_from_ufvk after disk writes.
fn parse_ufvk(mut cx: FunctionContext) -> JsResult<JsPromise> {
    let ufvk = cx.argument::<JsString>(0)?.value(&mut cx);

    spawn_promise(&mut cx, move || -> Result<String, ZingolibError> {
        with_panic_guard(|| {
            if ufvk.is_empty() {
                // Empty input is invalid; report it with the same structured
                // status the decode-failure path uses, never as error prose.
                Ok(object! {
                    "status" => "Invalid viewkey",
                    "chain_name" => json::JsonValue::Null,
                    "address_kind" => json::JsonValue::Null,
                }
                .pretty(2))
            } else {
                Ok(json::stringify_pretty(
                    match Ufvk::decode(&ufvk) {
                        Ok((network, _revision, ufvk)) => {
                            let mut pools_available = vec![];
                            for fvk in ufvk.items() {
                                match fvk {
                                    zcash_address::unified::Fvk::Orchard(_) => {
                                        pools_available.push("orchard")
                                    }
                                    zcash_address::unified::Fvk::Sapling(_) => {
                                        pools_available.push("sapling")
                                    }
                                    zcash_address::unified::Fvk::P2pkh(_) | zcash_address::unified::Fvk::P2sh(_) => {
                                        pools_available.push("transparent")
                                    }
                                    zcash_address::unified::Fvk::Unknown { .. } => pools_available.push(
                                        "Error: Unknown future protocol. Perhaps you're using old software",
                                    ),
                                }
                            }
                            object! {
                                "status" => "success",
                                "chain_name" => match network {
                                    NetworkType::Main => "main",
                                    NetworkType::Test => "test",
                                    NetworkType::Regtest => "regtest",
                                },
                                "address_kind" => "ufvk",
                                "pools_available" => pools_available,
                            }
                        }
                        Err(_) => {
                            object! {
                                "status" => "Invalid viewkey",
                                "chain_name" => json::JsonValue::Null,
                                "address_kind" => json::JsonValue::Null
                            }
                        }
                    },
                    2,
                ))
            }
        })
    })
}

fn get_version(mut cx: FunctionContext) -> JsResult<JsPromise> {
    spawn_promise(&mut cx, move || -> Result<String, ZingolibError> {
        with_panic_guard(|| {
            Ok(zingolib::git_description().to_string())
        })
    })
}

fn get_messages_string(address: String) -> Result<String, ZingolibError> {
    with_initialized_lightclient_read(|lightclient| {
        RT.block_on(async move {
            match lightclient
                .messages_containing(Some(address.as_str()))
                .await
            {
                Ok(value_transfers) => Ok(json::JsonValue::from(value_transfers).pretty(2)),
                Err(e) => Err(ZingolibError::Read(cause_chain(&e))),
            }
        })
    })
}

fn get_messages(mut cx: FunctionContext) -> JsResult<JsPromise> {
    let address = cx.argument::<JsString>(0)?.value(&mut cx);

    spawn_promise(&mut cx, move || get_messages_string(address))
}

fn get_balance_string() -> Result<String, ZingolibError> {
    with_initialized_lightclient_read(|lightclient| {
        RT.block_on(async move {
            match lightclient
                .account_balance(AccountId::ZERO)
                .await
            {
                Ok(bal) => Ok(json::JsonValue::from(bal).pretty(2)),
                Err(e) => Err(ZingolibError::Read(cause_chain(&e))),
            }
        })
    })
}

fn get_balance(mut cx: FunctionContext) -> JsResult<JsPromise> {
    spawn_promise(&mut cx, get_balance_string)
}

fn get_total_memobytes_to_address_string() -> Result<String, ZingolibError> {
    with_initialized_lightclient_read(|lightclient| {
        RT.block_on(async move {
            match lightclient.do_total_memobytes_to_address().await {
                Ok(total_memo_bytes) => Ok(json::JsonValue::from(total_memo_bytes).pretty(2)),
                Err(e) => Err(ZingolibError::Read(cause_chain(&e))),
            }
        })
    })
}

fn get_total_memobytes_to_address(mut cx: FunctionContext) -> JsResult<JsPromise> {
    spawn_promise(&mut cx, get_total_memobytes_to_address_string)
}

fn get_total_value_to_address_string() -> Result<String, ZingolibError> {
    with_initialized_lightclient_read(|lightclient| {
        RT.block_on(async move {
            match lightclient.do_total_value_to_address().await {
                Ok(total_values) => Ok(json::JsonValue::from(total_values).pretty(2)),
                Err(e) => Err(ZingolibError::Read(cause_chain(&e))),
            }
        })
    })
}

fn get_total_value_to_address(mut cx: FunctionContext) -> JsResult<JsPromise> {
    spawn_promise(&mut cx, get_total_value_to_address_string)
}

fn get_total_spends_to_address_string() -> Result<String, ZingolibError> {
    with_initialized_lightclient_read(|lightclient| {
        RT.block_on(async move {
            match lightclient.do_total_spends_to_address().await {
                Ok(total_spends) => Ok(json::JsonValue::from(total_spends).pretty(2)),
                Err(e) => Err(ZingolibError::Read(cause_chain(&e))),
            }
        })
    })
}

fn get_total_spends_to_address(mut cx: FunctionContext) -> JsResult<JsPromise> {
    spawn_promise(&mut cx, get_total_spends_to_address_string)
}

// Plans (without signing or sending) the happy-path drain of the pre-Ironwood
// Orchard balance. Read-only and does NOT sync, so it is safe to poll. Returns
// { migrated, fee, stranded } in zatoshis, where `stranded` is the dust that
// cannot be migrated (worth at most the sweep minimum). `migrated == 0` means
// the whole Orchard balance is dust.
fn plan_orchard_drain(mut cx: FunctionContext) -> JsResult<JsPromise> {
    spawn_promise(&mut cx, move || -> Result<String, ZingolibError> {
        with_initialized_lightclient(|lightclient| {
            Ok(RT.block_on(async move {
                match lightclient.plan_immediate_migration(zip32::AccountId::ZERO).await {
                    Ok(plan) => object! {
                        "migrated" => plan.migrated,
                        "fee" => plan.fee,
                        "stranded" => plan.residual,
                    }
                    .pretty(2),
                    // Failures cross as `{ "error": .. }` JSON, never as
                    // error prose, matching the success shape. The whole
                    // chain: `LightClientError` alone is "Ironwood migration
                    // error." / "Wallet error.", which hides the typed
                    // `MigrationError` that says what the user must do.
                    Err(e) => object! { "error" => cause_chain(&e) }.pretty(2),
                }
            }))
        })
    })
}

// The NU6.3 / Ironwood activation block height for this wallet's chain, read
// from zingolib (the source of truth) instead of hard-coded constants. Returns
// "0" if the upgrade has no scheduled activation on the chain.
fn get_ironwood_activation_height(mut cx: FunctionContext) -> JsResult<JsPromise> {
    spawn_promise(&mut cx, move || -> Result<String, ZingolibError> {
        with_initialized_lightclient(|lightclient| {
            let height = lightclient
                .chain_type()
                .activation_height(NetworkUpgrade::Nu6_3)
                .map_or(0u32, u32::from);
            Ok(height.to_string())
        })
    })
}

// Happy-path Ironwood migration: drains every spendable pre-Ironwood Orchard
// note into the Ironwood pool in one round of independent transactions (the
// immediate ZIP 318 path). Low privacy, no note-splitting or windows. Returns
// { txids, migrated, fee, dust } (dust = value left below the economic
// threshold in Orchard). Requires the ironwood zingolib (see Cargo.toml).
fn drain_orchard_to_ironwood(mut cx: FunctionContext) -> JsResult<JsPromise> {
    spawn_promise(&mut cx, move || -> Result<String, ZingolibError> {
        with_initialized_lightclient(|lightclient| {
            // Publish the drain's progress handle before it takes the
            // wallet lock, so `drain_status()` can poll it concurrently.
            *DRAIN_PROGRESS
                .lock()
                .map_err(|_| ZingolibError::LightclientLockPoisoned)? =
                Some(lightclient.immediate_migration_progress_handle());
            Ok(RT.block_on(async move {
                match lightclient.quick_immediate_migration(zip32::AccountId::ZERO, true).await {
                    Ok(summary) => object! {
                        "txids" => summary.txids.iter().map(ToString::to_string).collect::<Vec<_>>(),
                        "migrated" => summary.migrated,
                        "fee" => summary.fee,
                        "dust" => summary.residual,
                    }
                    .pretty(2),
                    // Failures cross as `{ "error": .. }` JSON, never as
                    // error prose, matching the success shape — and with
                    // every layer, since the outermost one names none of them.
                    Err(e) => object! { "error" => cause_chain(&e) }.pretty(2),
                }
            }))
        })
    })
}

// drain_status: a lock-free snapshot of the in-flight immediate drain's progress
// (built/sent out of total, and phase) for the "executing" screen. Returns
// `{ "idle": true }` when no drain is running. Reads the side-channel handle
// published by drain_orchard_to_ironwood, never the wallet lock, so it can poll
// while the drain holds that lock.
fn drain_status(mut cx: FunctionContext) -> JsResult<JsPromise> {
    spawn_promise(&mut cx, move || -> Result<String, ZingolibError> {
        with_panic_guard(|| {
            let handle = DRAIN_PROGRESS
                .lock()
                .map_err(|_| ZingolibError::LightclientLockPoisoned)?
                .clone();
            match handle.and_then(|h| h.status()) {
                Some(s) => Ok(object! {
                    "total" => s.total,
                    "built" => s.built,
                    "sent" => s.sent,
                    "phase" => match s.phase {
                        ImmediateMigrationPhase::Building => "building",
                        ImmediateMigrationPhase::Transmitting => "transmitting",
                    },
                }
                .pretty(2)),
                None => Ok(object! { "idle" => true }.pretty(2)),
            }
        })
    })
}

// ---- Private (scheduled) Ironwood migration (zingolib parts/buckets engine) ----
// Surfaces zingolib's split + scheduled migration over the FFI. Every function
// follows the Phase 1-4 contract: structured JSON on the data channel, typed
// errors on the throw channel. Account is always 0; strategy is always
// LazyAtBoundary (zingolib rejects PreSigned). zingo-pc drives the schedule from
// the foreground only — there is no background broadcast.

// plan_ironwood_migration: the Phase 1 split plan the user consents to. Read-only
// (nothing signed or sent). Its `plan_hash` is the consent handed to start.
fn plan_ironwood_migration(mut cx: FunctionContext) -> JsResult<JsPromise> {
    spawn_promise(&mut cx, move || -> Result<String, ZingolibError> {
        with_initialized_lightclient(|lightclient| {
            RT.block_on(async move {
                let chain_type = lightclient.wallet().read().await.chain_type();
                let params = MigrationParams::provisional(chain_type);
                let plan = lightclient
                    .plan_ironwood_migration(zip32::AccountId::ZERO)
                    .await
                    .map_err(|e| ZingolibError::Read(cause_chain(&e)))?;
                let split_rounds: Vec<Vec<serde_json::Value>> = plan
                    .split_rounds
                    .iter()
                    .map(|round| {
                        round
                            .iter()
                            .map(|tx| {
                                serde_json::json!({
                                    "inputs": tx.inputs,
                                    "outputs": tx.outputs,
                                    "fee": tx.fee(),
                                })
                            })
                            .collect()
                    })
                    .collect();
                Ok(serde_json::json!({
                    "split_rounds": split_rounds,
                    "parts": plan.parts,
                    "stranded": plan.residual,
                    "split_fee": plan.split_fee(),
                    "parts_fee": plan.parts_fee(&params),
                    "is_split": plan.is_split(),
                    "plan_hash": hex::encode(plan_hash(&plan)),
                })
                .to_string())
            })
        })
    })
}

// start_ironwood_migration(consented_plan_hash_hex, per_bucket): begins the flow.
// per_bucket <= 0 means "use the default"; a positive value sets k_max.
fn start_ironwood_migration(mut cx: FunctionContext) -> JsResult<JsPromise> {
    let consented_hash = cx.argument::<JsString>(0)?.value(&mut cx);
    let per_bucket = cx.argument::<JsNumber>(1)?.value(&mut cx);

    spawn_promise(&mut cx, move || -> Result<String, ZingolibError> {
        with_panic_guard(|| {
            let hash_bytes = hex::decode(&consented_hash)
                .map_err(|e| ZingolibError::Init(format!("invalid plan hash: {e}")))?;
            let hash: [u8; 32] = hash_bytes
                .try_into()
                .map_err(|_| ZingolibError::Init("plan hash must be 32 bytes".to_string()))?;
            let per_bucket: Option<u32> = if per_bucket >= 1.0 {
                Some(per_bucket as u32)
            } else {
                None
            };

            with_initialized_lightclient(|lightclient| {
            RT.block_on(async move {
                lightclient
                    .start_ironwood_migration(
                        zip32::AccountId::ZERO,
                        SigningStrategy::LazyAtBoundary,
                        hash,
                        per_bucket,
                    )
                    .await
                    .map_err(|e| ZingolibError::Init(cause_chain(&e)))?;
                Ok(object! { "status" => "started" }.pretty(2))
            })
            })
        })
    })
}

// continue_note_splitting: drives ONE step of Phase 1 note-splitting — builds,
// proves and broadcasts the next round of Orchard self-sends, or reports what
// the current round is waiting on. zingolib pauses the running sync itself for
// the critical section. Call after a sync tick and keep looping until
// `splitting_complete`. Like the drain it holds the lightclient for the whole
// prove+broadcast, so it runs on the Neon worker pool (cx.task), never the JS
// thread. Returns one of:
//   { step: "round_broadcast", round, txids: [..] }   (sync until they confirm)
//   { step: "awaiting_confirmation", pending: [..] }   (empty = anchor lagging)
//   { step: "splitting_complete" }                     (parts bound + scheduled)
fn continue_note_splitting(mut cx: FunctionContext) -> JsResult<JsPromise> {
    spawn_promise(&mut cx, move || -> Result<String, ZingolibError> {
        with_initialized_lightclient(|lightclient| {
            RT.block_on(async move {
                let step = lightclient
                    .continue_note_splitting()
                    .await
                    .map_err(|e| ZingolibError::Sync(cause_chain(&e)))?;
                let json = match step {
                    SplitStep::RoundTransmitted { round, txids } => serde_json::json!({
                        "step": "round_broadcast",
                        "round": round,
                        "txids": txids.iter().map(|t| t.to_string()).collect::<Vec<_>>(),
                    }),
                    SplitStep::AwaitingConfirmation { pending } => serde_json::json!({
                        "step": "awaiting_confirmation",
                        "pending": pending.iter().map(|t| t.to_string()).collect::<Vec<_>>(),
                    }),
                    SplitStep::SplittingComplete => serde_json::json!({
                        "step": "splitting_complete",
                    }),
                };
                Ok(json.to_string())
            })
        })
    })
}

// reschedule_parts(per_bucket): sets how many parts share each broadcast window
// and re-buckets every part under the new cadence with fresh randomization.
// Callable any time between consent and the first signed part; afterwards it
// fails (CadenceFixed). After a successful call the old schedule is void —
// re-read migration_status. Returns { status: "rescheduled" }.
fn reschedule_parts(mut cx: FunctionContext) -> JsResult<JsPromise> {
    let per_bucket = cx.argument::<JsNumber>(0)?.value(&mut cx);

    spawn_promise(&mut cx, move || -> Result<String, ZingolibError> {
        with_panic_guard(|| {
            let per_bucket = per_bucket as u32;
            with_initialized_lightclient(|lightclient| {
            RT.block_on(async move {
                lightclient
                    .reschedule_parts(per_bucket)
                    .await
                    .map_err(|e| ZingolibError::Sync(cause_chain(&e)))?;
                Ok(object! { "status" => "rescheduled" }.pretty(2))
            })
            })
        })
    })
}

// migration_status: everything the progress UI + Dashboard banner render.
fn migration_status(mut cx: FunctionContext) -> JsResult<JsPromise> {
    spawn_promise(&mut cx, move || -> Result<String, ZingolibError> {
        with_initialized_lightclient(|lightclient| {
            RT.block_on(async move {
                let status = lightclient
                    .migration_status()
                    .await
                    .map_err(|e| ZingolibError::Read(cause_chain(&e)))?;
                // From the persisted migration state, derive: the id->denomination
                // map (WakePoint carries only ids), the cadence, and the complete
                // batch list.
                //
                // batches: ONE entry per part, ordered by window then id, each with
                // its own status. This keeps the count and the confirmed tally in
                // lock-step with parts_total / parts_confirmed (what the banner
                // shows). Grouping by bucket instead would drop parts whose bucket
                // is momentarily absent and merge parts that share one, so the two
                // views disagreed (banner 2/18 vs list 1/17). zingolib's next_wakes
                // is future-only and hides confirmed, in-flight and the current
                // window, so a full "1..N with states" list needs this.
                let (denoms_by_id, per_bucket, batches) = {
                    // Buckets follow the chain's ZIP 318 grid: from NU7 a window
                    // spans 3·M blocks, so heights come from the grid, never from
                    // bucket * modulus.
                    use zingolib::wallet::migration::{PartRecord, PartState};
                    let wallet = lightclient.wallet().read().await;
                    let now_height = wallet.sync_state.last_known_chain_height();
                    match &wallet.migration {
                        Some(state) => {
                            let grid = state.params.grid(wallet.chain_type());
                            let denoms = state
                                .parts
                                .iter()
                                .map(|part| (part.id.0, part.denomination))
                                .collect::<std::collections::HashMap<_, _>>();
                            let current_bucket = now_height.map(|h| grid.index_of(h));
                            let mut ordered: Vec<&PartRecord> = state.parts.iter().collect();
                            ordered.sort_by_key(|p| (p.bucket_index.unwrap_or(u64::MAX), p.id.0));
                            let batches: Vec<serde_json::Value> = ordered
                                .iter()
                                .map(|p| {
                                    let status = match &p.state {
                                        PartState::Confirmed { .. } => "confirmed",
                                        PartState::Invalidated => "invalid",
                                        PartState::Expired => "rebuilding",
                                        PartState::Broadcast | PartState::Signed => "sending",
                                        PartState::Assigned => match (p.bucket_index, current_bucket) {
                                            (Some(b), Some(c)) if b == c => "open",
                                            (Some(b), Some(c)) if b < c => {
                                                // A part past its window is only catch-up-eligible
                                                // ("overdue", surfacing the "Send now" button) once it
                                                // exceeds zingolib's slip tolerance
                                                // (SLIP_TOLERANCE_REFERENCE_BLOCKS = 96, which the
                                                // spacing converts). Within it, reconcile classifies it
                                                // SlippedWithinTolerance (normal, not yet recoverable —
                                                // a Send-now tap would fold nothing), so keep it
                                                // distinct.
                                                const SLIP_TOLERANCE_REFERENCE_BLOCKS: u32 = 96;
                                                let window_end = grid.boundary_of(b + 1);
                                                let overdue = now_height.is_some_and(|h| {
                                                    grid.spacing().exceeds(
                                                        window_end,
                                                        h,
                                                        SLIP_TOLERANCE_REFERENCE_BLOCKS,
                                                    )
                                                });
                                                if overdue {
                                                    "overdue"
                                                } else {
                                                    "slipped"
                                                }
                                            }
                                            _ => "scheduled",
                                        },
                                        PartState::Bound => "scheduled",
                                    };
                                    let height_of = |b: u64| u32::from(grid.boundary_of(b));
                                    let boundary = p.bucket_index.map(height_of).unwrap_or(0);
                                    let window_end =
                                        p.bucket_index.map(|b| height_of(b + 1)).unwrap_or(0);
                                    serde_json::json!({
                                        "id": p.id.0,
                                        "bucket_index": p.bucket_index,
                                        "boundary": boundary,
                                        "window_end": window_end,
                                        "denominations": [p.denomination],
                                        "status": status,
                                    })
                                })
                                .collect();
                            (denoms, Some(state.params.k_max), batches)
                        }
                        None => (std::collections::HashMap::new(), None, Vec::new()),
                    }
                };
                // Coarse phase, `null` when no migration is in progress.
                let phase = match &status.phase {
                    None => serde_json::Value::Null,
                    Some(MigrationPhase::Planned) => serde_json::json!({ "kind": "planned" }),
                    Some(MigrationPhase::NoteSplitting { round, pending_txids }) => serde_json::json!({
                        "kind": "note_splitting",
                        "round": round,
                        "pending_txids": pending_txids.iter().map(|t| t.to_string()).collect::<Vec<_>>(),
                    }),
                    Some(MigrationPhase::PartsScheduled) => serde_json::json!({ "kind": "parts_scheduled" }),
                    Some(MigrationPhase::Complete { residual }) => serde_json::json!({
                        "kind": "complete",
                        "residual": residual,
                    }),
                };
                // Renamed upstream: next_wakes -> upcoming_windows (future-only),
                // window fields estimated_unix_time -> window_opens_unix_time and
                // estimated_target_unix_time -> latest_target_unix_time. Keep the old
                // JSON keys so the TS layer is unaffected.
                let next_wakes: Vec<serde_json::Value> = status
                    .upcoming_windows
                    .iter()
                    .map(|w| {
                        serde_json::json!({
                            "bucket_index": w.bucket_index,
                            "boundary": u32::from(w.boundary),
                            "part_ids": w.part_ids.iter().map(|p| p.0).collect::<Vec<u32>>(),
                            // Denominations (zatoshis) mirror part_ids element-for-element.
                            "denominations": w
                                .part_ids
                                .iter()
                                .map(|p| denoms_by_id.get(&p.0).copied().unwrap_or(0))
                                .collect::<Vec<_>>(),
                            "estimated_unix_time": w.window_opens_unix_time,
                            "estimated_target_unix_time": w.latest_target_unix_time,
                        })
                    })
                    .collect();
                Ok(serde_json::json!({
                    "in_progress": status.phase.is_some(),
                    "orchard_confirmed_spendable": status.orchard_confirmed_spendable,
                    "phase": phase,
                    "parts_total": status.parts_total,
                    "parts_confirmed": status.parts_confirmed,
                    "value_total": status.value_total,
                    "value_migrated": status.value_migrated,
                    "per_bucket": per_bucket,
                    "batches": batches,
                    "next_wakes": next_wakes,
                })
                .to_string())
            })
        })
    })
}

// reconcile_migration: run on every launch. Applies the safe-unattended actions
// and reports what it did (as Debug strings — the UI just surfaces them).
fn reconcile_migration(mut cx: FunctionContext) -> JsResult<JsPromise> {
    spawn_promise(&mut cx, move || -> Result<String, ZingolibError> {
        with_initialized_lightclient(|lightclient| {
            RT.block_on(async move {
                let report = lightclient
                    .reconcile_migration()
                    .await
                    .map_err(|e| ZingolibError::Read(cause_chain(&e)))?;
                let actions: Vec<String> =
                    report.actions.iter().map(|a| format!("{a:?}")).collect();
                Ok(serde_json::json!({ "actions": actions }).to_string())
            })
        })
    })
}

// broadcast_due_parts: send every part whose bucket window is open. Foreground
// only — the caller invokes this while the app is running.
fn broadcast_due_parts(mut cx: FunctionContext) -> JsResult<JsPromise> {
    spawn_promise(&mut cx, move || -> Result<String, ZingolibError> {
        with_initialized_lightclient(|lightclient| {
            RT.block_on(async move {
                let txids = lightclient
                    .transmit_due_parts()
                    .await
                    .map_err(|e| ZingolibError::Sync(cause_chain(&e)))?;
                Ok(serde_json::json!({
                    "txids": txids.iter().map(|t| t.to_string()).collect::<Vec<_>>(),
                })
                .to_string())
            })
        })
    })
}

// catch_up_migration: send parts from windows that already passed (needs the
// user-facing disclosure). Sends are spaced to avoid a burst.
fn catch_up_migration(mut cx: FunctionContext) -> JsResult<JsPromise> {
    spawn_promise(&mut cx, move || -> Result<String, ZingolibError> {
        with_initialized_lightclient(|lightclient| {
            RT.block_on(async move {
                let txids = lightclient
                    .catch_up_migration(std::time::Duration::from_secs(2))
                    .await
                    .map_err(|e| ZingolibError::Sync(cause_chain(&e)))?;
                Ok(serde_json::json!({
                    "txids": txids.iter().map(|t| t.to_string()).collect::<Vec<_>>(),
                })
                .to_string())
            })
        })
    })
}

// auto_broadcast_if_due: the periodic driving-loop primitive. No-op when no
// migration is in progress; otherwise refreshes part witnesses and broadcasts
// every due part. Safe to call every sync cycle.
fn auto_broadcast_if_due(mut cx: FunctionContext) -> JsResult<JsPromise> {
    spawn_promise(&mut cx, move || -> Result<String, ZingolibError> {
        with_initialized_lightclient(|lightclient| {
            RT.block_on(async move {
                let txids = lightclient
                    .auto_transmit_if_due()
                    .await
                    .map_err(|e| ZingolibError::Sync(cause_chain(&e)))?;
                Ok(serde_json::json!({
                    "txids": txids.iter().map(|t| t.to_string()).collect::<Vec<_>>(),
                })
                .to_string())
            })
        })
    })
}

// migrate_to_ironwood: the immediate, one-call migration — splits notes into
// standard denominations (in rounds, waiting for each to confirm) and then
// broadcasts every part to Ironwood at once. This is the ONLY public path that
// drives note-splitting to completion (the scheduled start/broadcast_due_parts
// flow has no public split driver in this zingolib build), so it is what an
// interactive migration uses. Long-running, and it syncs itself: once per
// round, and again while it waits for confirmations. Under continuous sync
// that sync would never return, so zingolib stops the running engine before
// each one and leaves it stopped (#2781, raised from here) — which is why the
// RPC layer brackets this call and lets its cycle launch the next engine.
// Returns structured JSON: the summary on success, `{ error }` on failure.
fn migrate_to_ironwood(mut cx: FunctionContext) -> JsResult<JsPromise> {
    spawn_promise(&mut cx, move || -> Result<String, ZingolibError> {
        with_initialized_lightclient(|lightclient| {
            Ok(RT.block_on(async move {
                match lightclient.migrate_to_ironwood(zip32::AccountId::ZERO).await {
                    Ok(summary) => object! {
                        "split_txids" => summary.split_txids.iter().map(ToString::to_string).collect::<Vec<_>>(),
                        "part_txids" => summary.part_txids.iter().map(ToString::to_string).collect::<Vec<_>>(),
                        "stranded" => summary.residual,
                    }
                    .pretty(2),
                    // Failures cross as `{ error }` JSON, matching the drain,
                    // with the cause chain the outermost label hides.
                    Err(e) => object! { "error" => cause_chain(&e) }.pretty(2),
                }
            }))
        })
    })
}

// cancel_ironwood_migration: abandon the in-progress migration.
fn cancel_ironwood_migration(mut cx: FunctionContext) -> JsResult<JsPromise> {
    spawn_promise(&mut cx, move || -> Result<String, ZingolibError> {
        with_initialized_lightclient(|lightclient| {
            RT.block_on(async move {
                lightclient
                    .cancel_ironwood_migration()
                    .await
                    .map_err(|e| ZingolibError::Sync(cause_chain(&e)))?;
                Ok(object! { "status" => "cancelled" }.pretty(2))
            })
        })
    })
}

// Serializes a BatchReport (per-part outcome of an execute_due_parts tap).
fn batch_report_json(report: &zingolib::lightclient::migrate::BatchReport) -> json::JsonValue {
    use zingolib::lightclient::migrate::PartSendResult;
    let outcomes = report
        .outcomes
        .iter()
        .map(|o| {
            let result = match &o.result {
                PartSendResult::Sent(txid) => object! { "kind" => "sent", "txid" => txid.to_string() },
                PartSendResult::Slid => object! { "kind" => "slid" },
                PartSendResult::NotDue { window_opens_unix_time } => object! {
                    "kind" => "not_due",
                    "window_opens_unix_time" => *window_opens_unix_time,
                },
                PartSendResult::Failed { error } => object! { "kind" => "failed", "error" => error.clone() },
            };
            object! { "part" => o.part.0, "denomination" => o.denomination, "result" => result }
        })
        .collect::<Vec<_>>();
    object! {
        "outcomes" => outcomes,
        "halted" => match &report.halted {
            Some(e) => json::JsonValue::from(e.clone()),
            None => json::JsonValue::Null,
        },
    }
}

// execute_due_parts(spacing_ms): the user-triggered "Send now" for the open
// window (plus any windows missed while closed, which the engine folds in),
// sequencing sends spacing_ms apart. Returns a per-part BatchReport (sent /
// slid / not_due / failed). Disclosed path: unlike auto_broadcast_if_due it
// surfaces the failure reason instead of leaving a rejected part silently
// signed. Progress is on BATCH_PROGRESS (execute_due_parts_status).
fn execute_due_parts(mut cx: FunctionContext) -> JsResult<JsPromise> {
    let spacing_ms = cx.argument::<JsNumber>(0)?.value(&mut cx) as u64;
    spawn_promise(&mut cx, move || -> Result<String, ZingolibError> {
        with_initialized_lightclient(|lightclient| {
            *BATCH_PROGRESS
                .lock()
                .map_err(|_| ZingolibError::LightclientLockPoisoned)? =
                Some(lightclient.batch_progress_handle());
            let out = RT.block_on(async move {
                let report = lightclient
                    .execute_due_parts(std::time::Duration::from_millis(spacing_ms))
                    .await
                    .map_err(|e| ZingolibError::Sync(cause_chain(&e)))?;
                Ok(batch_report_json(&report).pretty(2))
            });
            if let Ok(mut p) = BATCH_PROGRESS.lock() {
                *p = None;
            }
            out
        })
    })
}

// execute_due_parts_status: lock-free snapshot of the in-flight execute batch
// (Sending i/N). `{ idle: true }` when none is running.
fn execute_due_parts_status(mut cx: FunctionContext) -> JsResult<JsPromise> {
    spawn_promise(&mut cx, move || -> Result<String, ZingolibError> {
        with_panic_guard(|| {
            use zingolib::lightclient::migrate::BatchPhase;
            let handle = BATCH_PROGRESS
                .lock()
                .map_err(|_| ZingolibError::LightclientLockPoisoned)?
                .clone();
            match handle.and_then(|h| h.status()) {
                Some(s) => Ok(object! {
                    "total" => s.total,
                    "resolved" => s.resolved,
                    "sent" => s.sent,
                    "phase" => match s.phase {
                        BatchPhase::Sending => "sending",
                        BatchPhase::Spacing => "spacing",
                    },
                }
                .pretty(2)),
                None => Ok(object! { "idle" => true }.pretty(2)),
            }
        })
    })
}

// The one price entry point, and it is mixnet-only (ADR 0024 arc 6): the
// fetch refuses while Mixnet Mode is anything but ready, and never falls
// back to clearnet. Until pc gains mode wiring the refusal is permanent and
// the UI's `USD --` fallback stands.
fn zec_price_over_mixnet(mut cx: FunctionContext) -> JsResult<JsPromise> {
    spawn_promise(&mut cx, move || -> Result<String, ZingolibError> {
        with_initialized_lightclient_read(|lightclient| {
            RT.block_on(async move {
                match lightclient.update_current_price().await {
                    Ok(price) => Ok(object! { "current_price" => price.usd }.pretty(2)),
                    Err(e) => Err(ZingolibError::Read(cause_chain(&e))),
                }
            })
        })
    })
}

/// Sends an HTTPS GET to `url` over the mixnet and answers its `status`, `body`, `via_socks5` and `rtt_ms`.
fn mixnet_fetch(mut cx: FunctionContext) -> JsResult<JsPromise> {
    let url = cx.argument::<JsString>(0)?.value(&mut cx);
    let timeout_ms = cx.argument::<JsNumber>(1)?.value(&mut cx) as u64;
    spawn_promise(&mut cx, move || -> Result<String, ZingolibError> {
        let uri = url
            .parse::<http::Uri>()
            .map_err(|e| ZingolibError::Read(format!("url: {e}")))?;
        let fetch = with_initialized_lightclient_read(|lightclient| {
            RT.block_on(async move {
                lightclient
                    .fetch_over_mixnet(uri, std::time::Duration::from_millis(timeout_ms))
                    .await
                    .map_err(|e| ZingolibError::Read(cause_chain(&e)))
            })
        })?;
        Ok(object! {
            "status" => fetch.status,
            "body" => fetch.body,
            "via_socks5" => fetch.via_socks5,
            "rtt_ms" => u64::try_from(fetch.round_trip.as_millis()).unwrap_or(u64::MAX),
        }
        .pretty(2))
    })
}

// The current Mixnet Mode snapshot as zingolib's serde wire (the shared
// MixnetStatus schema, ADR 0024), for the renderer's initial read before the
// status subscription delivers its first transition. A borrow of the session
// status channel, so it is the same value a subscriber would see now.
fn mixnet_status_string() -> Result<String, ZingolibError> {
    with_initialized_lightclient_read(|lightclient| {
        let status = lightclient.subscribe_mixnet_status().borrow().clone();
        serde_json::to_string(&status).map_err(|e| ZingolibError::Read(cause_chain(&e)))
    })
}

fn mixnet_status(mut cx: FunctionContext) -> JsResult<JsPromise> {
    spawn_promise(&mut cx, mixnet_status_string)
}

// What the Nym doctor reads from the session without touching the network: the
// route a send would take, the server the mixnet has to reach (the attach proves
// readiness against it since zingolib 8.0.0), and this session's record of attempts
// against it.
fn mixnet_doctor_snapshot_string() -> Result<String, ZingolibError> {
    with_initialized_lightclient_read(|lightclient| {
        let indexer = lightclient.indexer_uri();
        let timing = zingolib::mixnet::mixnet_timing();
        let attempts = lightclient
            .indexer_history_handle()
            .load()
            .iter()
            .map(|attempt| {
                serde_json::json!({
                    "at": attempt.unix_secs,
                    "host": attempt.host.to_string(),
                    "route": format!("{:?}", attempt.route),
                    "kind": format!("{:?}", attempt.kind),
                    "millis": attempt.millis,
                    "failure": attempt.outcome.as_ref().err().map(|kind| format!("{kind:?}")),
                    "fault_domain": attempt.fault_domain.map(|domain| format!("{domain:?}")),
                })
            })
            .collect::<Vec<_>>();
        Ok(serde_json::json!({
            "transmit_policy": format!("{:?}", lightclient.transmit_policy()),
            "indexer": indexer.as_ref().map(ToString::to_string),
            "default_indexer": zingolib::config::default_indexer_for(&lightclient.chain_type())
                .map(|uri| uri.to_string()),
            "attach_budget_ms": timing.attach_readiness_budget.as_millis() as u64,
            "round_trip_bound_ms": timing.mixnet_round_trip_bound.as_millis() as u64,
            "attempts": attempts,
        })
        .to_string())
    })
}

fn mixnet_doctor_snapshot(mut cx: FunctionContext) -> JsResult<JsPromise> {
    spawn_promise(&mut cx, mixnet_doctor_snapshot_string)
}

// A failure as the same three fields the mixnet status wire carries.
fn net_failure_json(
    stage: &impl std::fmt::Display,
    target: &str,
    cause_chain: &[String],
) -> serde_json::Value {
    serde_json::json!({ "stage": stage.to_string(), "target": target, "cause_chain": cause_chain })
}

// The wallet's own round trip to the session server through the tunnel. It holds
// the shared lock for the whole trip, as the price fetch does, which is why only a
// user pressing the doctor's button runs it. The outcome lands in the indexer
// history, and it refuses while the transport is anything but ready.
fn mixnet_probe_tunnel_string() -> Result<String, ZingolibError> {
    with_initialized_lightclient_read(|lightclient| {
        RT.block_on(async move {
            let probes = lightclient
                .probe_destinations(None, zingolib::netutils::time::PROBE_LEG_TIMEOUT)
                .await
                .map_err(|e| ZingolibError::Read(cause_chain(&e)))?;
            let legs = probes
                .iter()
                .map(|probe| match &probe.leg.outcome {
                    Ok(success) => serde_json::json!({
                        "host": probe.host.to_string(),
                        "millis": probe.leg.millis,
                        "chain": success.chain,
                        "height": success.height,
                    }),
                    Err(failure) => serde_json::json!({
                        "host": probe.host.to_string(),
                        "millis": probe.leg.millis,
                        "failure": net_failure_json(&failure.stage, &failure.target, &failure.cause_chain),
                    }),
                })
                .collect::<Vec<_>>();
            Ok(serde_json::Value::from(legs).to_string())
        })
    })
}

fn mixnet_probe_tunnel(mut cx: FunctionContext) -> JsResult<JsPromise> {
    spawn_promise(&mut cx, mixnet_probe_tunnel_string)
}

// The same server with no tunnel, stage by stage: this is what tells a dead server
// from a dead tunnel. It leaves from the real IP, the one sync already shows that
// server, and zingolib keeps it user-invoked. No lock is held across the network.
fn mixnet_probe_direct_string() -> Result<String, ZingolibError> {
    let uri = with_initialized_lightclient_read(|lightclient| {
        lightclient.indexer_uri().ok_or_else(|| {
            ZingolibError::Read("the session has no server to probe".to_string())
        })
    })?;
    with_panic_guard(move || {
        let probe = RT.block_on(zingolib::mixnet::probe::probe_sync_server(
            &uri,
            zingolib::netutils::time::PROBE_LEG_TIMEOUT,
        ));
        let stages = probe
            .stages
            .iter()
            .map(|stage| {
                serde_json::json!({
                    "step": stage.step.to_string(),
                    "millis": stage.millis,
                    "failure": stage.failure.as_ref().map(|failure| {
                        net_failure_json(&failure.stage, &failure.target, &failure.cause_chain)
                    }),
                })
            })
            .collect::<Vec<_>>();
        Ok(serde_json::json!({
            "server": probe.server,
            "stages": stages,
            "chain": probe.info.as_ref().map(|info| info.chain.clone()),
            "height": probe.info.as_ref().map(|info| info.height),
        })
        .to_string())
    })
}

fn mixnet_probe_direct(mut cx: FunctionContext) -> JsResult<JsPromise> {
    spawn_promise(&mut cx, mixnet_probe_direct_string)
}

// Attach the wallet to the already-running nym-proxy that electron main owns
// for the session (ADR 0024 attach seam). Main spawns the proxy once and holds
// it across wallet switches, so a switch just re-attaches the new client to the
// same `socks5_addr` and the mixnet never re-bootstraps. Returns typed on
// failure, leaving the mode unattached so a mixnet-only send stays fail-closed.
//
// `exits` are the Exit Node identities main collected from the proxy's
// `NYM_EXIT=` lines. An attach reports them because Ready means an address AND
// a bound exit: zingolib refuses an empty report rather than mint an exitless
// Ready that no later announcement could correct.
fn attach_mixnet(mut cx: FunctionContext) -> JsResult<JsPromise> {
    let socks5_addr = cx.argument::<JsString>(0)?.value(&mut cx);
    let exit_ids = cx.argument::<JsArray>(1)?.to_vec(&mut cx)?;
    let exits = exit_ids
        .into_iter()
        .map(|value| {
            value
                .downcast::<JsString, _>(&mut cx)
                .map(|s| s.value(&mut cx))
        })
        .collect::<Result<Vec<_>, _>>()
        .or_else(|_| cx.throw_error("every mixnet exit identity must be a string"))?;

    spawn_promise(&mut cx, move || -> Result<String, ZingolibError> {
        with_initialized_lightclient(|lightclient| {
            let exits = exits
                .iter()
                .map(|candidate| ExitNodeId::parse(candidate))
                .collect::<Result<Vec<_>, _>>()
                .map_err(|e| ZingolibError::Read(cause_chain(&e)))?;
            RT.block_on(async move {
                match lightclient.attach_mixnet(&socks5_addr, &exits).await {
                    Ok(()) => Ok(object! { "status" => "ok" }.pretty(2)),
                    Err(e) => Err(ZingolibError::Read(cause_chain(&e))),
                }
            })
        })
    })
}

// The user's deliberate per-session clearnet consent: send over clearnet from
// here on, and tear the transport down. Not a death; the supervisor cancels
// its liveness watch first.
//
// Both halves, because zingolib now separates them. Transmissions follow the
// session's `TransmitPolicy`, which `disable_mixnet` deliberately does not
// touch — it only vacates the slot. A session starts under `Mixnet`, so
// switching Mixnet Mode off without this would leave every send refusing with
// "the Nym mixnet is not enabled", which is not what turning it off means
// here. The policy goes first: after the slot is vacated there is no
// transport, and a send racing between the two must find clearnet already
// consented rather than a refusal.
//
// The price fetch does not follow the policy — it is mixnet-only, and refuses
// while Mixnet Mode is off by design (zingolib 6.x, ADR 0011).
fn stop_mixnet(mut cx: FunctionContext) -> JsResult<JsPromise> {
    spawn_promise(&mut cx, move || -> Result<String, ZingolibError> {
        with_initialized_lightclient(|lightclient| {
            RT.block_on(async move {
                lightclient.set_transmit_policy(zingolib::mixnet::TransmitPolicy::Nakednet);
                lightclient.disable_mixnet().await;
            });
            Ok(object! { "status" => "ok" }.pretty(2))
        })
    })
}

// Takes the wallet off a transport that is being replaced, with no consent to
// clearnet. Sends follow the policy and not the transport, so one left at Nakednet
// goes out in the open at once, however the transport reads: this is what stands
// between a restart and an automatic broadcast leaving from the real IP. The policy
// goes first, as in `stop_mixnet` and for the same race. A send in the gap refuses
// as not enabled, which the callers already treat as "not ready yet".
fn detach_mixnet_string() -> Result<String, ZingolibError> {
    with_initialized_lightclient(|lightclient| {
        RT.block_on(async move {
            lightclient.set_transmit_policy(zingolib::mixnet::TransmitPolicy::Mixnet);
            lightclient.disable_mixnet().await;
        });
        Ok(object! { "status" => "ok" }.pretty(2))
    })
}

fn detach_mixnet(mut cx: FunctionContext) -> JsResult<JsPromise> {
    spawn_promise(&mut cx, detach_mixnet_string)
}

fn remove_transaction(mut cx: FunctionContext) -> JsResult<JsPromise> {
    let txid = cx.argument::<JsString>(0)?.value(&mut cx);

    spawn_promise(&mut cx, move || -> Result<String, ZingolibError> {
        with_initialized_lightclient(|lightclient| {
            let txid = match txid_from_hex_encoded_str(&txid) {
                Ok(txid) => txid,
                Err(e) => return Ok(object! { "error" => cause_chain(&e) }.pretty(2)),
            };
            Ok(RT.block_on(async move {
                match lightclient
                    .wallet()
                    .write()
                    .await
                    .remove_failed_transaction(txid)
                {
                    Ok(_) => object! { "status" => "Successfully removed transaction." }.pretty(2),
                    Err(e) => object! { "error" => cause_chain(&e) }.pretty(2),
                }
            }))
        })
    })
}

fn get_spendable_balance_with_address_string(address: String) -> Result<String, ZingolibError> {
    with_initialized_lightclient_read(|lightclient| {
        let address = address_from_str(&address).map_err(|e| {
            ZingolibError::Read(format!("unknown address format. {}", cause_chain(&e)))
        })?;
        RT.block_on(async move {
            match lightclient
                .max_send_value(address, AccountId::ZERO)
                .await
            {
                Ok(bal) => {
                    Ok(object! { "spendable_balance" => bal.into_u64() }.pretty(2))
                }
                Err(e) => Err(ZingolibError::Read(cause_chain(&e))),
            }
        })
    })
}

fn get_spendable_balance_with_address(mut cx: FunctionContext) -> JsResult<JsPromise> {
    let address = cx.argument::<JsString>(0)?.value(&mut cx);

    spawn_promise(&mut cx, move || get_spendable_balance_with_address_string(address))
}

fn get_spendable_balance_total_string() -> Result<String, ZingolibError> {
    with_initialized_lightclient_read(|lightclient| {
        RT.block_on(async move {
            let wallet = lightclient.wallet().read().await;
            let spendable_balance =
                match wallet.shielded_spendable_balance(AccountId::ZERO, false) {
                    Ok(bal) => bal,
                    Err(e) => return Err(ZingolibError::Read(cause_chain(&e))),
                };
            Ok(object! {
                "spendable_balance" => spendable_balance.into_u64(),
            }
            .pretty(2))
        })
    })
}

fn get_spendable_balance_total(mut cx: FunctionContext) -> JsResult<JsPromise> {
    spawn_promise(&mut cx, get_spendable_balance_total_string)
}

fn set_option_wallet(mut cx: FunctionContext) -> JsResult<JsPromise> {
    spawn_promise(&mut cx, move || -> Result<String, ZingolibError> {
        with_panic_guard(|| {
            Ok(object! { "error" => "unimplemented" }.pretty(2))
        })
    })
}


fn get_unified_addresses_string() -> Result<String, ZingolibError> {
    with_initialized_lightclient_read(|lightclient| {
        Ok(RT.block_on(async move { lightclient.unified_addresses_json().await.pretty(2) }))
    })
}

fn get_unified_addresses(mut cx: FunctionContext) -> JsResult<JsPromise> {
    spawn_promise(&mut cx, get_unified_addresses_string)
}

fn get_transparent_addresses_string() -> Result<String, ZingolibError> {
    with_initialized_lightclient_read(|lightclient| {
        Ok(RT.block_on(async move { lightclient.transparent_addresses_json().await.pretty(2) }))
    })
}

fn get_transparent_addresses(mut cx: FunctionContext) -> JsResult<JsPromise> {
    spawn_promise(&mut cx, get_transparent_addresses_string)
}

fn create_new_unified_address(mut cx: FunctionContext) -> JsResult<JsPromise> {
    let receivers = cx.argument::<JsString>(0)?.value(&mut cx);

    spawn_promise(&mut cx, move || -> Result<String, ZingolibError> {
        with_initialized_lightclient(|lightclient| {
            RT.block_on(async move {
                let mut wallet = lightclient.wallet().write().await;
                let network = wallet.chain_type();
                let receivers_available = ReceiverSelection {
                    orchard: receivers.contains('o'),
                    sapling: receivers.contains('z'),
                };
                match wallet.generate_unified_address(receivers_available, AccountId::ZERO) {
                    Ok((id, unified_address)) => {
                        Ok(json::object! {
                            "account" => u32::from(AccountId::ZERO),
                            "address_index" => id.address_index,
                            "has_orchard" => unified_address.has_orchard(),
                            "has_sapling" => unified_address.has_sapling(),
                            "has_transparent" => unified_address.has_transparent(),
                            "encoded_address" => unified_address.encode(&network),
                        }.pretty(2))
                    }
                    Err(e) => Err(ZingolibError::Read(cause_chain(&e))),
                }
            })
        })
    })
}

fn create_new_transparent_address(mut cx: FunctionContext) -> JsResult<JsPromise> {
    spawn_promise(&mut cx, move || -> Result<String, ZingolibError> {
        with_initialized_lightclient(|lightclient| {
            RT.block_on(async move {
                let mut wallet = lightclient.wallet().write().await;
                let network = wallet.chain_type();
                match wallet.generate_transparent_address(AccountId::ZERO, true) {
                    Ok((id, transparent_address)) => {
                        Ok(json::object! {
                            "account" => u32::from(id.account_id()),
                            "address_index" => id.address_index().index(),
                            "scope" => id.scope().to_string(),
                            "encoded_address" => transparent::encode_address(&network,  transparent_address),
                        }.pretty(2))
                    }
                    Err(e) => Err(ZingolibError::Read(cause_chain(&e))),
                }
            })
        })
    })
}

/// The refund (ZIP 320 ephemeral) scope address the wallet's next such
/// proposal will spend through, so a swap provider that reads a deposit's
/// origin is told the address it is going to observe. One-shot by scope, so
/// a refund never links back to the wallet's persistent t-receiver.
///
/// Derives rather than reserves. Reservation belongs to the apply step, where
/// a transaction bearing the address comes into existence (zingolib ADR 0010),
/// and a swap quote the user walks away from is exactly the case that ADR
/// protects: reserving here would spend an index on a deposit that may never
/// be paid, and the proposal would then pick the following index anyway, which
/// is not the one SwapKit was told about.
///
/// Repeated calls answer with the same address until a proposal is applied,
/// so the JS layer can ask on every re-quote.
fn derive_refund_address(mut cx: FunctionContext) -> JsResult<JsPromise> {
    spawn_promise(&mut cx, move || -> Result<String, ZingolibError> {
        with_initialized_lightclient_read(|lightclient| {
            RT.block_on(async move {
                let wallet = lightclient.wallet().read().await;
                let network = wallet.chain_type();
                let (id, address) = wallet
                    .derive_refund_addresses(1, AccountId::ZERO)
                    .map_err(|e| ZingolibError::Read(cause_chain(&e)))?
                    .into_iter()
                    .next()
                    .ok_or_else(|| {
                        ZingolibError::Read(
                            "derive_refund_addresses returned no address".to_string(),
                        )
                    })?;
                Ok(json::object! {
                    "account" => u32::from(id.account_id()),
                    "address_index" => id.address_index().index(),
                    "scope" => id.scope().to_string(),
                    "encoded_address" => transparent::encode_address(&network, address),
                }
                .pretty(2))
            })
        })
    })
}

/// Claims the address `derive_refund_address` has been answering with, so the
/// next call moves on to the following index.
///
/// A deposit paid through the source address needs none of this: applying
/// its proposal reserves the address. Every other swap does. An inbound swap
/// is paid from another wallet, and an ordinary outbound send never touches
/// the address, so nothing builds a transaction bearing it, and without a
/// claim here the next swap would be handed the same address. A provider
/// seeing one refund address on two swaps can tie them together, which is
/// what the refund scope exists to prevent.
///
/// Called once the user commits a route, so browsing quotes leaves the index
/// where it was. The address returned is the one the commit already named to
/// SwapKit, since nothing reserves refund indices while the review is open.
fn reserve_refund_address(mut cx: FunctionContext) -> JsResult<JsPromise> {
    spawn_promise(&mut cx, move || -> Result<String, ZingolibError> {
        with_initialized_lightclient(|lightclient| {
            RT.block_on(async move {
                let mut wallet = lightclient.wallet().write().await;
                let network = wallet.chain_type();
                let (id, address) = wallet
                    .generate_refund_addresses(1, AccountId::ZERO)
                    .map_err(|e| ZingolibError::Read(cause_chain(&e)))?
                    .into_iter()
                    .next()
                    .ok_or_else(|| {
                        ZingolibError::Read(
                            "generate_refund_addresses returned no address".to_string(),
                        )
                    })?;
                Ok(json::object! {
                    "account" => u32::from(id.account_id()),
                    "address_index" => id.address_index().index(),
                    "scope" => id.scope().to_string(),
                    "encoded_address" => transparent::encode_address(&network, address),
                }
                .pretty(2))
            })
        })
    })
}

fn get_wallet_save_required_string() -> Result<String, ZingolibError> {
    with_initialized_lightclient_read(|lightclient| {
        Ok(RT.block_on(async move {
            let save_required = lightclient.is_save_required().await;
            object! { "save_required" => save_required }.pretty(2)
        }))
    })
}

fn get_wallet_save_required(mut cx: FunctionContext) -> JsResult<JsPromise> {
    spawn_promise(&mut cx, get_wallet_save_required_string)
}

// FFI-exposed but currently has no JS caller. Reserved for an upcoming UI
// feature; review input validation here when the JS caller is wired up.
fn set_config_wallet_to_test(mut cx: FunctionContext) -> JsResult<JsPromise> {
    spawn_promise(&mut cx, move || -> Result<String, ZingolibError> {
        with_initialized_lightclient(|lightclient| {
            Ok(RT.block_on(async move {
                let mut wallet = lightclient.wallet().write().await;
                wallet.wallet_settings.min_confirmations = NonZeroU32::try_from(1).unwrap();
                wallet.wallet_settings.sync_config.performance_level = PerformanceLevel::Medium;
                wallet.mark_dirty();
                "Successfully set config wallet to test. (1 - Medium)".to_string()
            }))
        })
    })
}

// FFI-exposed but currently has no JS caller. Reserved for an upcoming UI
// feature; review input validation here when the JS caller is wired up.
fn set_config_wallet_to_prod(mut cx: FunctionContext) -> JsResult<JsPromise> {
    let performance_level = cx.argument::<JsString>(0)?.value(&mut cx);
    let min_confirmations = cx.argument::<JsNumber>(1)?.value(&mut cx);

    spawn_promise(&mut cx, move || -> Result<String, ZingolibError> {
        with_initialized_lightclient(|lightclient| {
            Ok(RT.block_on(async move {
                let performancetype = match performance_level.as_str() {
                    "Maximum" => PerformanceLevel::Maximum,
                    "High" => PerformanceLevel::High,
                    "Medium" => PerformanceLevel::Medium,
                    "Low" => PerformanceLevel::Low,
                    _ => return object! { "error" => "Not a valid performance level!" }.pretty(2),
                };
                // `min_confirmations` comes from the renderer through IPC. Reject 0
                // (and anything that casts to 0) instead of unwrapping — panic in this
                // async block would unwind into Neon's panic guard but corrupt wallet
                // state mid-write since we already hold the write lock.
                let min_conf_nonzero = match NonZeroU32::try_from(min_confirmations as u32) {
                    Ok(n) => n,
                    Err(_) => return object! { "error" => "min_confirmations must be >= 1" }.pretty(2),
                };
                let mut wallet = lightclient.wallet().write().await;
                wallet.wallet_settings.min_confirmations = min_conf_nonzero;
                wallet.wallet_settings.sync_config.performance_level = performancetype;
                wallet.mark_dirty();
                object! { "status" => "Successfully set config wallet to prod." }.pretty(2)
            }))
        })
    })
}

// FFI-exposed but currently has no JS caller. Reserved for an upcoming UI
// feature; review input validation here when the JS caller is wired up.
fn get_config_wallet_performance_string() -> Result<String, ZingolibError> {
    with_initialized_lightclient_read(|lightclient| {
        Ok(RT.block_on(async move {
            let wallet = lightclient.wallet().read().await;
            let performance_level = match wallet.wallet_settings.sync_config.performance_level {
                PerformanceLevel::Low => "Low",
                PerformanceLevel::Medium => "Medium",
                PerformanceLevel::High => "High",
                PerformanceLevel::Maximum => "Maximum",
            };
            object! { "performance_level" => performance_level }.pretty(2)
        }))
    })
}

fn get_config_wallet_performance(mut cx: FunctionContext) -> JsResult<JsPromise> {
    spawn_promise(&mut cx, get_config_wallet_performance_string)
}

fn get_wallet_version_string() -> Result<String, ZingolibError> {
    with_initialized_lightclient_read(|lightclient| {
        Ok(RT.block_on(async move {
            let wallet = lightclient.wallet().read().await;
            let current_version = wallet.current_version();
            let read_version = wallet.read_version();
            object! { 
                "current_version" => current_version,
                "read_version" => read_version
            }.pretty(2)
        }))
    })
}

fn get_wallet_version(mut cx: FunctionContext) -> JsResult<JsPromise> {
    spawn_promise(&mut cx, get_wallet_version_string)
}

// internal use
fn interpret_memo_string(memo_str: String) -> Result<MemoBytes, String> {
    // If the string starts with an "0x", and contains only hex chars ([a-f0-9]+) then
    // interpret it as a hex
    let s_bytes = if memo_str.to_lowercase().starts_with("0x") {
        match hex::decode(&memo_str[2..memo_str.len()]) {
            Ok(data) => data,
            Err(_) => Vec::from(memo_str.as_bytes()),
        }
    } else {
        Vec::from(memo_str.as_bytes())
    };
    MemoBytes::from_bytes(&s_bytes)
        .map_err(|_| format!("Error creating output. Memo '{:?}' is too long", memo_str))
}

fn send(mut cx: FunctionContext) -> JsResult<JsPromise> {
    let send_json = cx.argument::<JsString>(0)?.value(&mut cx);

    spawn_promise(&mut cx, move || -> Result<String, ZingolibError> {
        with_initialized_lightclient(|lightclient| {
            Ok(RT.block_on(async move {
                // Validation failures cross on the data channel as a
                // structured `{ "error": .. }` object (the same shape as
                // the propose/fee result below), never as error prose —
                // so no success can resemble a failure.
                let json_args = match json::parse(&send_json) {
                    Ok(parsed) => parsed,
                    // With the position and the character that broke it: a
                    // malformed send payload is a bug to locate, not a fact
                    // to state.
                    Err(e) => {
                        return object! { "error" => format!("it is not a valid JSON. {e}") }
                            .pretty(2);
                    }
                };
                let mut receivers = Receivers::new();
                for j in json_args.members() {
                    let recipient_address = match j["address"].as_str() {
                        Some(addr) => match ZcashAddress::try_from_encoded(addr) {
                            Ok(a) => a,
                            Err(e) => return object! { "error" => format!("Invalid address: {}", cause_chain(&e)) }.pretty(2),
                        },
                        None => return object! { "error" => "Missing address" }.pretty(2),
                    };
                    let amount = match j["amount"].as_u64() {
                        Some(a) => match Zatoshis::from_u64(a) {
                            Ok(a) => a,
                            Err(e) => return object! { "error" => format!("Invalid amount: {e}") }.pretty(2),
                        },
                        None => return object! { "error" => "Missing amount" }.pretty(2),
                    };
                    let memo = if let Some(m) = j["memo"].as_str() {
                        match interpret_memo_string(m.to_string()) {
                            Ok(memo_bytes) => Some(memo_bytes),
                            Err(e) => return object! { "error" => format!("Invalid memo: {e}") }.pretty(2),
                        }
                    } else {
                        None
                    };
                    receivers.push(zingolib::data::receivers::Receiver {
                        recipient_address,
                        amount,
                        memo,
                    });
                }
                let request = match transaction_request_from_receivers(receivers)
                {
                    Ok(request) => request,
                    Err(e) => return object! { "error" => format!("Request Error: {}", cause_chain(&e)) }.pretty(2),
                };
                // A memo-bearing deposit is not proposed here. It has its
                // own shape and its own entry point, `send_swap_deposit`,
                // because the wallet cannot attach an OP_RETURN to a
                // shielded spend at all: that took the owned spend pipeline,
                // and the pipeline is gone. Anything reaching this function
                // is an ordinary send.
                if let Some(refusal) = refuse_while_deposit_resumes(lightclient).await {
                    return refusal;
                }
                match lightclient.propose_send(request, AccountId::ZERO).await {
                    Ok(proposal) => {
                        let fee = match zingolib::data::proposal::total_fee(&proposal) {
                            Ok(fee) => fee,
                            Err(e) => return object! { "error" => cause_chain(&e) }.pretty(2),
                        };
                        object! { "fee" => fee.into_u64() }
                    }
                    Err(e) => {
                        object! { "error" => cause_chain(&e) }
                    }
                }
                .pretty(2)
            }))
        })
    })
}

/// Pays a swap deposit that carries a memo, as the two transactions the
/// shape requires: a deshield to a reserved wallet-owned transparent
/// address, then a transparent carrier paying the vault with the memo in an
/// OP_RETURN.
///
/// Separate from `send` because it is not a proposal the caller confirms —
/// it sends, and answers with both txids, the carrier last. `send` quotes a
/// fee and `confirm` transmits; there is no way to quote this shape without
/// performing it, and the swap flow never showed that fee to anyone.
///
/// Every provider that sends a memo comes through here, including the ones
/// that used to manage with a single transaction. The wallet cannot attach
/// an OP_RETURN to a shielded spend any more, so the pair is the only shape
/// that carries a memo at all. It costs one extra transaction's fee, which
/// is the price of the memo arriving.
fn send_swap_deposit(mut cx: FunctionContext) -> JsResult<JsPromise> {
    let vault_address = cx.argument::<JsString>(0)?.value(&mut cx);
    let amount = cx.argument::<JsNumber>(1)?.value(&mut cx);
    let memo_hex = cx.argument::<JsString>(2)?.value(&mut cx);

    spawn_promise(&mut cx, move || -> Result<String, ZingolibError> {
        with_initialized_lightclient(|lightclient| {
            // Validation crosses on the data channel as `{ "error": .. }`,
            // the same shape `send` uses, so no failure can read as a
            // success.
            let amount = match Zatoshis::from_u64(amount as u64) {
                Ok(amount) => amount,
                Err(e) => return Ok(object! { "error" => format!("Invalid amount: {e}") }.pretty(2)),
            };
            let bytes = match hex::decode(&memo_hex) {
                Ok(bytes) => bytes,
                Err(e) => return Ok(object! { "error" => format!("Invalid memo hex: {e}") }.pretty(2)),
            };
            let memo = match OpReturnData::new(bytes) {
                Ok(memo) => memo,
                Err(e) => return Ok(object! { "error" => format!("Invalid memo: {e}") }.pretty(2)),
            };

            Ok(RT.block_on(async move {
                // Two calls rather than one: the proposal is stored, and
                // sending it is what transmits. The pair stays behind this
                // single entry point, so the swap flow still asks once and
                // gets every txid back.
                // zingolib refuses a new proposal while an earlier deposit
                // waits to resume after its deshield, rather than dropping it.
                if let Err(e) = lightclient
                    .propose_send_with_op_return(&vault_address, amount, memo, AccountId::ZERO)
                    .await
                {
                    return swap_deposit_failure(&e).pretty(2);
                }
                match lightclient.send_stored_proposal(true).await {
                    // Deshield first, carrier last — the order the swap
                    // flow reads, which takes the last as the deposit the
                    // provider watches.
                    Ok(txids) => object! {
                        "txids" => txids.iter().map(|txid| txid.to_string()).collect::<Vec<_>>()
                    },
                    Err(e) => swap_deposit_failure(&e),
                }
                .pretty(2)
            }))
        })
    })
}

/// A swap deposit's failure, on the data channel. One that involves a deshield
/// already sent carries `after_deshield`: the deshield's txid, the OP_RETURN
/// transaction's when it was built, and `kind`. `failed` is this deposit,
/// stopped after its deshield; the renderer resumes it with
/// `resume_swap_deposit` instead of proposing again, which would deshield a
/// second time. `pending` is a refusal: an earlier deposit, maybe another
/// swap's, waits to resume, and the deshield named is that one's.
fn swap_deposit_failure(e: &LightClientError) -> json::JsonValue {
    let after_deshield = match e {
        LightClientError::SendError(SendError::OpReturnAfterDeshield {
            deshield_txid,
            op_return_txid,
            ..
        }) => Some(("failed", *deshield_txid, *op_return_txid)),
        LightClientError::SendError(SendError::OpReturnResumePending { deshield_txid }) => {
            Some(("pending", *deshield_txid, None))
        }
        _ => None,
    };
    match after_deshield {
        Some((kind, deshield_txid, op_return_txid)) => object! {
            "error" => cause_chain(e),
            "after_deshield" => object! {
                "kind" => kind,
                "deshield_txid" => deshield_txid.to_string(),
                "op_return_txid" => op_return_txid.map(|txid| txid.to_string()),
            },
        },
        None => object! { "error" => cause_chain(e) },
    }
}

/// Finishes a swap deposit whose deshield went out and whose OP_RETURN step
/// did not. With the OP_RETURN transaction already built (`op_return_txid`),
/// it is transmitted again; otherwise the stored proposal resumes from the
/// OP_RETURN step. Answers the vault payment's txid alone, or the same
/// `after_deshield` failure when it fails again.
fn resume_swap_deposit(mut cx: FunctionContext) -> JsResult<JsPromise> {
    let op_return_txid = cx.argument::<JsString>(0)?.value(&mut cx);

    spawn_promise(&mut cx, move || -> Result<String, ZingolibError> {
        with_initialized_lightclient(|lightclient| {
            Ok(RT.block_on(async move {
                let sent = if op_return_txid.is_empty() {
                    lightclient.send_stored_proposal(true).await.map(|txids| txids.into_iter().collect::<Vec<_>>())
                } else {
                    let txid = match txid_from_hex_encoded_str(&op_return_txid) {
                        Ok(txid) => txid,
                        Err(e) => return object! { "error" => format!("Invalid txid: {e}") }.pretty(2),
                    };
                    lightclient
                        .transmit_calculated(nonempty::NonEmpty::new(txid))
                        .await
                        .map(|txids| txids.into_iter().collect::<Vec<_>>())
                };
                match sent {
                    Ok(txids) => object! {
                        "txids" => txids.iter().map(|txid| txid.to_string()).collect::<Vec<_>>()
                    },
                    Err(e) => swap_deposit_failure(&e),
                }
                .pretty(2)
            }))
        })
    })
}

/// The deshield txid of the swap deposit waiting to resume, as
/// `{ "deshield_txid": <txid | null> }`. The wallet keeps it in memory, so it
/// is null after a restart.
fn pending_swap_deposit(mut cx: FunctionContext) -> JsResult<JsPromise> {
    spawn_promise(&mut cx, move || -> Result<String, ZingolibError> {
        with_initialized_lightclient_read(|lightclient| {
            Ok(RT.block_on(async move {
                let pending = lightclient.wallet().read().await.pending_op_return_deshield();
                object! { "deshield_txid" => pending.map(|txid| txid.to_string()) }.pretty(2)
            }))
        })
    })
}

/// The refusal a new send or shield gets while a swap deposit waits to resume.
/// Proposing would replace the stored deposit, and the swap could then only be
/// paid by deshielding again.
async fn refuse_while_deposit_resumes(lightclient: &LightClient) -> Option<String> {
    let pending = lightclient.wallet().read().await.pending_op_return_deshield();
    pending.map(|txid| {
        object! {
            "error" => format!(
                "A swap deposit is waiting to finish after its first transaction {txid}. Finish it from the swap screen first."
            )
        }
        .pretty(2)
    })
}

fn shield(mut cx: FunctionContext) -> JsResult<JsPromise> {
    spawn_promise(&mut cx, move || -> Result<String, ZingolibError> {
        with_initialized_lightclient(|lightclient| {
            Ok(RT.block_on(async move {
                if let Some(refusal) = refuse_while_deposit_resumes(lightclient).await {
                    return refusal;
                }
                match lightclient.propose_shield(AccountId::ZERO).await {
                    Ok(proposal) => {
                        if proposal.steps().len() != 1 {
                            return object! { "error" => "shielding transactions should not have multiple proposal steps" }.pretty(2);
                        }
                        let step = proposal
                            .steps()
                            .last();
                        let Some(value_to_shield) = step
                            .balance()
                            .proposed_change()
                            .iter()
                            .try_fold(Zatoshis::ZERO, |acc, c| acc + c.value()) else {
                                return object! { "error" => "shield amount outside valid range of zatoshis" }
                                    .pretty(2);
                        };
                        let fee = step.balance().fee_required();
                        object! {
                            "value_to_shield" => value_to_shield.into_u64(),
                            "fee" => fee.into_u64(),
                        }
                    }
                    // `ProposeShieldError::Component` wraps a
                    // `zcash_client_backend` error several layers deep; the
                    // selector failure that says why nothing could be
                    // shielded is at the bottom of them.
                    Err(e) => {
                        object! { "error" => cause_chain(&e) }
                    }
                }
                .pretty(2)
            }))
        })
    })
}

// clear_proposal: drops the proposal a quote left behind.
//
// Proposing is how this app asks what a send or a shield would cost, and
// zingolib stores the proposal it answers with — and, with it, a guard that
// keeps the sync engine paused until the proposal is consumed or cleared. A
// quote consumes nothing, so every fee shown on screen used to leave both
// behind. That was invisible while sync ended at the chain tip: pausing an
// engine that was not running does nothing. Under continuous sync the engine
// is always running, and the first fee quote would have stopped it scanning
// for the rest of the session.
fn clear_proposal(mut cx: FunctionContext) -> JsResult<JsPromise> {
    spawn_promise(&mut cx, move || -> Result<String, ZingolibError> {
        with_initialized_lightclient(|lightclient| {
            RT.block_on(async move {
                // A swap deposit waiting to resume is not a quote: clearing it
                // would leave the swap payable only by deshielding again.
                if lightclient.wallet().read().await.pending_op_return_deshield().is_none() {
                    lightclient.clear_proposal().await;
                }
            });
            Ok("OK".to_string())
        })
    })
}

fn confirm(mut cx: FunctionContext) -> JsResult<JsPromise> {
    spawn_promise(&mut cx, move || -> Result<String, ZingolibError> {
        with_initialized_lightclient(|lightclient| {
            Ok(RT.block_on(async move {
                match lightclient
                    .send_stored_proposal(true)
                    .await {
                    Ok(txids) => {
                        object! { "txids" => txids.iter().map(|txid| txid.to_string()).collect::<Vec<_>>() }
                    }
                    // The whole chain, the way every other entry point here
                    // reports one. The outermost layer alone is "Send error.",
                    // which names the call that failed and nothing about why.
                    Err(e) => {
                        object! { "error" => cause_chain(&e) }
                    }
                }
                .pretty(2)
            }))
        })
    })
}

fn delete_wallet(mut cx: FunctionContext) -> JsResult<JsPromise> {
    let server_uri = cx.argument::<JsString>(0)?.value(&mut cx);
    let chain_hint = cx.argument::<JsString>(1)?.value(&mut cx);
    let performance_level = cx.argument::<JsString>(2)?.value(&mut cx);
    let min_confirmations = cx.argument::<JsNumber>(3)?.value(&mut cx);
    let wallet_name = cx.argument::<JsString>(4)?.value(&mut cx);

    spawn_promise(&mut cx, move || -> Result<String, ZingolibError> {
        with_panic_guard(|| {
            // Naming the config that is wrong: "Config issue" alone left a
            // wallet that would not delete with no way to tell a bad server
            // uri from a bad chain hint.
            let (builder, _wallet_settings, _lightwalletd_uri) = match construct_uri_load_config(server_uri, chain_hint, performance_level, min_confirmations, wallet_name.clone()) {
                Ok(v) => v,
                Err(e) => return Ok(object! { "error" => format!("Config issue, delete failed. {}", cause_chain(&e)) }.pretty(2)),
            };
            let config = match builder.set_wallet_config(WalletConfig::Read).build() {
                Ok(c) => c,
                Err(e) => return Ok(object! { "error" => format!("Config issue, delete failed. {}", cause_chain(&e)) }.pretty(2)),
            };
            let wallet_path = config.get_wallet_path();
            // Success and failure both cross as structured JSON — never error
            // prose, so no path can resemble a failure.
            if wallet_path.exists() {
                match remove_file(&wallet_path) {
                    Ok(_) => {
                        reset_lightclient();

                        Ok(object! {
                            "status" => format!("File deleted successfully: {}", wallet_path.display())
                        }
                        .pretty(2))
                    }
                    Err(e) => Ok(object! {
                        "error" => format!("deleting file {}: {}", wallet_path.display(), e)
                    }
                    .pretty(2)),
                }
            } else {
                Ok(object! {
                    "error" => format!("File does not exist: {}", wallet_path.display())
                }
                .pretty(2))
            }
        })
    })
}
