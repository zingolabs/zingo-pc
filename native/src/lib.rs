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
const PENDING_INDEXER_DIAL_TIMEOUT: std::time::Duration = std::time::Duration::from_secs(5);

static WALLET_BASE_DIR: once_cell::sync::OnceCell<std::path::PathBuf> = once_cell::sync::OnceCell::new();

// Where the Nym client keeps its identity and topology between launches. Main sets
// it once, before any wallet opens.
static NYM_CACHE_DIR: once_cell::sync::OnceCell<std::path::PathBuf> = once_cell::sync::OnceCell::new();

// The bounds of the USD price race over Nym, as zingolib's FFI uses.
const PRICE_LIMITS: zingolib::netutils::HttpLimits = zingolib::netutils::HttpLimits {
    timeout: std::time::Duration::from_secs(90),
    max_body: 1 << 20,
};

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
use std::cell::RefCell;
use once_cell::sync::Lazy;

use bip0039::Mnemonic;
use json::object;

use zcash_address::unified::{Container, Encoding, Ufvk};
use zcash_keys::keys::UnifiedFullViewingKey;
use zip32::AccountId;
use zingolib::wallet::migration::{MigrationParams, MigrationPhase, RecommendedAction, SigningStrategy, plan_hash};
use zingolib::lightclient::migrate::{
    BatchProgressHandle, ImmediateMigrationPhase, ImmediateMigrationProgressHandle, SplitStep,
};
use zcash_protocol::consensus::{NetworkType, NetworkUpgrade, Parameters};

use zingolib::{
    KeyIdInterface, PerformanceLevel, SyncConfig, SyncMode, SyncModeError,
    SyncRecoveryObservables, TransparentAddressDiscovery,
};
use zcash_keys::encoding::AddressCodec;
use zingolib::config::{ChainType, ClientConfig, WalletConfig, construct_indexer_uri, lib_birthday};
use zingolib::data::PollReport;
use zingolib::data::parsed_address::parse_address_json;
use zingolib::lightclient::LightClient;
use zingolib::lightclient::error::{LightClientError, SendError, TransmissionError};
use zingolib::utils::conversion::txid_from_hex_encoded_str;
use zingolib::wallet::keys::unified::ReceiverSelection;
use zingolib::wallet::keys::AddressOwnership;
use zingolib::wallet::WalletSettings;
use zingolib::wallet::error::{ProposeSendError, ProposeShieldError, WalletError};
use zingolib::data::proposal::{ProportionalFeeProposal, ProportionalFeeShieldProposal, total_fee};
use zcash_client_backend::proposal::Proposal;
use zcash_protocol::{PoolType, ShieldedPool};
use zingolib::perspective::sync_progress::{SessionReport, SyncProgress};
use zingolib::data::receivers::Receivers;
use zcash_address::ZcashAddress;
use zcash_protocol::{value::Zatoshis};
use tokio::runtime::Runtime;
use zcash_protocol::memo::MemoBytes;
use zingolib::data::receivers::transaction_request_from_receivers;
use zingolib::wallet::transparent::OpReturnData;
use zingolib::netutils::{self, GrpcIndexer, Indexer, NymConfig, NymStatus, RequestTiming};

/// One indexer outside any wallet session, dialled before it returns.
async fn dial_indexer(uri: http::Uri) -> Result<GrpcIndexer, netutils::GetClientError> {
    netutils::indexer_channel(uri).await.map(GrpcIndexer::over_channel)
}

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
    cx.export_function("set_nym_cache_dir", set_nym_cache_dir)?;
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
    cx.export_function("probe_server", probe_server)?;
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
    cx.export_function("background_addresses", background::addresses)?;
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
    cx.export_function("zec_price", zec_price)?;
    cx.export_function("network_status", network_status)?;
    cx.export_function("os_reported_change", os_reported_change)?;
    cx.export_function("change_server", change_server)?;
    cx.export_function("nym_http_get", nym_http_get)?;
    cx.export_function("nym_http_post", nym_http_post)?;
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
    cx.export_function("decline", decline)?;
    cx.export_function("preview_send", preview_send)?;
    cx.export_function("preview_shield", preview_shield)?;
    cx.export_function("send_all_shielded_funds", send_all_shielded_funds)?;
    cx.export_function("preview_send_all_shielded_funds", preview_send_all_shielded_funds)?;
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

/// What failed, by the name the mobile binding gives it (zingolib ffi
/// `FailureKind`). It crosses to JavaScript as the rejection's `code`.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum FailureKind {
    Panic,
    Save,
    Initialization,
    Sync,
    Rescan,
    Read,
    Send,
    Shield,
    SendAfterDeshield,
    InvalidInput,
    Wallet,
    Indexer,
    MigrationConsentStale,
    MigrationCadenceFixed,
    MigrationSplit,
    Migration,
    Mixnet,
    WalletChainMismatch,
}

impl FailureKind {
    fn with(self, detail: impl Into<String>) -> ZingolibError {
        ZingolibError::Failed {
            failure: self,
            detail: detail.into(),
        }
    }
}

impl std::fmt::Display for FailureKind {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        formatter.write_str(match self {
            Self::Panic => "panic",
            Self::Save => "saving wallet",
            Self::Initialization => "initializing wallet",
            Self::Sync => "sync",
            Self::Rescan => "rescan",
            Self::Read => "read",
            Self::Send => "send",
            Self::Shield => "shield",
            Self::SendAfterDeshield => "send after deshield",
            Self::InvalidInput => "invalid input",
            Self::Wallet => "wallet",
            Self::Indexer => "indexer",
            Self::MigrationConsentStale => "consent stale",
            Self::MigrationCadenceFixed => "cadence fixed",
            Self::MigrationSplit => "note splitting",
            Self::Migration => "migration",
            Self::Mixnet => "mixnet",
            Self::WalletChainMismatch => "wallet chain mismatch",
        })
    }
}

/// A node's refusal of a transmission.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct NodeReject {
    pub code: i32,
    pub reason: String,
}

/// The same variants as the mobile binding's `ZingolibError`. Every failure
/// crosses to JavaScript as a rejection carrying one of them; no answer on
/// the data channel stands for a failure.
#[derive(Debug, thiserror::Error)]
pub enum ZingolibError {
    #[error("Error: Lightclient is not initialized")]
    LightclientNotInitialized,
    #[error("Error: Lightclient lock poisoned")]
    LightclientLockPoisoned,
    #[error("Error: {failure}: {detail}")]
    Failed {
        failure: FailureKind,
        detail: String,
    },
    #[error("Error: transmission: {detail}")]
    Transmission {
        detail: String,
        reject: Option<NodeReject>,
    },
    #[error("Error: offline: no indexer configured")]
    Offline,
    #[error("Error: progress side-channel lock poisoned")]
    SideChannelPoisoned,
    #[error("Error: no migration in progress")]
    MigrationNotInProgress,
    #[error("Error: a migration is already in progress")]
    MigrationAlreadyInProgress,
}

/// What a failure carries to JavaScript: the fields the mobile bridges put on
/// a rejected promise.
trait Rejection {
    /// The `FailureKind` of a `Failed`, otherwise the variant's own name.
    fn code(&self) -> String;
    /// The detail of a variant that has one, otherwise the code.
    fn message(&self) -> String;
    /// A node's refusal of a transmission.
    fn reject(&self) -> Option<&NodeReject> {
        None
    }
    /// The deshield a swap deposit's failure involves.
    fn after_deshield(&self) -> Option<&AfterDeshield> {
        None
    }
}

impl Rejection for ZingolibError {
    fn code(&self) -> String {
        match self {
            Self::LightclientNotInitialized => "LightclientNotInitialized".to_string(),
            Self::LightclientLockPoisoned => "LightclientLockPoisoned".to_string(),
            Self::Failed { failure, .. } => format!("{failure:?}"),
            Self::Transmission { .. } => "Transmission".to_string(),
            Self::Offline => "Offline".to_string(),
            Self::SideChannelPoisoned => "SideChannelPoisoned".to_string(),
            Self::MigrationNotInProgress => "MigrationNotInProgress".to_string(),
            Self::MigrationAlreadyInProgress => "MigrationAlreadyInProgress".to_string(),
        }
    }

    fn message(&self) -> String {
        match self {
            Self::Failed { detail, .. } | Self::Transmission { detail, .. } => detail.clone(),
            _ => self.code(),
        }
    }

    fn reject(&self) -> Option<&NodeReject> {
        match self {
            Self::Transmission { reject, .. } => reject.as_ref(),
            _ => None,
        }
    }
}

/// Why a request over Nym did not produce an answer, with the variants of the
/// mobile binding's `NymRequestError`. `Unreached` means nothing was sent,
/// `Lost` that the request left and the host may have acted on it, `Deadline`
/// that the caller's own bound ran out.
#[derive(Clone, Debug, PartialEq, Eq, thiserror::Error)]
pub enum NymRequestError {
    #[error("no network session: connect to an indexer first")]
    Offline,
    #[error("mixnet off: the host would see this device's IP")]
    MixnetOff,
    #[error("only https URLs are fetched")]
    NotHttps,
    #[error("invalid request: {detail}")]
    InvalidRequest { detail: String },
    #[error("unknown method: {method}")]
    UnknownMethod { method: String },
    #[error("host not reached: {detail}")]
    Unreached { detail: String },
    #[error("connection lost mid-request: {detail}")]
    Lost { detail: String },
    #[error("response body over {limit} bytes")]
    BodyTooLarge { limit: u64 },
    #[error("no answer within {after_ms} ms")]
    Deadline { after_ms: u64 },
    #[error("server answered gRPC status {code}: {detail}")]
    GrpcStatus { code: i32, detail: String },
    #[error("internal: {detail}")]
    Internal { detail: String },
}

impl Rejection for NymRequestError {
    fn code(&self) -> String {
        match self {
            Self::Offline => "Offline",
            Self::MixnetOff => "MixnetOff",
            Self::NotHttps => "NotHttps",
            Self::InvalidRequest { .. } => "InvalidRequest",
            Self::UnknownMethod { .. } => "UnknownMethod",
            Self::Unreached { .. } => "Unreached",
            Self::Lost { .. } => "Lost",
            Self::BodyTooLarge { .. } => "BodyTooLarge",
            Self::Deadline { .. } => "Deadline",
            Self::GrpcStatus { .. } => "GrpcStatus",
            Self::Internal { .. } => "Internal",
        }
        .to_string()
    }

    fn message(&self) -> String {
        self.to_string()
    }
}

fn millis(duration: std::time::Duration) -> u64 {
    u64::try_from(duration.as_millis()).unwrap_or(u64::MAX)
}

fn nym_request_error(error: LightClientError) -> NymRequestError {
    use zingolib::netutils::{HttpError, JsonCallError};
    let detail = chain_text(&error);
    match error {
        LightClientError::Offline => NymRequestError::Offline,
        LightClientError::HttpError(http) => match http {
            HttpError::NotHttps => NymRequestError::NotHttps,
            HttpError::SenderExposed => NymRequestError::MixnetOff,
            HttpError::Request(_) => NymRequestError::InvalidRequest { detail },
            HttpError::Unreached(_) => NymRequestError::Unreached { detail },
            HttpError::Lost(_) => NymRequestError::Lost { detail },
            HttpError::BodyTooLarge(limit) => NymRequestError::BodyTooLarge {
                limit: u64::try_from(limit).unwrap_or(u64::MAX),
            },
            HttpError::Deadline(after) => NymRequestError::Deadline {
                after_ms: millis(after),
            },
        },
        LightClientError::JsonCallError(call) => match call {
            JsonCallError::SenderExposed => NymRequestError::MixnetOff,
            JsonCallError::UnknownMethod(method) => NymRequestError::UnknownMethod { method },
            JsonCallError::Streaming(_) | JsonCallError::Request(_) | JsonCallError::Server(_) => {
                NymRequestError::InvalidRequest { detail }
            }
            JsonCallError::Unreached(_) => NymRequestError::Unreached { detail },
            JsonCallError::Lost(_) => NymRequestError::Lost { detail },
            JsonCallError::Answered(status) => NymRequestError::GrpcStatus {
                code: i32::from(status.code()),
                detail: status.message().to_owned(),
            },
            JsonCallError::Deadline(after) => NymRequestError::Deadline {
                after_ms: millis(after),
            },
            JsonCallError::Answer(_) => NymRequestError::Internal { detail },
        },
        _ => NymRequestError::Internal { detail },
    }
}

/// `error` as the JavaScript `Error` the mobile bridges reject with: its
/// `code` and, for a transmission a node refused, `rejectCode` and
/// `rejectReason`. A swap deposit stopped after its deshield adds
/// `afterDeshield`, which the mobile binding has no field for.
fn js_error<'a, C: Context<'a>>(cx: &mut C, error: &impl Rejection) -> JsResult<'a, JsError> {
    let thrown = cx.error(error.message())?;
    let code = cx.string(error.code());
    thrown.set(cx, "code", code)?;
    if let Some(reject) = error.reject() {
        let reject_code = cx.number(reject.code);
        thrown.set(cx, "rejectCode", reject_code)?;
        let reject_reason = cx.string(&reject.reason);
        thrown.set(cx, "rejectReason", reject_reason)?;
    }
    if let Some(after) = error.after_deshield() {
        let after_deshield = cx.empty_object();
        let kind = cx.string(after.kind);
        after_deshield.set(cx, "kind", kind)?;
        let deshield_txid = cx.string(&after.deshield_txid);
        after_deshield.set(cx, "deshieldTxid", deshield_txid)?;
        if let Some(txid) = &after.op_return_txid {
            let op_return_txid = cx.string(txid);
            after_deshield.set(cx, "opReturnTxid", op_return_txid)?;
        }
        thrown.set(cx, "afterDeshield", after_deshield)?;
    }
    Ok(thrown)
}

fn throw_zingolib_error<'a, C: Context<'a>, T>(cx: &mut C, error: &impl Rejection) -> NeonResult<T> {
    let thrown = js_error(cx, error)?;
    cx.throw(thrown)
}

#[cfg(test)]
fn failed_as(error: &ZingolibError, expected: FailureKind) -> bool {
    matches!(error, ZingolibError::Failed { failure, .. } if *failure == expected)
}


/// A failure to open wallet bytes: a chain mismatch keeps its own variant.
/// `LightClientError::FileError` holds its `io::Error` without naming it as
/// the source, and an `io::Error`'s `source()` skips the error it wraps, so
/// every `io::Error` on the way is opened directly.
fn open_error(error: &LightClientError) -> ZingolibError {
    let file_io = match error {
        LightClientError::FileError(io) => Some(io),
        _ => None,
    };
    let chain = std::iter::successors(Some(error as &(dyn std::error::Error + 'static)), |cause| {
        cause.source()
    });
    let mismatch = file_io
        .into_iter()
        .chain(chain.filter_map(|cause| cause.downcast_ref::<std::io::Error>()))
        .filter_map(std::io::Error::get_ref)
        .any(|inner| inner.is::<zingolib::wallet::disk::ChainMismatch>());
    if mismatch {
        FailureKind::WalletChainMismatch.with(chain_text(error))
    } else {
        FailureKind::Initialization.with(chain_text(error))
    }
}

fn chained<E: std::error::Error + 'static>(
    failure: FailureKind,
) -> impl FnOnce(E) -> ZingolibError {
    move |error| failure.with(chain_text(&error))
}

fn in_context<E: std::error::Error + 'static>(
    failure: FailureKind,
    context: impl std::fmt::Display,
) -> impl FnOnce(E) -> ZingolibError {
    move |error| failure.with(format!("{context}: {}", chain_text(&error)))
}


/// The one pure funnel from zingolib's error taxonomy to the typed
/// variants. Exhaustive at every level on purpose: a new zingolib variant
/// fails compilation here instead of degrading to prose in the data channel.
fn ffi_error(e: LightClientError) -> ZingolibError {
    use zingolib::lightclient::error::MigrationError;
    let detail = chain_text(&e);
    match e {
        LightClientError::SyncLaunchError
        | LightClientError::SyncNotRunning
        | LightClientError::SyncError(_)
        | LightClientError::SyncModeError(_) => FailureKind::Sync.with(detail),
        LightClientError::SyncPanicked(panic_message) => FailureKind::Panic.with(panic_message),
        LightClientError::SendError(inner) => match inner {
            SendError::ProposeShieldError(_) | SendError::CalculateShieldError(_) => {
                FailureKind::Shield.with(detail)
            }
            SendError::OpReturn(WalletError::ParseError(_))
            | SendError::OpReturn(WalletError::OpReturnRecipientNotTransparent) => {
                FailureKind::InvalidInput.with(detail)
            }
            SendError::ProposeSendError(_)
            | SendError::CalculateSendError(_)
            | SendError::RetargetError(_)
            | SendError::NoStoredProposal
            | SendError::OpReturn(_)
            | SendError::OpReturnNotCalculable
            | SendError::OpReturnSourceAddressStale => FailureKind::Send.with(detail),
            SendError::Unroutable(_) => ZingolibError::Transmission {
                detail,
                reject: None,
            },
            SendError::TransmissionError(transmission) => match transmission {
                TransmissionError::TransmissionFailed { reject, .. } => {
                    ZingolibError::Transmission {
                        detail,
                        reject: reject.map(|reject| NodeReject {
                            code: reject.code,
                            reason: reject.message,
                        }),
                    }
                }
                TransmissionError::IncorrectTransactionStatus(_) => {
                    FailureKind::Wallet.with(detail)
                }
                TransmissionError::IncorrectTxidFromServer(..) => FailureKind::Indexer.with(detail),
            },
            SendError::OpReturnAfterDeshield { .. } | SendError::OpReturnResumePending { .. } => {
                FailureKind::SendAfterDeshield.with(detail)
            }
        },
        LightClientError::ClientError(_) | LightClientError::IndexerError(_) => {
            FailureKind::Indexer.with(detail)
        }
        LightClientError::FileError(_) => FailureKind::Save.with(detail),
        LightClientError::WalletError(_) => FailureKind::Wallet.with(detail),
        LightClientError::Offline => ZingolibError::Offline,
        LightClientError::PriceError(_)
        | LightClientError::HttpError(_)
        | LightClientError::JsonCallError(_) => FailureKind::Read.with(detail),
        LightClientError::MigrationError(inner) => match inner {
            MigrationError::NoMigration => ZingolibError::MigrationNotInProgress,
            MigrationError::AlreadyInProgress => ZingolibError::MigrationAlreadyInProgress,
            MigrationError::ConsentStale => FailureKind::MigrationConsentStale.with(detail),
            MigrationError::CadenceFixed => FailureKind::MigrationCadenceFixed.with(detail),
            MigrationError::ScheduledMigrationExists => ZingolibError::MigrationAlreadyInProgress,
            MigrationError::PreSignedUnavailable
            | MigrationError::NoteSplittingRequired
            | MigrationError::DifferentAccount
            | MigrationError::IronwoodEraTooYoung { .. } => FailureKind::Migration.with(detail),
            MigrationError::SplitDidNotConverge(_)
            | MigrationError::SplitTransactionFailed(_)
            | MigrationError::SplitConfirmationTimeout => FailureKind::MigrationSplit.with(detail),
        },
    }
}

pub fn with_panic_guard<T, F>(f: F) -> Result<T, ZingolibError>
where
    F: FnOnce() -> Result<T, ZingolibError> + UnwindSafe,
{
    install_panic_hook_once();
    match panic::catch_unwind(f) {
        Ok(res) => res,
        Err(payload) => Err(FailureKind::Panic.with(format_panic_text(payload))),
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

thread_local! {
    static LAST_PANIC: RefCell<PanicReport> = RefCell::new(PanicReport::default());
}

fn set_last_panic(report: PanicReport) {
    LAST_PANIC.with(|last| *last.borrow_mut() = report);
}

fn take_last_panic() -> PanicReport {
    LAST_PANIC.with(|last| std::mem::take(&mut *last.borrow_mut()))
}

fn location_text(info: &PanicHookInfo<'_>) -> String {
    info.location().map_or_else(
        || "an unknown location".to_string(),
        |location| format!("{}:{}:{}", location.file(), location.line(), location.column()),
    )
}

static PANIC_HOOK_ONCE: Once = Once::new();

/// - Replaces the process-wide panic hook once.
/// - The hook writes each panic's message, location and backtrace to the `log` sink and to stderr.
/// - The hook stores the report for the panicking thread alone.
fn install_panic_hook_once() {
    PANIC_HOOK_ONCE.call_once(|| {
        panic::set_hook(Box::new(|info: &PanicHookInfo<'_>| {
            let payload = zingolib::data::panic_text(info.payload());
            let location = location_text(info);
            let (file, line, col) = info.location()
                .map(|l| (Some(l.file().to_string()), Some(l.line()), Some(l.column())))
                .unwrap_or((None, None, None));
            let bt = Backtrace::force_capture().to_string();

            let report_text = format!("panic at {location}: {payload}\n{}", clean_backtrace(&bt));
            log::error!("{report_text}");
            eprintln!("{report_text}");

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

    let fallback = zingolib::data::panic_text(payload.as_ref());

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
// lock across its whole run) is in flight. A global, so a poll on any thread reads it.
static DRAIN_PROGRESS: Lazy<Mutex<Option<ImmediateMigrationProgressHandle>>> = Lazy::new(|| Mutex::new(None));

// A clone of the active execute_due_parts batch's live-progress handle, read by
// execute_due_parts_status() without the client lock. Same pattern as DRAIN_PROGRESS.
static BATCH_PROGRESS: Lazy<Mutex<Option<BatchProgressHandle>>> = Lazy::new(|| Mutex::new(None));

// The open wallet's network status, kept beside the client so a read needs no lock on it.
type NetworkStatusWatch = tokio::sync::watch::Receiver<Option<zingolib::lightclient::NetworkStatus>>;
static NETWORK_STATUS: Lazy<Mutex<Option<NetworkStatusWatch>>> = Lazy::new(|| Mutex::new(None));

/// The server of a wallet that was opened without one because it did not
/// answer. Every sync launch dials it again.
static PENDING_INDEXER_URI: Lazy<Mutex<Option<http::Uri>>> = Lazy::new(|| Mutex::new(None));

fn pending_indexer() -> Option<http::Uri> {
    PENDING_INDEXER_URI.lock().unwrap_or_else(|poisoned| poisoned.into_inner()).clone()
}

fn keep_pending_indexer(uri: Option<http::Uri>) {
    *PENDING_INDEXER_URI.lock().unwrap_or_else(|poisoned| poisoned.into_inner()) = uri;
}

/// Dials the pending server without the client lock, and attaches it under a
/// brief write lock once it answers.
fn attach_pending_indexer() {
    let Some(uri) = pending_indexer() else { return };
    let reachable =
        RT.block_on(async { tokio::time::timeout(PENDING_INDEXER_DIAL_TIMEOUT, dial_indexer(uri.clone())).await });
    if !matches!(reachable, Ok(Ok(_))) {
        return;
    }
    let attached = with_initialized_lightclient(|lightclient| {
        // Another wallet may have been opened while the dial ran.
        if pending_indexer() != Some(uri.clone()) {
            return Ok(false);
        }
        Ok(RT.block_on(lightclient.set_indexer_uri(uri)).is_ok())
    });
    if matches!(attached, Ok(true)) {
        keep_pending_indexer(None);
    }
}

fn keep_network_status(watch: Option<NetworkStatusWatch>) {
    let mut slot = NETWORK_STATUS.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    *slot = watch;
}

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

/// Ends the outgoing client's sync session and its save task, and drops it.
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
///
/// The save task is detached the same way, and holds the wallet on its own. A
/// zero timeout polls its shutdown once, which is what tells it to end: it
/// writes what is left within a second and returns.
fn retire_client(slot: &mut Option<LightClient>) {
    if let Some(mut outgoing) = slot.take() {
        // `SyncNotRunning` is the ordinary case — a client that never synced,
        // or one whose engine has already ended.
        let _ = outgoing.stop_sync();
        let _ = RT.block_on(async {
            tokio::time::timeout(std::time::Duration::ZERO, outgoing.shutdown_save_task()).await
        });
    }
}

/// Closes the open wallet, if any, and waits for its last save, so that nothing
/// writes its file afterwards.
fn close_and_wait_for_save() {
    keep_network_status(None);
    if let Some(mut outgoing) = with_lightclient_write(|slot| slot.take()) {
        let _ = outgoing.stop_sync();
        if let Err(e) = RT.block_on(outgoing.shutdown_save_task()) {
            log::warn!("the last save of a wallet being closed failed: {e}");
        }
    }
}

fn reset_lightclient() {
    keep_network_status(None);
    keep_pending_indexer(None);
    with_lightclient_write(|slot| {
        retire_client(slot);
    });
}

fn store_client(lightclient: LightClient) -> Result<(), ZingolibError> {
    keep_network_status(Some(lightclient.network_status()));
    with_lightclient_write(|slot| {
        retire_client(slot);
        *slot = Some(lightclient);
    });
    Ok(())
}

/// Sets the Nym cache directory, answering false when one was already set.
fn set_nym_cache_dir(mut cx: FunctionContext) -> JsResult<JsBoolean> {
    let path_str = cx.argument::<JsString>(0)?.value(&mut cx);
    let stored = NYM_CACHE_DIR.set(std::path::PathBuf::from(path_str)).is_ok();
    Ok(cx.boolean(stored))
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

fn chain_type_of(chain_hint: &str) -> Result<ChainType, ZingolibError> {
    match chain_hint {
        "main" => Ok(ChainType::Mainnet),
        "test" => Ok(ChainType::Testnet),
        "regtest" => Ok(ChainType::DEFAULT_REGTEST),
        _ => Err(FailureKind::Initialization.with("Not a valid chain hint!".to_string())),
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
        .map_err(|e| FailureKind::Initialization.with(format!("Invalid lightwalletd uri: {}", chain_text(&e))))?;

    let chaintype = chain_type_of(&chain_hint)?;
    let performancetype = match performance_level.as_str() {
        "Maximum" => PerformanceLevel::Maximum,
        "High" => PerformanceLevel::High,
        "Medium" => PerformanceLevel::Medium,
        "Low" => PerformanceLevel::Low,
        _ => return Err(FailureKind::Initialization.with("Not a valid performance level!".to_string())),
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
            .map_err(|_| FailureKind::Initialization.with("min_confirmations must be greater than 0"))?,
    };

    let mut builder = ClientConfig::builder()
        .set_chain_type(chaintype)
        .set_wallet_name(wallet_name)
        .set_nym(session_nym());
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
            .map_err(|e| FailureKind::Initialization.with(chain_text(&e)))?;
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
        Err(e) => throw_zingolib_error(&mut cx, &e),
    }
}

/// The file the open wallet was read from, which the renderer keeps as the
/// wallet's last known path.
fn wallet_path(mut cx: FunctionContext) -> JsResult<JsString> {
    let res = with_initialized_lightclient_read(|lightclient| Ok(lightclient.wallet_path().display().to_string()));
    match res {
        Ok(v) => Ok(cx.string(v)),
        Err(e) => throw_zingolib_error(&mut cx, &e),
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
            .map_err(|e| FailureKind::Initialization.with(chain_text(&e)))?;
        Ok(config.get_wallet_path().exists())
    });

    match res {
        Ok(v) => Ok(cx.boolean(v)),
        Err(e) => throw_zingolib_error(&mut cx, &e),
    }
}

// Create a new wallet and return the seed for the newly created wallet.
fn init_new(mut cx: FunctionContext) -> JsResult<JsPromise> {
    let server_uri = cx.argument::<JsString>(0)?.value(&mut cx);
    let chain_hint = cx.argument::<JsString>(1)?.value(&mut cx);
    let performance_level = cx.argument::<JsString>(2)?.value(&mut cx);
    let min_confirmations = cx.argument::<JsNumber>(3)?.value(&mut cx);
    let wallet_name = cx.argument::<JsString>(4)?.value(&mut cx);

    spawn_promise(&mut cx, move || -> Result<String, ZingolibError> {
        with_panic_guard(|| {
            reset_lightclient();
            let offline = server_uri.is_empty();
            let chain_type = chain_type_of(&chain_hint)?;
            let (builder, wallet_settings, lightwalletd_uri) =
                construct_uri_load_config(server_uri, chain_hint, performance_level, min_confirmations, wallet_name)?;
            // The NewSeed wallet derives its birthday from this height
            // (chain_height - 100): the server's tip, or with no server
            // zingolib's Library Birthday, as the mobile binding does.
            let chain_height = if offline {
                lib_birthday(chain_type)
            } else {
                RT.block_on(async move {
                    // `GetClientError::Transport` is `transparent` over tonic's
                    // `transport::Error`, whose Display is the bare words "transport
                    // error" — the DNS/TLS/refused-connection cause that names what
                    // actually failed lives in `source()`.
                    let mut indexer = dial_indexer(lightwalletd_uri)
                        .await
                        .map_err(|e| chain_text(&e))?;
                    indexer
                        .get_latest_block(INDEXER_REQUEST_TIMEOUT)
                        .await
                        .map(|block_id| block_id.height as u32)
                        .map_err(|e| chain_text(&e))
                })
                .map_err(|detail| FailureKind::Initialization.with(detail))?
            };
            let config = builder
                .set_wallet_config(WalletConfig::NewSeed {
                    no_of_accounts: NonZeroU32::try_from(1).expect("hard-coded integer"),
                    chain_height,
                    wallet_settings,
                })
                .build()
                .map_err(|e| FailureKind::Initialization.with(chain_text(&e)))?;
            let mut lightclient = match RT.block_on(async { LightClient::new(config, false).await }) {
                Ok(l) => l,
                Err(e) => return Err(FailureKind::Initialization.with(chain_text(&e))),
            };
            // save the wallet file here
            RT.block_on(async { lightclient.save_task().await });
            let _ = store_client(lightclient);

            opened_wallet_string()
        })
    })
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
            .map_err(|e| FailureKind::Initialization.with(chain_text(&e)))?;
        let config = builder
            .set_wallet_config(WalletConfig::MnemonicPhrase {
                mnemonic_phrase: mnemonic.phrase().to_string(),
                no_of_accounts: NonZeroU32::try_from(1).expect("hard-coded integer"),
                birthday: birthday as u32,
                wallet_settings,
            })
            .build()
            .map_err(|e| FailureKind::Initialization.with(chain_text(&e)))?;
        let mut lightclient = match RT.block_on(async { LightClient::new(config, false).await }) {
            Ok(l) => l,
            Err(e) => return Err(FailureKind::Initialization.with(chain_text(&e))),
        };
        // save the wallet file here
        RT.block_on(async { lightclient.save_task().await });
        let _ = store_client(lightclient);

        opened_wallet_string()
    })
}

fn init_from_seed(mut cx: FunctionContext) -> JsResult<JsPromise> {
    let seed = cx.argument::<JsString>(0)?.value(&mut cx);
    let birthday = cx.argument::<JsNumber>(1)?.value(&mut cx);
    let server_uri = cx.argument::<JsString>(2)?.value(&mut cx);
    let chain_hint = cx.argument::<JsString>(3)?.value(&mut cx);
    let performance_level = cx.argument::<JsString>(4)?.value(&mut cx);
    let min_confirmations = cx.argument::<JsNumber>(5)?.value(&mut cx);
    let wallet_name = cx.argument::<JsString>(6)?.value(&mut cx);

    spawn_promise(&mut cx, move || {
        init_from_seed_string(
            seed,
            birthday,
            server_uri,
            chain_hint,
            performance_level,
            min_confirmations,
            wallet_name,
        )
    })
}

fn init_from_ufvk(mut cx: FunctionContext) -> JsResult<JsPromise> {
    let ufvk = cx.argument::<JsString>(0)?.value(&mut cx);
    let birthday = cx.argument::<JsNumber>(1)?.value(&mut cx);
    let server_uri = cx.argument::<JsString>(2)?.value(&mut cx);
    let chain_hint = cx.argument::<JsString>(3)?.value(&mut cx);
    let performance_level = cx.argument::<JsString>(4)?.value(&mut cx);
    let min_confirmations = cx.argument::<JsNumber>(5)?.value(&mut cx);
    let wallet_name = cx.argument::<JsString>(6)?.value(&mut cx);

    spawn_promise(&mut cx, move || -> Result<String, ZingolibError> {
        with_panic_guard(|| {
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
                .map_err(|e| FailureKind::Initialization.with(chain_text(&e)))?;
            let mut lightclient = match RT.block_on(async { LightClient::new(config, false).await }) {
                Ok(l) => l,
                Err(e) => return Err(FailureKind::Initialization.with(chain_text(&e))),
            };
            // save the wallet file here
            RT.block_on(async { lightclient.save_task().await });
            let _ = store_client(lightclient);

            opened_wallet_string()
        })
    })
}

/// Opens the wallet file `config` names, under the caller's `settings`, and
/// starts its save task.
fn open_wallet_file(
    config: zingolib::config::ClientConfig,
    settings: &WalletSettings,
) -> Result<LightClient, ZingolibError> {
    let lightclient = RT
        .block_on(LightClient::new(config, false))
        .map_err(|e| open_error(&e))?;
    Ok(settle_opened_wallet(lightclient, settings))
}

/// Puts the caller's `settings` in force on a wallet just read from its file,
/// and starts its save task.
fn settle_opened_wallet(mut lightclient: LightClient, settings: &WalletSettings) -> LightClient {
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
        // The file keeps the settings the wallet was created with. The ones the
        // caller opens it with are the ones in force, as in the mobile binding.
        let stored = &mut wallet.wallet_settings;
        if stored.sync_config.performance_level != settings.sync_config.performance_level
            || stored.sync_config.shutdown_on_completion != settings.sync_config.shutdown_on_completion
            || stored.min_confirmations != settings.min_confirmations
        {
            stored.sync_config.performance_level = settings.sync_config.performance_level;
            stored.sync_config.shutdown_on_completion = settings.sync_config.shutdown_on_completion;
            stored.min_confirmations = settings.min_confirmations;
            wallet.mark_dirty();
        }
    });

    // save the wallet file here
    RT.block_on(async { lightclient.save_task().await });
    lightclient
}

fn init_from_b64(mut cx: FunctionContext) -> JsResult<JsPromise> {
    let server_uri = cx.argument::<JsString>(0)?.value(&mut cx);
    let chain_hint = cx.argument::<JsString>(1)?.value(&mut cx);
    let performance_level = cx.argument::<JsString>(2)?.value(&mut cx);
    let min_confirmations = cx.argument::<JsNumber>(3)?.value(&mut cx);
    let wallet_name = cx.argument::<JsString>(4)?.value(&mut cx);

    spawn_promise(&mut cx, move || -> Result<String, ZingolibError> {
        with_panic_guard(|| {
            open_wallet(server_uri, chain_hint, performance_level, min_confirmations, wallet_name)?;
            opened_wallet_string()
        })
    })
}

/// Opens the wallet file `wallet_name` as the open wallet. A server that does
/// not answer does not stop it: the wallet opens without one and the server is
/// kept to dial again.
fn open_wallet(
    server_uri: String,
    chain_hint: String,
    performance_level: String,
    min_confirmations: f64,
    wallet_name: String,
) -> Result<(), ZingolibError> {
    {
        // Read the existing wallet file from disk (Read variant).
        let config_for = |server_uri: String| {
            let (builder, wallet_settings, lightwalletd_uri) = construct_uri_load_config(
                server_uri,
                chain_hint.clone(),
                performance_level.clone(),
                min_confirmations,
                wallet_name.clone(),
            )?;
            let config = builder
                .set_wallet_config(WalletConfig::Read)
                .build()
                .map_err(|e| FailureKind::Initialization.with(chain_text(&e)))?;
            Ok::<_, ZingolibError>((config, wallet_settings, lightwalletd_uri))
        };
        let names_a_server = !server_uri.is_empty();
        let (config, wallet_settings, lightwalletd_uri) = config_for(server_uri)?;
        // Before the wallet that was open is let go: a refusal here leaves it
        // where it was.
        background::refuse_a_file_it_holds(&config.get_wallet_path())?;
        reset_lightclient();
        let (lightclient, pending) = match RT.block_on(LightClient::new(config, false)) {
            Ok(lightclient) => (lightclient, None),
            // The server did not answer. The wallet opens without one, so its
            // owner still reaches the funds' record and the keys, and the
            // server is dialed again on every sync launch.
            Err(LightClientError::ClientError(_)) if names_a_server => {
                let (config, _, _) = config_for(String::new())?;
                let lightclient = RT
                    .block_on(LightClient::new(config, false))
                    .map_err(|e| open_error(&e))?;
                (lightclient, Some(lightwalletd_uri))
            }
            Err(e) => return Err(open_error(&e)),
        };
        let _ = store_client(settle_opened_wallet(lightclient, &wallet_settings));
        keep_pending_indexer(pending);
        Ok(())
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
                    .map_err(|e| FailureKind::Save.with(format!("writing wallet file: {e}")))?;
                Ok(format!("Wallet saved successfully. Size: {} bytes.", wallet_bytes.len()))
            }
            Ok(None) => Ok("Wallet is empty. Nothing to save.".to_string()),
            Err(e) => Err(FailureKind::Save.with(chain_text(&e))),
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
                    Err(e) => Err(FailureKind::Save.with(format!(
                        "save failed. {}\nRestarting save task...",
                        chain_text(&e)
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
        Err(e) => throw_zingolib_error(&mut cx, &e),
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
        Err(e) => throw_zingolib_error(&mut cx, &e),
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

/// The wallet's own chain as the app names it, so it is known with no server.
fn chain_name_short(chain: ChainType) -> &'static str {
    match chain {
        ChainType::Mainnet => "main",
        ChainType::Testnet => "test",
        ChainType::Regtest(_) => "regtest",
    }
}

fn get_seed_string() -> Result<String, ZingolibError> {
    with_initialized_lightclient_read(|lightclient| {
        RT.block_on(async move {
            let wallet = lightclient.wallet().read().await;
            match wallet.recovery_info() {
                Some(recovery_info) => {
                    let mut val = serde_json::to_value(&recovery_info).unwrap_or(serde_json::Value::Null);
                    if let Some(obj) = val.as_object_mut() {
                        obj.insert(
                            "chain_name".to_string(),
                            serde_json::Value::String(chain_name_short(wallet.chain_type()).to_string()),
                        );
                    }
                    serde_json::to_string_pretty(&val)
                        .map_err(in_context(FailureKind::Read, "get seed. failed to serialize"))
                }
                None => Err(FailureKind::Read.with("get seed. no mnemonic found. wallet loaded from key.")),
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
/// The encoded UFVK of account 0.
async fn account_ufvk(lightclient: &LightClient) -> Result<String, ZingolibError> {
    let wallet = lightclient.wallet().read().await;
    let ufvk: UnifiedFullViewingKey = wallet
        .unified_key_store
        .get(&AccountId::ZERO)
        .expect("account 0 must always exist")
        .try_into()
        .map_err(|e: zingolib::wallet::error::KeyError| FailureKind::Read.with(chain_text(&e)))?;
    Ok(zingolib::wallet::keys::unified::encode_ufvk(
        &ufvk,
        &wallet.chain_type(),
    ))
}

fn get_ufvk_string() -> Result<String, ZingolibError> {
    with_initialized_lightclient_read(|lightclient| {
        RT.block_on(async move {
            let ufvk = account_ufvk(lightclient).await?;
            let wallet = lightclient.wallet().read().await;
            let mut answer = object! {
                "ufvk" => ufvk,
                "birthday" => u32::from(wallet.birthday()),
                "chain_name" => chain_name_short(wallet.chain_type())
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
/// Same rendering as the mobile binding (zingolib ffi `chain_text`): a link
/// is appended only when the text so far does not already hold it, and the
/// walk goes on either way.
const CAUSE_CHAIN_SEPARATOR: &str = ": ";
const CAUSE_CHAIN_SEPARATOR_AFTER_SENTENCE: &str = " ";

fn chain_text(error: &(dyn std::error::Error + 'static)) -> String {
    let mut text = error.to_string();
    let mut link = error.source();
    while let Some(cause) = link {
        let cause_text = cause.to_string();
        if !text.contains(&cause_text) {
            text.push_str(if text.ends_with(['.', '!', '?', ':']) {
                CAUSE_CHAIN_SEPARATOR_AFTER_SENTENCE
            } else {
                CAUSE_CHAIN_SEPARATOR
            });
            text.push_str(&cause_text);
        }
        link = cause.source();
    }
    text
}

#[cfg(test)]
mod chain_text_tests {
    use super::chain_text;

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
            chain_text(&error),
            "server error: server request failed: status: Unavailable, message: \"connection refused\"",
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
            chain_text(&Echoing(Status)),
            "outer: status: Unavailable, message: \"connection refused\"",
        );
    }

    #[test]
    fn an_error_with_no_cause_reads_as_itself() {
        assert_eq!(chain_text(&Status), "status: Unavailable, message: \"connection refused\"");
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
fn spawn_promise<'a, C, F, E>(cx: &mut C, work: F) -> JsResult<'a, JsPromise>
where
    C: Context<'a>,
    F: FnOnce() -> Result<String, E> + Send + 'static,
    E: Rejection + Send + 'static,
{
    let (deferred, promise) = cx.promise();
    let channel = cx.channel();
    RT.spawn_blocking(move || {
        let answer = work();
        deferred.settle_with(&channel, move |mut cx| match answer {
            Ok(msg) => Ok(cx.string(msg)),
            Err(err) => throw_zingolib_error(&mut cx, &err),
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
                    return Err(FailureKind::Read.with(format!("failed to parse uri. {e}")));
                }
            };
            match RT.block_on(async move {
                // "transport error" alone says nothing about which server
                // the user typed is unreachable, or why. Walk the chain.
                let mut indexer = dial_indexer(lightwalletd_uri)
                    .await
                    .map_err(|e| chain_text(&e))?;
                indexer
                    .get_latest_block(INDEXER_REQUEST_TIMEOUT)
                    .await
                    .map_err(|e| chain_text(&e))
            }) {
                Ok(block_id) => Ok(block_id.height.to_string()),
                Err(e) => Err(FailureKind::Read.with(e)),
            }
        })
    })
}

const PROBE_CONNECT_TIMEOUT: std::time::Duration = netutils::time::INDEXER_CONNECT_TIMEOUT;
const PROBE_REQUEST_TIMEOUT: std::time::Duration = netutils::time::UNARY_RPC_TIMEOUT;

struct ProbeTarget {
    host: String,
    port: u16,
    resolved: Vec<std::net::IpAddr>,
    literal: bool,
}

enum Probe {
    Verified {
        target: ProbeTarget,
        latency_ms: u64,
        info: Box<zingolib::data::ServerInfo>,
    },
    Unresolved {
        host: String,
        port: u16,
        cause: String,
    },
    Unreachable {
        target: ProbeTarget,
        cause: String,
    },
    NoAnswer {
        target: ProbeTarget,
        after: std::time::Duration,
    },
    Refused {
        target: ProbeTarget,
        cause: String,
    },
}

/// Dial gave up at the connect timeout (connector's `Elapsed` / OS `TimedOut` in the chain)
fn dial_timed_out(error: &netutils::GetClientError) -> bool {
    let mut link = std::error::Error::source(error);
    while let Some(cause) = link {
        if cause.is::<tokio::time::error::Elapsed>()
            || cause
                .downcast_ref::<std::io::Error>()
                .is_some_and(|io| io.kind() == std::io::ErrorKind::TimedOut)
        {
            return true;
        }
        link = cause.source();
    }
    false
}

async fn resolve(host: &str) -> Result<Vec<std::net::IpAddr>, String> {
    let addresses = tokio::time::timeout(PROBE_CONNECT_TIMEOUT, netutils::dns::lookup(host))
        .await
        .map_err(|elapsed| chain_text(&elapsed))?
        .map_err(|cause| chain_text(&cause))?;
    let mut resolved: Vec<std::net::IpAddr> = Vec::new();
    for address in addresses {
        if !resolved.contains(&address) {
            resolved.push(address);
        }
    }
    Ok(resolved)
}

impl Probe {
    async fn of(uri: http::Uri) -> Self {
        let host = uri.host().unwrap_or_default().to_string();
        let port = uri
            .port_u16()
            .unwrap_or(if uri.scheme_str() == Some("https") { 443 } else { 80 });
        let literal = host
            .trim_start_matches('[')
            .trim_end_matches(']')
            .parse::<std::net::IpAddr>();
        let target = match literal {
            Ok(ip) => ProbeTarget { host, port, resolved: vec![ip], literal: true },
            Err(_) => {
                let resolved = match resolve(&host).await {
                    Ok(resolved) => resolved,
                    Err(cause) => return Self::Unresolved { host, port, cause },
                };
                ProbeTarget { host, port, resolved, literal: false }
            }
        };
        let mut indexer = match dial_indexer(uri.clone()).await {
            Ok(indexer) => indexer,
            Err(cause) if dial_timed_out(&cause) => {
                return Self::NoAnswer { target, after: PROBE_CONNECT_TIMEOUT };
            }
            Err(cause) => {
                return Self::Unreachable { target, cause: chain_text(&cause) };
            }
        };
        let started = std::time::Instant::now();
        match indexer.get_lightd_info(PROBE_REQUEST_TIMEOUT).await {
            Ok(info) => Self::Verified {
                target,
                latency_ms: u64::try_from(started.elapsed().as_millis()).unwrap_or(u64::MAX),
                info: Box::new(zingolib::data::ServerInfo::from_lightd_info(info, uri)),
            },
            Err(netutils::IndexerError::Deadline(_)) => Self::NoAnswer {
                target,
                after: PROBE_REQUEST_TIMEOUT,
            },
            Err(
                failure @ (netutils::IndexerError::Unreached(_) | netutils::IndexerError::Lost(_)),
            ) => Self::Unreachable { target, cause: chain_text(&failure) },
            Err(failure @ netutils::IndexerError::Answered(_)) => Self::Refused {
                target,
                cause: chain_text(&failure),
            },
        }
    }

    fn report(self) -> String {
        let report = match self {
            Self::Verified { target, latency_ms, info } => {
                let mut report = probe_target_json(target);
                report["outcome"] = "verified".into();
                report["latency_ms"] = latency_ms.into();
                report["chain_name"] = info.chain_name.clone().into();
                report["block_height"] = info.latest_block_height.into();
                report["details"] = json::JsonValue::from(*info);
                report
            }
            Self::Unresolved { host, port, cause } => object! {
                "outcome" => "unresolved",
                "host" => host,
                "port" => port,
                "cause" => cause,
            },
            Self::Unreachable { target, cause } => {
                let mut report = probe_target_json(target);
                report["outcome"] = "unreachable".into();
                report["cause"] = cause.into();
                report
            }
            Self::NoAnswer { target, after } => {
                let mut report = probe_target_json(target);
                report["outcome"] = "noAnswer".into();
                report["after_seconds"] = after.as_secs().into();
                report
            }
            Self::Refused { target, cause } => {
                let mut report = probe_target_json(target);
                report["outcome"] = "refused".into();
                report["cause"] = cause.into();
                report
            }
        };
        report.pretty(2)
    }
}

fn probe_target_json(target: ProbeTarget) -> json::JsonValue {
    object! {
        "host" => target.host,
        "port" => target.port,
        "resolved" => target.resolved.iter().map(|ip| ip.to_string()).collect::<Vec<_>>(),
        "literal" => target.literal,
    }
}

fn probe_server_string(server_uri: String) -> Result<String, ZingolibError> {
    with_panic_guard(|| {
        let uri = construct_indexer_uri(server_uri).map_err(chained(FailureKind::InvalidInput))?;
        if uri.host().is_none_or(str::is_empty) {
            return Err(FailureKind::InvalidInput.with("the server address has no host"));
        }
        Ok(RT.block_on(Probe::of(uri)).report())
    })
}

/// How far a check of any server got, without a wallet: the ffi's
/// `probe_server`. A server that fails is an answer, not a rejection.
fn probe_server(mut cx: FunctionContext) -> JsResult<JsPromise> {
    let server_uri = cx.argument::<JsString>(0)?.value(&mut cx);
    spawn_promise(&mut cx, move || probe_server_string(server_uri))
}

#[cfg(test)]
mod probe_server_tests {
    use std::io::Read;
    use std::net::{TcpListener, TcpStream};
    use std::time::{Duration, Instant};

    use super::*;

    const LOOPBACK_ANY_PORT: &str = "127.0.0.1:0";
    #[cfg(not(windows))]
    const BACKLOG_FULL_SIGNAL: Duration = Duration::from_millis(250);
    const TIMER_SLACK: Duration = Duration::from_secs(5);
    const H2_PREFACE_LEN: usize = 24;
    const H2_FRAME_HEADER_LEN: usize = 9;
    const H2_HEADERS_FRAME: u8 = 0x1;
    const READ_CHUNK: usize = 4096;

    fn outcome(server: &str) -> json::JsonValue {
        json::parse(&probe_server_string(server.to_string()).expect("a probe reports"))
            .expect("a probe reports json")
    }

    fn timed_outcome(server: &str) -> (json::JsonValue, Duration) {
        let started = Instant::now();
        let report = outcome(server);
        (report, started.elapsed())
    }

    fn local_listener() -> (TcpListener, u16) {
        let listener = TcpListener::bind(LOOPBACK_ANY_PORT).expect("a local listener");
        let port = listener.local_addr().expect("a local address").port();
        (listener, port)
    }

    fn free_port() -> u16 {
        local_listener().1
    }

    fn serve(handle: fn(TcpStream)) -> u16 {
        let (listener, port) = local_listener();
        std::thread::spawn(move || {
            for stream in listener.incoming().flatten() {
                handle(stream);
            }
        });
        port
    }

    // A full backlog drops the connection on Unix; Windows refuses it instead.
    #[cfg(not(windows))]
    fn blackhole() -> (TcpListener, Vec<TcpStream>, u16) {
        let (listener, port) = local_listener();
        let address = listener.local_addr().expect("a local address");
        let mut queued = Vec::new();
        while let Ok(stream) = TcpStream::connect_timeout(&address, BACKLOG_FULL_SIGNAL) {
            queued.push(stream);
        }
        (listener, queued, port)
    }

    fn read_until_headers_frame(stream: &mut TcpStream) {
        let mut received = Vec::new();
        let mut chunk = [0u8; READ_CHUNK];
        loop {
            let read = stream.read(&mut chunk).expect("the client keeps writing");
            assert!(read > 0, "the client closed before sending a request");
            received.extend_from_slice(&chunk[..read]);
            let mut cursor = H2_PREFACE_LEN;
            while received.len() >= cursor + H2_FRAME_HEADER_LEN {
                if received[cursor + 3] == H2_HEADERS_FRAME {
                    return;
                }
                let length = usize::from(received[cursor]) << 16
                    | usize::from(received[cursor + 1]) << 8
                    | usize::from(received[cursor + 2]);
                cursor += H2_FRAME_HEADER_LEN + length;
            }
        }
    }

    fn close_after_the_request(mut stream: TcpStream) {
        read_until_headers_frame(&mut stream);
    }

    fn never_answer(mut stream: TcpStream) {
        let mut sink = [0u8; READ_CHUNK];
        while matches!(stream.read(&mut sink), Ok(read) if read > 0) {}
    }

    fn assert_no_answer_after(report: &json::JsonValue, elapsed: Duration, bound: Duration) {
        assert_eq!(report["outcome"], "noAnswer", "{report:#}");
        assert_eq!(report["after_seconds"], bound.as_secs());
        assert!(elapsed >= bound, "gave up after {elapsed:?}, before {bound:?}");
        assert!(
            elapsed < bound + TIMER_SLACK,
            "gave up after {elapsed:?}, long past {bound:?}"
        );
    }

    #[test]
    fn an_address_without_a_host_is_invalid_input() {
        for server in ["", "http://"] {
            assert!(
                probe_server_string(server.to_string())
                    .is_err_and(|error| failed_as(&error, FailureKind::InvalidInput)),
                "{server:?} has no host"
            );
        }
    }

    #[test]
    fn a_host_that_does_not_resolve_reports_unresolved() {
        let report = outcome("https://zingo-probe.invalid:9067");
        assert_eq!(report["outcome"], "unresolved");
        assert_eq!(report["host"], "zingo-probe.invalid");
        assert_eq!(report["port"], 9067);
    }

    #[test]
    fn a_closed_port_on_a_literal_address_reports_unreachable() {
        let report = outcome(&format!("http://127.0.0.1:{}", free_port()));
        assert_eq!(report["outcome"], "unreachable");
        assert_eq!(report["literal"], true);
        assert_eq!(report["resolved"][0], "127.0.0.1");
    }

    #[test]
    fn a_closed_port_on_a_resolved_name_reports_unreachable_with_its_addresses() {
        let report = outcome(&format!("http://localhost:{}", free_port()));
        assert_eq!(report["outcome"], "unreachable", "{report:#}");
        assert_eq!(report["literal"], false);
        assert!(
            report["resolved"]
                .members()
                .any(|address| address == "127.0.0.1" || address == "::1"),
            "{report:#}"
        );
    }

    #[cfg(not(windows))]
    #[test]
    fn a_target_that_drops_every_connection_reports_no_answer_after_the_connect_bound() {
        let (_listener, _queued, port) = blackhole();
        let (report, elapsed) = timed_outcome(&format!("http://127.0.0.1:{port}"));
        assert_no_answer_after(&report, elapsed, PROBE_CONNECT_TIMEOUT);
    }

    #[test]
    fn a_server_that_never_answers_reports_no_answer_after_the_request_bound() {
        let port = serve(never_answer);
        let (report, elapsed) = timed_outcome(&format!("http://127.0.0.1:{port}"));
        assert_no_answer_after(&report, elapsed, PROBE_REQUEST_TIMEOUT);
    }

    #[test]
    fn a_connection_the_server_closes_mid_request_is_unreachable_not_refused() {
        let port = serve(close_after_the_request);
        let report = outcome(&format!("http://127.0.0.1:{port}"));
        assert_eq!(report["outcome"], "unreachable", "{report:#}");
    }

    #[test]
    fn a_verified_report_carries_the_server_info_as_fields() {
        let info = zingolib::data::ServerInfo {
            version: "0.1.0".to_string(),
            git_commit: String::new(),
            server_uri: "http://127.0.0.1:9067".parse().expect("a server uri"),
            vendor: "zingo-test".to_string(),
            taddr_support: true,
            chain_name: "regtest".to_string(),
            sapling_activation_height: 1,
            consensus_branch_id: String::new(),
            latest_block_height: 7,
        };
        let probe = Probe::Verified {
            target: ProbeTarget {
                host: "127.0.0.1".to_string(),
                port: 9067,
                resolved: vec![std::net::Ipv4Addr::LOCALHOST.into()],
                literal: true,
            },
            latency_ms: 1,
            info: Box::new(info),
        };
        let report = json::parse(&probe.report()).expect("json");
        assert_eq!(report["details"]["vendor"], "zingo-test", "{report:#}");
        assert_eq!(report["details"]["version"], "0.1.0");
        assert_eq!(report["details"]["chain_name"], "regtest");
        assert_eq!(report["details"]["latest_block_height"], 7);
    }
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
                Err(e) => Err(FailureKind::Read.with(chain_text(&e))),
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
                // A bucket boundary's tree state is witnessable only while its
                // checkpoint is retained, so the witness is taken on the sync
                // that crosses it. No-op without a scheduled migration.
                RT.block_on(lightclient.capture_migration_witnesses()).map_err(ffi_error)?;
                Ok(json::object! { "sync_complete" => json::JsonValue::from(SessionReport::from(sync_result)) }
                    .pretty(2))
            }
            // A failed session crosses on the data channel rather than
            // as a throw, because the verdict travels with it and a
            // thrown string has nowhere to carry one.
            Err(e) => Ok(json::object! {
                "sync_failed" => json::object! {
                    "recovery" => recovery_token(e.recovery_recommendation()),
                    "reason" => chain_text(&e),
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
            Err(e) => Err(FailureKind::Sync.with(chain_text(&e))),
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
                Err(e) => Err(ffi_error(e)),
            }
        })
    }
}

fn run_sync(mut cx: FunctionContext) -> JsResult<JsPromise> {
    spawn_promise(&mut cx, move || -> Result<String, ZingolibError> {
        attach_pending_indexer();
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
                Err(e) => Err(FailureKind::Sync.with(chain_text(&e))),
            }
        })
    })
}

/// Asks `lightclient`'s sync session to stop.
fn stop_sync_report(lightclient: &LightClient) -> Result<String, ZingolibError> {
    match lightclient.stop_sync() {
        Ok(_) => Ok("Stopping sync task...".to_string()),
        // Stopping when nothing is running is a no-op, not a failure.
        // Callers bracket a drain/spend with stop_sync and the sync
        // loop may already be idle; surfacing this as an error made the
        // migration falsely report "failed".
        Err(SyncModeError::SyncNotRunning) => {
            Ok("Sync already stopped.".to_string())
        }
        Err(e) => Err(FailureKind::Sync.with(chain_text(&e))),
    }
}

fn stop_sync(mut cx: FunctionContext) -> JsResult<JsPromise> {
    spawn_promise(&mut cx, move || -> Result<String, ZingolibError> {
        with_initialized_lightclient_read(stop_sync_report)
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
            match lightclient.sync_status().await {
                Ok(status) => Ok(json::JsonValue::from(SyncProgress::from(status)).pretty(2)),
                Err(e) => Err(FailureKind::Sync.with(chain_text(&e))),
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
                    Err(LightClientError::Offline) => Err(ZingolibError::Offline),
                    Err(e) => Err(FailureKind::Rescan.with(chain_text(&e))),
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
                    Err(_) => return Err(FailureKind::Indexer.with("the server did not answer in time")),
                };
                match answer {
                    // `ServerInfo` doesn't derive `Serialize` (and its
                    // `server_uri` is an `http::Uri`), so build the JSON
                    // the renderer expects (`RPCInfoType`) by hand.
                    Ok(info) => Ok(serde_json::to_string_pretty(&serde_json::json!({
                        "version": info.version,
                        "git_commit": info.git_commit,
                        "server_uri": info.server_uri.to_string(),
                        "vendor": info.vendor,
                        "taddr_support": info.taddr_support,
                        "chain_name": info.chain_name,
                        "sapling_activation_height": info.sapling_activation_height,
                        "consensus_branch_id": info.consensus_branch_id,
                        "latest_block_height": info.latest_block_height,
                        // The wallet's chain, not the server's, so it agrees
                        // with the wallet when the two differ.
                        "ironwood_activation_height": lightclient
                            .chain_type()
                            .activation_height(NetworkUpgrade::Nu6_3)
                            .map(u32::from),
                    }))
                    .unwrap_or_default()),
                    Err(e) => Err(ffi_error(e)),
                }
            })
        })
    })
}

fn wallet_kind_string() -> Result<String, ZingolibError> {
    use zingolib::wallet::keys::WalletKind;

    with_initialized_lightclient_read(|lightclient| {
        let kind = RT
            .block_on(async move { lightclient.wallet().read().await.kind() })
            .map_err(|e| FailureKind::Read.with(chain_text(&e)))?;
        let (kind, transparent, sapling, orchard) = match kind {
            WalletKind::Mnemonic => ("Loaded from seed or mnemonic phrase", true, true, true),
            WalletKind::SpendingKey => ("Loaded from unified spending key", true, true, true),
            WalletKind::ViewingKey { transparent, sapling, orchard } => {
                ("Loaded from unified full viewing key", transparent, sapling, orchard)
            }
            WalletKind::NoKeys => ("No keys found", false, false, false),
        };
        Ok(object! {
            "kind" => kind,
            "transparent" => transparent,
            "sapling" => sapling,
            "orchard" => orchard,
        }
        .pretty(2))
    })
}

fn wallet_kind(mut cx: FunctionContext) -> JsResult<JsPromise> {
    spawn_promise(&mut cx, wallet_kind_string)
}

/// Whether `address` was derived by the open wallet's keys, in the JSON the
/// mobile binding answers (zingolib ffi `check_my_address`).
fn ownership_report(
    ownership: Result<Option<AddressOwnership>, zingolib::wallet::error::KeyError>,
) -> Result<String, ZingolibError> {
    match ownership {
        Err(unreadable) => Err(FailureKind::Wallet.with(chain_text(&unreadable))),
        Ok(ownership) => Ok(AddressOwnership::json(ownership.as_ref()).pretty(2)),
    }
}

fn check_my_address(mut cx: FunctionContext) -> JsResult<JsPromise> {
    let address = cx.argument::<JsString>(0)?.value(&mut cx);

    spawn_promise(&mut cx, move || -> Result<String, ZingolibError> {
        let address = ZcashAddress::try_from_encoded(&address)
            .map_err(in_context(FailureKind::InvalidInput, "unknown address format"))?;
        with_initialized_lightclient_read(|lightclient| {
            RT.block_on(async move {
                let wallet = lightclient.wallet().read().await;
                ownership_report(wallet.address_ownership(&address))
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
                Ok(parse_address_json(&address).pretty(2))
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
                Err(e) => Err(FailureKind::Read.with(chain_text(&e))),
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
                Err(e) => Err(FailureKind::Read.with(chain_text(&e))),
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
                Err(e) => Err(FailureKind::Read.with(chain_text(&e))),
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
                Err(e) => Err(FailureKind::Read.with(chain_text(&e))),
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
                Err(e) => Err(FailureKind::Read.with(chain_text(&e))),
            }
        })
    })
}

fn get_total_spends_to_address(mut cx: FunctionContext) -> JsResult<JsPromise> {
    spawn_promise(&mut cx, get_total_spends_to_address_string)
}

// Plans (without signing or sending) the happy-path drain of the pre-Ironwood
// Orchard balance. Read-only and does NOT sync, so it is safe to poll. Returns
// { transactions: [{ inputs, output, fee }], migrated, fee, residual } in
// zatoshis, where `residual` is the dust that cannot be migrated (worth at most
// the sweep minimum). `migrated == 0` means the whole Orchard balance is dust.
fn plan_orchard_drain(mut cx: FunctionContext) -> JsResult<JsPromise> {
    spawn_promise(&mut cx, move || -> Result<String, ZingolibError> {
        with_initialized_lightclient(|lightclient| {
            RT.block_on(async move {
                match lightclient.plan_immediate_migration(zip32::AccountId::ZERO).await {
                    Ok(plan) => Ok(object! {
                        "transactions" => plan
                            .transactions
                            .iter()
                            .map(|tx| object! { "inputs" => tx.inputs.clone(), "output" => tx.output, "fee" => tx.fee() })
                            .collect::<Vec<_>>(),
                        "migrated" => plan.migrated,
                        "fee" => plan.fee,
                        "residual" => plan.residual,
                    }
                    .pretty(2)),
                    Err(e) => Err(ffi_error(e.into())),
                }
            })
        })
    })
}

// The NU6.3 / Ironwood activation block height for this wallet's chain, read
// from zingolib (the source of truth) instead of hard-coded constants. Returns
// "0" if the upgrade has no scheduled activation on the chain.
fn get_ironwood_activation_height(mut cx: FunctionContext) -> JsResult<JsPromise> {
    spawn_promise(&mut cx, move || -> Result<String, ZingolibError> {
        with_initialized_lightclient_read(|lightclient| {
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
// { txids, migrated, fee, residual } (residual = value left below the economic
// threshold in Orchard). Requires the ironwood zingolib (see Cargo.toml).
fn drain_orchard_to_ironwood(mut cx: FunctionContext) -> JsResult<JsPromise> {
    spawn_promise(&mut cx, move || -> Result<String, ZingolibError> {
        with_initialized_lightclient(|lightclient| {
            // Publish the drain's progress handle before it takes the
            // wallet lock, so `drain_status()` can poll it concurrently.
            if let Ok(mut progress) = DRAIN_PROGRESS.lock() {
                *progress = Some(lightclient.immediate_migration_progress_handle());
            }
            let out = RT.block_on(async {
                match lightclient.quick_immediate_migration(zip32::AccountId::ZERO, true).await {
                    Ok(summary) => Ok(object! {
                        "txids" => summary.txids.iter().map(ToString::to_string).collect::<Vec<_>>(),
                        "migrated" => summary.migrated,
                        "fee" => summary.fee,
                        "residual" => summary.residual,
                    }
                    .pretty(2)),
                    Err(e) => Err(ffi_error(e.into())),
                }
            });
            if let Ok(mut progress) = DRAIN_PROGRESS.lock() {
                *progress = None;
            }
            out
        })
    })
}

// drain_status: a lock-free snapshot of the in-flight immediate drain's progress
// (built/sent out of total, and phase) for the "executing" screen. Returns
// JSON `null` when no drain is running. Reads the side-channel handle
// published by drain_orchard_to_ironwood, never the wallet lock, so it can poll
// while the drain holds that lock.
fn drain_status(mut cx: FunctionContext) -> JsResult<JsPromise> {
    spawn_promise(&mut cx, move || -> Result<String, ZingolibError> {
        with_panic_guard(|| {
            let handle = DRAIN_PROGRESS
                .lock()
                .map_err(|_| ZingolibError::SideChannelPoisoned)?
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
                None => Ok(json::JsonValue::Null.dump()),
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
        with_initialized_lightclient_read(|lightclient| {
            RT.block_on(async move {
                let chain_type = lightclient.wallet().read().await.chain_type();
                let params = MigrationParams::provisional(chain_type);
                let plan = lightclient
                    .plan_ironwood_migration(zip32::AccountId::ZERO)
                    .await
                    .map_err(|e| ffi_error(e.into()))?;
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
                .map_err(|e| FailureKind::InvalidInput.with(format!("invalid plan hash: {e}")))?;
            let hash: [u8; 32] = hash_bytes
                .try_into()
                .map_err(|_| FailureKind::InvalidInput.with("plan hash must be 32 bytes"))?;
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
                    .map_err(|e| ffi_error(e.into()))?;
                Ok(object! { "started" => true }.pretty(2))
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
                    .map_err(|e| ffi_error(e.into()))?;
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
// re-read migration_status. Returns { rescheduled: true }.
fn reschedule_parts(mut cx: FunctionContext) -> JsResult<JsPromise> {
    let per_bucket = cx.argument::<JsNumber>(0)?.value(&mut cx);

    spawn_promise(&mut cx, move || -> Result<String, ZingolibError> {
        with_panic_guard(|| {
            if !(per_bucket.is_finite() && per_bucket >= 0.0 && per_bucket.fract() == 0.0) {
                return Err(FailureKind::InvalidInput.with("invalid per_bucket: not a whole number"));
            }
            let per_bucket = per_bucket as u32;
            with_initialized_lightclient(|lightclient| {
            RT.block_on(async move {
                lightclient
                    .reschedule_parts(per_bucket)
                    .await
                    .map_err(|e| ffi_error(e.into()))?;
                Ok(object! { "rescheduled" => true }.pretty(2))
            })
            })
        })
    })
}

// migration_status: everything the progress UI + Dashboard banner render.
fn migration_status(mut cx: FunctionContext) -> JsResult<JsPromise> {
    spawn_promise(&mut cx, move || -> Result<String, ZingolibError> {
        with_initialized_lightclient_read(|lightclient| {
            RT.block_on(async move {
                let status = lightclient
                    .migration_status()
                    .await
                    .map_err(|e| ffi_error(e.into()))?;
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
// and reports what it did, one `{ action, ... }` object each.
fn reconcile_migration(mut cx: FunctionContext) -> JsResult<JsPromise> {
    spawn_promise(&mut cx, move || -> Result<String, ZingolibError> {
        with_initialized_lightclient(|lightclient| {
            RT.block_on(async move {
                let report = lightclient
                    .reconcile_migration()
                    .await
                    .map_err(|e| ffi_error(e.into()))?;
                let actions = report
                    .actions
                    .iter()
                    .map(|action| match action {
                        RecommendedAction::AwaitSplitConfirmation => object! { "action" => "await_split_confirmation" },
                        RecommendedAction::RetrySplit { txid } => {
                            object! { "action" => "retry_split", "txid" => txid.to_string() }
                        }
                        RecommendedAction::ContinueNoteSplitting => object! { "action" => "continue_note_splitting" },
                        RecommendedAction::PromoteConfirmed { part, .. } => {
                            object! { "action" => "promote_confirmed", "part" => part.0 }
                        }
                        RecommendedAction::Rebuild { part } => object! { "action" => "rebuild", "part" => part.0 },
                        RecommendedAction::MarkInvalidated { part } => {
                            object! { "action" => "mark_invalidated", "part" => part.0 }
                        }
                        RecommendedAction::ReplanRemainder => object! { "action" => "replan_remainder" },
                        RecommendedAction::PromptCatchUp { parts, .. } => object! {
                            "action" => "prompt_catch_up",
                            "parts" => parts.iter().map(|id| id.0).collect::<Vec<_>>(),
                        },
                        RecommendedAction::MarkComplete { residual } => {
                            object! { "action" => "mark_complete", "residual" => *residual }
                        }
                    })
                    .collect::<Vec<_>>();
                Ok(object! { "actions" => actions }.pretty(2))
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
                    .map_err(|e| ffi_error(e.into()))?;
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
                    .map_err(|e| ffi_error(e.into()))?;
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
                    .map_err(|e| ffi_error(e.into()))?;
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
// Returns the summary as structured JSON.
fn migrate_to_ironwood(mut cx: FunctionContext) -> JsResult<JsPromise> {
    spawn_promise(&mut cx, move || -> Result<String, ZingolibError> {
        with_initialized_lightclient(|lightclient| {
            RT.block_on(async move {
                match lightclient.migrate_to_ironwood(zip32::AccountId::ZERO).await {
                    Ok(summary) => Ok(object! {
                        "split_txids" => summary.split_txids.iter().map(ToString::to_string).collect::<Vec<_>>(),
                        "part_txids" => summary.part_txids.iter().map(ToString::to_string).collect::<Vec<_>>(),
                        "stranded" => summary.residual,
                    }
                    .pretty(2)),
                    Err(e) => Err(ffi_error(e.into())),
                }
            })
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
                    .map_err(|e| ffi_error(e.into()))?;
                Ok(object! { "cancelled" => true }.pretty(2))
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
                .map_err(|_| ZingolibError::SideChannelPoisoned)? =
                Some(lightclient.batch_progress_handle());
            let out = RT.block_on(async move {
                let report = lightclient
                    .execute_due_parts(std::time::Duration::from_millis(spacing_ms))
                    .await
                    .map_err(|e| ffi_error(e.into()))?;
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
                .map_err(|_| ZingolibError::SideChannelPoisoned)?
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

// The one price entry point, and it is mixnet-only (ADR 0024 arc 6): zingolib
// refuses it while the mixnet is off for the session, and never falls back to
// clearnet.
fn zec_price(mut cx: FunctionContext) -> JsResult<JsPromise> {
    spawn_promise(&mut cx, move || -> Result<String, ZingolibError> {
        let fetch = with_initialized_lightclient_read(|lightclient| Ok(lightclient.update_current_price(PRICE_LIMITS)))?;
        let fetch = std::panic::AssertUnwindSafe(fetch);
        let usd = with_panic_guard(|| RT.block_on(fetch).map(|fetch| fetch.usd).map_err(ffi_error))?;
        Ok(object! { "current_price" => usd }.pretty(2))
    })
}

/// The Nym client every wallet session runs: sends, the price and the app's own requests go through it.
fn session_nym() -> NymConfig {
    NymConfig { cache: NYM_CACHE_DIR.get().cloned(), request_timing: RequestTiming::Hidden }
}

// A background wallet runs its own Nym client beside the open one. Two clients
// writing one cache directory overwrite each other's files.
pub(crate) fn background_nym() -> NymConfig {
    NymConfig { cache: NYM_CACHE_DIR.get().map(|dir| dir.join("background")), request_timing: RequestTiming::Hidden }
}

fn nym_json(nym: NymStatus) -> serde_json::Value {
    match nym {
        NymStatus::Starting => serde_json::json!({ "state": "starting" }),
        NymStatus::Ready => serde_json::json!({ "state": "ready" }),
        NymStatus::Stalled => serde_json::json!({ "state": "stalled" }),
        NymStatus::Reconnecting { attempt, cause } => {
            serde_json::json!({ "state": "reconnecting", "attempt": attempt, "cause": cause })
        }
        NymStatus::Stopped => serde_json::json!({ "state": "stopped" }),
    }
}

// The open wallet's indexer link and Nym client, or null with no wallet open or
// offline. Read from the copy store_client keeps, without the client lock.
fn network_status_string() -> Result<String, ZingolibError> {
    let status = NETWORK_STATUS
        .lock()
        .map_err(|_| ZingolibError::LightclientLockPoisoned)?
        .as_ref()
        .and_then(|watch| watch.borrow().clone());
    Ok(match status {
        None => serde_json::Value::Null,
        Some(status) => serde_json::json!({
            "indexer": {
                "status": format!("{:?}", status.indexer),
                "label": status.indexer.to_string(),
                "severity": format!("{:?}", status.indexer.severity()).to_lowercase(),
            },
            "nym": status.nym.map(nym_json),
        }),
    }
    .to_string())
}

fn network_status(mut cx: FunctionContext) -> JsResult<JsPromise> {
    spawn_promise(&mut cx, network_status_string)
}

// Tells zingolib the network may have changed (a wake, an unlock). Desktop has
// its own route monitor; this only nudges it. Nothing to do with no wallet open.
/// Moves `lightclient` to the server `server_uri` names, or takes it offline
/// when it is empty. On an error nothing changed.
///
/// A running or paused sync restarts on the new server and a stored proposal
/// is dropped; a stopped sync stays stopped.
fn move_to_server(lightclient: &mut LightClient, server_uri: String) -> Result<String, ZingolibError> {
    let choice = if server_uri.is_empty() {
        zingolib::config::IndexerChoice::Offline
    } else {
        zingolib::config::IndexerChoice::Named(
            construct_indexer_uri(server_uri).map_err(in_context(FailureKind::InvalidInput, "invalid server uri"))?,
        )
    };
    RT.block_on(lightclient.choose_indexer(choice)).map_err(|e| match e {
        zingolib::lightclient::ChooseIndexerError::NoDefaultIndexer(no_default) => {
            FailureKind::InvalidInput.with(no_default.to_string())
        }
        zingolib::lightclient::ChooseIndexerError::Connect(connect) => ffi_error(connect.into()),
    })?;
    // The server chosen here replaces one still waited for since the open.
    keep_pending_indexer(None);
    Ok("server set".to_string())
}

fn change_server(mut cx: FunctionContext) -> JsResult<JsPromise> {
    let server_uri = cx.argument::<JsString>(0)?.value(&mut cx);

    spawn_promise(&mut cx, move || -> Result<String, ZingolibError> {
        with_initialized_lightclient(|lightclient| move_to_server(lightclient, server_uri))
    })
}

fn os_reported_change(mut cx: FunctionContext) -> JsResult<JsPromise> {
    spawn_promise(&mut cx, || {
        match with_initialized_lightclient_read(|lightclient| {
            lightclient.os_reported_change();
            Ok(())
        }) {
            Ok(()) | Err(ZingolibError::LightclientNotInitialized) => Ok(object! { "status" => "ok" }.pretty(2)),
            Err(e) => Err(e),
        }
    })
}

/// An answer from a host reached over Nym: its status and body, the body in base64
/// so images cross the bridge as they came.
fn nym_http_json(response: zingolib::netutils::HttpResponse) -> String {
    use base64::Engine;
    serde_json::json!({
        "status": response.status.as_u16(),
        "body": base64::engine::general_purpose::STANDARD.encode(&response.body),
    })
    .to_string()
}

fn nym_limits(timeout_ms: f64, max_body: f64) -> zingolib::netutils::HttpLimits {
    zingolib::netutils::HttpLimits {
        timeout: std::time::Duration::from_millis(timeout_ms.max(0.0) as u64),
        max_body: max_body.max(0.0) as usize,
    }
}

/// Runs one request future taken under the read lock, awaited after the lock is
/// released so other endpoints are not held behind the mixnet trip.
fn nym_request<F>(
    start: impl FnOnce(&LightClient) -> F + std::panic::UnwindSafe,
) -> Result<String, NymRequestError>
where
    F: std::future::Future<Output = Result<zingolib::netutils::HttpResponse, zingolib::lightclient::error::LightClientError>>,
{
    let internal = |error: ZingolibError| NymRequestError::Internal { detail: error.to_string() };
    let request = with_initialized_lightclient_read(|lightclient| Ok(start(lightclient))).map_err(internal)?;
    let request = std::panic::AssertUnwindSafe(request);
    with_panic_guard(|| Ok(RT.block_on(request)))
        .map_err(internal)?
        .map_err(nym_request_error)
        .map(nym_http_json)
}

fn parse_uri(url: &str) -> Result<http::Uri, NymRequestError> {
    url.parse::<http::Uri>()
        .map_err(|e| NymRequestError::InvalidRequest { detail: format!("{url}: {e}") })
}

// GET over a fresh Nym exit; the host never sees this device's IP. Refused
// with no wallet open: zingolib's Nym client lives in the wallet session.
fn nym_http_get(mut cx: FunctionContext) -> JsResult<JsPromise> {
    let url = cx.argument::<JsString>(0)?.value(&mut cx);
    let timeout_ms = cx.argument::<JsNumber>(1)?.value(&mut cx);
    let max_body = cx.argument::<JsNumber>(2)?.value(&mut cx);
    spawn_promise(&mut cx, move || {
        let url = parse_uri(&url)?;
        let limits = nym_limits(timeout_ms, max_body);
        nym_request(move |lightclient| lightclient.https_get(url, limits))
    })
}

// POST over a fresh Nym exit, like nym_http_get.
fn nym_http_post(mut cx: FunctionContext) -> JsResult<JsPromise> {
    let url = cx.argument::<JsString>(0)?.value(&mut cx);
    let body = cx.argument::<JsString>(1)?.value(&mut cx);
    let content_type = cx.argument::<JsString>(2)?.value(&mut cx);
    let timeout_ms = cx.argument::<JsNumber>(3)?.value(&mut cx);
    let max_body = cx.argument::<JsNumber>(4)?.value(&mut cx);
    spawn_promise(&mut cx, move || {
        let url = parse_uri(&url)?;
        let content_type = http::HeaderValue::from_str(&content_type)
            .map_err(|e| NymRequestError::InvalidRequest { detail: format!("content type {content_type}: {e}") })?;
        let limits = nym_limits(timeout_ms, max_body);
        let body = zingolib::netutils::Bytes::from(body.into_bytes());
        nym_request(move |lightclient| lightclient.https_post(url, body, content_type, limits))
    })
}

fn remove_transaction(mut cx: FunctionContext) -> JsResult<JsPromise> {
    let txid = cx.argument::<JsString>(0)?.value(&mut cx);

    spawn_promise(&mut cx, move || -> Result<String, ZingolibError> {
        with_initialized_lightclient(|lightclient| {
            let txid = txid_from_hex_encoded_str(&txid).map_err(chained(FailureKind::InvalidInput))?;
            RT.block_on(async move {
                lightclient
                    .wallet()
                    .write()
                    .await
                    .remove_failed_transaction(txid)
                    .map_err(chained(FailureKind::Wallet))?;
                Ok("Successfully removed transaction.".to_string())
            })
        })
    })
}

fn get_spendable_balance_with_address_string(address: String) -> Result<String, ZingolibError> {
    with_initialized_lightclient_read(|lightclient| {
        let address = ZcashAddress::try_from_encoded(&address)
            .map_err(in_context(FailureKind::InvalidInput, "unknown address format"))?;
        RT.block_on(async move {
            let bal = match lightclient.max_send_value(address, AccountId::ZERO).await {
                Ok(bal) => bal,
                // A wallet that has never synced has nothing to send yet.
                Err(ProposeSendError::Proposal(refusal))
                    if matches!(
                        *refusal,
                        zcash_client_backend::data_api::error::Error::ScanRequired
                    ) =>
                {
                    Zatoshis::ZERO
                }
                Err(e) => return Err(ffi_error(SendError::from(e).into())),
            };
            Ok(object! { "spendable_balance" => bal.into_u64() }.pretty(2))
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
                    Err(e) => return Err(FailureKind::Read.with(chain_text(&e))),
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
            Err(FailureKind::Wallet.with("unimplemented"))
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
                    Err(e) => Err(FailureKind::Wallet.with(chain_text(&e))),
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
                            "encoded_address" => transparent_address.encode(&network),
                        }.pretty(2))
                    }
                    Err(e) => Err(FailureKind::Wallet.with(chain_text(&e))),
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
                    .map_err(chained(FailureKind::Wallet))?
                    .into_iter()
                    .next()
                    .ok_or_else(|| {
                        FailureKind::Read.with(
                            "derive_refund_addresses returned no address".to_string(),
                        )
                    })?;
                Ok(json::object! {
                    "account" => u32::from(id.account_id()),
                    "address_index" => id.address_index().index(),
                    "scope" => id.scope().to_string(),
                    "encoded_address" => address.encode(&network),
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
                    .map_err(chained(FailureKind::Wallet))?
                    .into_iter()
                    .next()
                    .ok_or_else(|| {
                        FailureKind::Read.with(
                            "generate_refund_addresses returned no address".to_string(),
                        )
                    })?;
                Ok(json::object! {
                    "account" => u32::from(id.account_id()),
                    "address_index" => id.address_index().index(),
                    "scope" => id.scope().to_string(),
                    "encoded_address" => address.encode(&network),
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
            let level = match performance_level.as_str() {
                "Maximum" => PerformanceLevel::Maximum,
                "High" => PerformanceLevel::High,
                "Medium" => PerformanceLevel::Medium,
                "Low" => PerformanceLevel::Low,
                _ => return Err(FailureKind::InvalidInput.with("not a valid performance level")),
            };
            // A value that casts to 0 is refused here, before the write lock.
            let min_confirmations = NonZeroU32::try_from(min_confirmations as u32)
                .map_err(|_| FailureKind::InvalidInput.with("min_confirmations must be greater than 0"))?;
            RT.block_on(async move {
                let mut wallet = lightclient.wallet().write().await;
                wallet.wallet_settings.min_confirmations = min_confirmations;
                wallet.wallet_settings.sync_config.performance_level = level;
                wallet.mark_dirty();
                Ok("Successfully set config wallet to prod.".to_string())
            })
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
        .map_err(|_| format!("creating output. Memo '{:?}' is too long", memo_str))
}

/// The request `send` takes: a JSON list of `{ address, amount, memo? }`
/// receivers.
fn send_request_from_json(
    send_json: &str,
) -> Result<zcash_client_backend::zip321::TransactionRequest, ZingolibError> {
    let json_args = json::parse(send_json)
        .map_err(in_context(FailureKind::InvalidInput, "it is not a valid JSON"))?;

    let mut receivers = Receivers::new();
    for j in json_args.members() {
        let recipient_address = match j["address"].as_str() {
            Some(addr) => ZcashAddress::try_from_encoded(addr)
                .map_err(in_context(FailureKind::InvalidInput, "invalid address"))?,
            None => return Err(FailureKind::InvalidInput.with("missing address")),
        };
        let amount = match j["amount"].as_u64() {
            Some(a) => Zatoshis::from_u64(a)
                .map_err(in_context(FailureKind::InvalidInput, "invalid amount"))?,
            None => return Err(FailureKind::InvalidInput.with("missing amount")),
        };
        let memo = match j["memo"].as_str() {
            Some(m) => Some(
                interpret_memo_string(m.to_string())
                    .map_err(|e| FailureKind::InvalidInput.with(format!("invalid memo: {e}")))?,
            ),
            None => None,
        };
        receivers.push(zingolib::data::receivers::Receiver {
            recipient_address,
            amount,
            memo,
        });
    }

    transaction_request_from_receivers(receivers)
        .map_err(in_context(FailureKind::InvalidInput, "request error"))
}

fn shielded_pool_name(pool: ShieldedPool) -> &'static str {
    match pool {
        ShieldedPool::Sapling => "sapling",
        ShieldedPool::Orchard => "orchard",
        ShieldedPool::Ironwood => "ironwood",
    }
}

fn pool_name(pool: PoolType) -> &'static str {
    match pool {
        PoolType::Transparent => "transparent",
        PoolType::Shielded(shielded) => shielded_pool_name(shielded),
    }
}

fn push_pool(pools: &mut Vec<&'static str>, pool: &'static str) {
    if !pools.contains(&pool) {
        pools.push(pool);
    }
}

fn proposal_source_pools<FeeRuleT, NoteRef>(proposal: &Proposal<FeeRuleT, NoteRef>) -> Vec<&'static str> {
    let mut pools = Vec::new();
    for step in proposal.steps() {
        if !step.transparent_inputs().is_empty() {
            push_pool(&mut pools, "transparent");
        }
        if let Some(inputs) = step.shielded_inputs() {
            for note in inputs.notes() {
                push_pool(&mut pools, shielded_pool_name(note.note().pool()));
            }
        }
    }
    pools
}

fn proposal_destination_pools<FeeRuleT, NoteRef>(proposal: &Proposal<FeeRuleT, NoteRef>) -> Vec<&'static str> {
    let mut pools = Vec::new();
    for step in proposal.steps() {
        for pool in step.payment_pools().values() {
            push_pool(&mut pools, pool_name(*pool));
        }
    }
    pools
}

/// The arguments `send_all_shielded_funds` and its preview take: the
/// recipient, and a memo that is none for the empty string.
fn send_all_request(address: String, memo: String) -> Result<(ZcashAddress, Option<MemoBytes>), ZingolibError> {
    let address = ZcashAddress::try_from_encoded(&address)
        .map_err(in_context(FailureKind::InvalidInput, "invalid address"))?;
    let memo = if memo.is_empty() {
        None
    } else {
        Some(
            interpret_memo_string(memo)
                .map_err(|e| FailureKind::InvalidInput.with(format!("invalid memo: {e}")))?,
        )
    };
    Ok((address, memo))
}

/// The answer `send` and `preview_send` share: the fee and the pools the
/// proposal moves value between.
fn send_answer(proposed: Result<ProportionalFeeProposal, ProposeSendError>) -> Result<String, ZingolibError> {
    let proposal = proposed.map_err(|e| ffi_error(SendError::from(e).into()))?;
    let fee = total_fee(&proposal).map_err(chained(FailureKind::Send))?;
    Ok(object! {
        "fee" => fee.into_u64(),
        "source_pools" => proposal_source_pools(&proposal),
        "destination_pools" => proposal_destination_pools(&proposal),
    }
    .pretty(2))
}

/// The value the send-all recipient receives. A send to a TEX address travels
/// in two steps, and the recipient's payment rides the last one.
fn proposal_recipient_amount<FeeRuleT, NoteRef>(proposal: &Proposal<FeeRuleT, NoteRef>) -> Zatoshis {
    proposal
        .steps()
        .last()
        .transaction_request()
        .payments()
        .get(&0)
        .and_then(|payment| payment.amount())
        .unwrap_or(Zatoshis::ZERO)
}

/// `send`'s answer plus the amount the recipient receives, for a send of all
/// the shielded funds.
fn send_all_answer(proposed: Result<ProportionalFeeProposal, ProposeSendError>) -> Result<String, ZingolibError> {
    let proposal = proposed.map_err(|e| ffi_error(SendError::from(e).into()))?;
    let fee = total_fee(&proposal).map_err(chained(FailureKind::Send))?;
    let amount = proposal_recipient_amount(&proposal);
    Ok(object! {
        "amount" => amount.into_u64(),
        "fee" => fee.into_u64(),
        "source_pools" => proposal_source_pools(&proposal),
        "destination_pools" => proposal_destination_pools(&proposal),
    }
    .pretty(2))
}

/// The answer `shield` and `preview_shield` share: the value shielded and
/// the fee.
fn shield_answer(
    proposed: Result<ProportionalFeeShieldProposal, ProposeShieldError>,
) -> Result<String, ZingolibError> {
    let proposal = proposed.map_err(|e| ffi_error(SendError::from(e).into()))?;
    if proposal.steps().len() != 1 {
        return Err(FailureKind::InvalidInput
            .with("shielding transactions should not have multiple proposal steps"));
    }
    let step = proposal.steps().first();
    let value_to_shield = step
        .balance()
        .proposed_change()
        .iter()
        .try_fold(Zatoshis::ZERO, |acc, c| acc + c.value())
        .ok_or_else(|| FailureKind::InvalidInput.with("shield amount outside valid range of zatoshis"))?;
    let fee = step.balance().fee_required();
    Ok(object! {
        "value_to_shield" => value_to_shield.into_u64(),
        "fee" => fee.into_u64(),
    }
    .pretty(2))
}

// Proposes a transfer, for `confirm` to transmit. The stored proposal holds
// sync paused until `confirm` or `decline` settles it, so a caller that only
// wants the fee calls `preview_send`.
//
// A memo-bearing deposit is not proposed here: it has its own entry point,
// `send_swap_deposit`, because the wallet cannot attach an OP_RETURN to a
// shielded spend.
fn send(mut cx: FunctionContext) -> JsResult<JsPromise> {
    let send_json = cx.argument::<JsString>(0)?.value(&mut cx);

    spawn_promise(&mut cx, move || -> Result<String, ZingolibError> {
        let request = send_request_from_json(&send_json)?;
        with_initialized_lightclient(|lightclient| {
            RT.block_on(async move {
                refuse_while_deposit_resumes(lightclient).await?;
                send_answer(lightclient.propose_send(request, AccountId::ZERO).await)
            })
        })
    })
}

// `send`'s answer without storing a proposal or pausing sync: the fee to show
// while the user is still deciding.
fn preview_send(mut cx: FunctionContext) -> JsResult<JsPromise> {
    let send_json = cx.argument::<JsString>(0)?.value(&mut cx);

    spawn_promise(&mut cx, move || -> Result<String, ZingolibError> {
        let request = send_request_from_json(&send_json)?;
        with_initialized_lightclient_read(|lightclient| {
            send_answer(RT.block_on(lightclient.preview_send(request, AccountId::ZERO)))
        })
    })
}

// Proposes a transfer of the shielded spendable balance, or of the most
// valuable notes that fit one transaction, to `address`, for `confirm` to
// transmit. A MAX send goes through here: the amount
// `get_spendable_balance_with_address` reports is sized by a send-max
// proposal, and an ordinary `send` of it can be refused. Answers `send`'s
// fields plus `amount`, what the recipient receives.
fn send_all_shielded_funds(mut cx: FunctionContext) -> JsResult<JsPromise> {
    let address = cx.argument::<JsString>(0)?.value(&mut cx);
    let memo = cx.argument::<JsString>(1)?.value(&mut cx);

    spawn_promise(&mut cx, move || -> Result<String, ZingolibError> {
        let (address, memo) = send_all_request(address, memo)?;
        with_initialized_lightclient(|lightclient| {
            RT.block_on(async move {
                refuse_while_deposit_resumes(lightclient).await?;
                send_all_answer(
                    lightclient
                        .propose_send_all_shielded_funds(address, memo, AccountId::ZERO)
                        .await,
                )
            })
        })
    })
}

// `send_all_shielded_funds`'s answer without storing a proposal or pausing sync.
fn preview_send_all_shielded_funds(mut cx: FunctionContext) -> JsResult<JsPromise> {
    let address = cx.argument::<JsString>(0)?.value(&mut cx);
    let memo = cx.argument::<JsString>(1)?.value(&mut cx);

    spawn_promise(&mut cx, move || -> Result<String, ZingolibError> {
        let (address, memo) = send_all_request(address, memo)?;
        with_initialized_lightclient_read(|lightclient| {
            send_all_answer(RT.block_on(lightclient.preview_send_all_shielded_funds(
                address,
                memo,
                AccountId::ZERO,
            )))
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

    spawn_promise(&mut cx, move || -> Result<String, SwapDepositError> {
        Ok(with_initialized_lightclient(|lightclient| {
            if !(amount.is_finite() && amount >= 0.0 && amount.fract() == 0.0) {
                return Err(FailureKind::InvalidInput.with("invalid amount: not a whole number of zatoshis"));
            }
            let amount = Zatoshis::from_u64(amount as u64)
                .map_err(in_context(FailureKind::InvalidInput, "invalid amount"))?;
            let bytes = hex::decode(&memo_hex)
                .map_err(in_context(FailureKind::InvalidInput, "invalid memo hex"))?;
            let memo = OpReturnData::new(bytes)
                .map_err(in_context(FailureKind::InvalidInput, "invalid memo"))?;
            let vault_address = ZcashAddress::try_from_encoded(&vault_address)
                .map_err(in_context(FailureKind::InvalidInput, "unknown address format"))?;

            Ok(RT.block_on(async move {
                // Two calls: the proposal is stored, and sending it is what
                // transmits. zingolib refuses a new proposal while an earlier
                // deposit waits to resume after its deshield.
                lightclient
                    .propose_send_with_op_return(vault_address, amount, memo, AccountId::ZERO)
                    .await
                    .map_err(SwapDepositError::from)?;
                // Deshield first, carrier last: the swap flow takes the last
                // as the deposit the provider watches.
                lightclient
                    .send_stored_proposal(true)
                    .await
                    .map(|txids| txids_json(txids.iter()))
                    .map_err(SwapDepositError::from)
            }))
        })??)
    })
}

fn txids_json<'a>(txids: impl Iterator<Item = &'a zcash_protocol::TxId>) -> String {
    object! { "txids" => txids.map(|txid| txid.to_string()).collect::<Vec<_>>() }.pretty(2)
}

/// The deshield a swap deposit's failure involves. `failed` is this deposit,
/// stopped after its deshield; the renderer resumes it with
/// `resume_swap_deposit` instead of proposing again, which would deshield a
/// second time. `pending` is a refusal: an earlier deposit, maybe another
/// swap's, waits to resume, and the deshield named is that one's.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AfterDeshield {
    pub kind: &'static str,
    pub deshield_txid: String,
    pub op_return_txid: Option<String>,
}

/// A swap deposit's failure: the typed error every send answers and, when a
/// deshield already went out, which one. The mobile binding carries the second
/// half as text alone.
#[derive(Debug)]
pub struct SwapDepositError {
    error: ZingolibError,
    after_deshield: Option<AfterDeshield>,
}

impl From<ZingolibError> for SwapDepositError {
    fn from(error: ZingolibError) -> Self {
        Self { error, after_deshield: None }
    }
}

impl From<LightClientError> for SwapDepositError {
    fn from(e: LightClientError) -> Self {
        let after_deshield = match &e {
            LightClientError::SendError(SendError::OpReturnAfterDeshield {
                deshield_txid,
                op_return_txid,
                ..
            }) => Some(AfterDeshield {
                kind: "failed",
                deshield_txid: deshield_txid.to_string(),
                op_return_txid: op_return_txid.map(|txid| txid.to_string()),
            }),
            LightClientError::SendError(SendError::OpReturnResumePending { deshield_txid }) => {
                Some(AfterDeshield {
                    kind: "pending",
                    deshield_txid: deshield_txid.to_string(),
                    op_return_txid: None,
                })
            }
            _ => None,
        };
        Self { error: ffi_error(e), after_deshield }
    }
}

impl Rejection for SwapDepositError {
    fn code(&self) -> String {
        self.error.code()
    }

    fn message(&self) -> String {
        self.error.message()
    }

    fn reject(&self) -> Option<&NodeReject> {
        self.error.reject()
    }

    fn after_deshield(&self) -> Option<&AfterDeshield> {
        self.after_deshield.as_ref()
    }
}

/// Finishes a swap deposit whose deshield went out and whose OP_RETURN step
/// did not. With the OP_RETURN transaction already built (`op_return_txid`),
/// it is transmitted again; otherwise the stored proposal resumes from the
/// OP_RETURN step. Answers the vault payment's txid alone, or rejects with the
/// same `afterDeshield` when it fails again.
fn resume_swap_deposit(mut cx: FunctionContext) -> JsResult<JsPromise> {
    let op_return_txid = cx.argument::<JsString>(0)?.value(&mut cx);

    spawn_promise(&mut cx, move || -> Result<String, SwapDepositError> {
        Ok(with_initialized_lightclient(|lightclient| {
            let built = if op_return_txid.is_empty() {
                None
            } else {
                Some(
                    txid_from_hex_encoded_str(&op_return_txid)
                        .map_err(in_context(FailureKind::InvalidInput, "invalid txid"))?,
                )
            };
            Ok(RT.block_on(async move {
                // Without this the stored proposal of an ordinary send would
                // be transmitted here, unreviewed.
                if built.is_none() && lightclient.wallet().read().await.pending_op_return_deshield().is_none() {
                    return Err(FailureKind::Wallet.with("no swap deposit is waiting to resume").into());
                }
                let sent = match built {
                    None => lightclient.send_stored_proposal(true).await,
                    Some(txid) => lightclient.transmit_calculated(nonempty::NonEmpty::new(txid)).await,
                };
                sent.map(|txids| txids_json(txids.iter())).map_err(SwapDepositError::from)
            }))
        })??)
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
async fn refuse_while_deposit_resumes(lightclient: &LightClient) -> Result<(), ZingolibError> {
    match lightclient.wallet().read().await.pending_op_return_deshield() {
        Some(txid) => Err(FailureKind::SendAfterDeshield.with(format!(
            "A swap deposit is waiting to finish after its first transaction {txid}. Finish it from the swap screen first."
        ))),
        None => Ok(()),
    }
}

// Proposes a shield of the transparent balance, for `confirm` to transmit.
// The stored proposal holds sync paused until `confirm` or `decline` settles
// it; a caller that only wants the fee calls `preview_shield`.
fn shield(mut cx: FunctionContext) -> JsResult<JsPromise> {
    spawn_promise(&mut cx, move || -> Result<String, ZingolibError> {
        with_initialized_lightclient(|lightclient| {
            RT.block_on(async move {
                refuse_while_deposit_resumes(lightclient).await?;
                shield_answer(lightclient.propose_shield(AccountId::ZERO).await)
            })
        })
    })
}

// `shield`'s answer without storing a proposal or pausing sync.
fn preview_shield(mut cx: FunctionContext) -> JsResult<JsPromise> {
    spawn_promise(&mut cx, move || -> Result<String, ZingolibError> {
        with_initialized_lightclient_read(|lightclient| {
            shield_answer(RT.block_on(lightclient.preview_shield(AccountId::ZERO)))
        })
    })
}

// Drops the proposal `send`, `send_all_shielded_funds` or `shield` stored,
// without transmitting it, and lets sync resume. The counterpart of
// `confirm`. Succeeds with no proposal stored.
fn decline(mut cx: FunctionContext) -> JsResult<JsPromise> {
    spawn_promise(&mut cx, move || -> Result<String, ZingolibError> {
        with_initialized_lightclient(|lightclient| {
            RT.block_on(async move {
                // A swap deposit waiting to resume is kept: dropping it would
                // leave the swap payable only by deshielding again.
                if lightclient.wallet().read().await.pending_op_return_deshield().is_none() {
                    lightclient.clear_proposal().await;
                }
            });
            Ok("Proposal declined.".to_string())
        })
    })
}

fn confirm(mut cx: FunctionContext) -> JsResult<JsPromise> {
    spawn_promise(&mut cx, move || -> Result<String, ZingolibError> {
        with_initialized_lightclient(|lightclient| {
            RT.block_on(async move {
                lightclient
                    .send_stored_proposal(true)
                    .await
                    .map(|txids| txids_json(txids.iter()))
                    .map_err(ffi_error)
            })
        })
    })
}

fn delete_wallet_string(
    server_uri: String,
    chain_hint: String,
    performance_level: String,
    min_confirmations: f64,
    wallet_name: String,
) -> Result<String, ZingolibError> {
    with_panic_guard(|| {
        let (builder, _wallet_settings, _lightwalletd_uri) =
            construct_uri_load_config(server_uri, chain_hint, performance_level, min_confirmations, wallet_name)?;
        let config = builder
            .set_wallet_config(WalletConfig::Read)
            .build()
            .map_err(chained(FailureKind::Initialization))?;
        let wallet_path = config.get_wallet_path();
        // Its save task would write the file again.
        close_and_wait_for_save();
        if !wallet_path.exists() {
            return Err(FailureKind::Wallet.with(format!("File does not exist: {}", wallet_path.display())));
        }
        remove_file(&wallet_path).map_err(in_context(
            FailureKind::Wallet,
            format!("deleting file {}", wallet_path.display()),
        ))?;
        Ok(object! {
            "status" => format!("File deleted successfully: {}", wallet_path.display())
        }
        .pretty(2))
    })
}

fn delete_wallet(mut cx: FunctionContext) -> JsResult<JsPromise> {
    let server_uri = cx.argument::<JsString>(0)?.value(&mut cx);
    let chain_hint = cx.argument::<JsString>(1)?.value(&mut cx);
    let performance_level = cx.argument::<JsString>(2)?.value(&mut cx);
    let min_confirmations = cx.argument::<JsNumber>(3)?.value(&mut cx);
    let wallet_name = cx.argument::<JsString>(4)?.value(&mut cx);

    spawn_promise(&mut cx, move || {
        delete_wallet_string(server_uri, chain_hint, performance_level, min_confirmations, wallet_name)
    })
}

#[cfg(test)]
mod rejection_tests {
    use super::*;

    #[test]
    fn a_failure_crosses_under_the_name_of_its_kind_with_its_detail() {
        let error = FailureKind::SendAfterDeshield.with("the deshield went out");
        assert_eq!(error.code(), "SendAfterDeshield");
        assert_eq!(error.message(), "the deshield went out");
        assert!(failed_as(&error, FailureKind::SendAfterDeshield));
    }

    #[test]
    fn a_variant_with_no_detail_crosses_under_its_own_name() {
        for (error, name) in [
            (ZingolibError::LightclientNotInitialized, "LightclientNotInitialized"),
            (ZingolibError::Offline, "Offline"),
            (ZingolibError::MigrationNotInProgress, "MigrationNotInProgress"),
        ] {
            assert_eq!(error.code(), name);
            assert_eq!(error.message(), name);
        }
    }

    #[test]
    fn a_refused_transmission_carries_the_nodes_reject() {
        let reject = NodeReject { code: 18, reason: "bad-txns".to_string() };
        let error = ZingolibError::Transmission { detail: "refused".to_string(), reject: Some(reject.clone()) };
        assert_eq!(error.code(), "Transmission");
        assert_eq!(error.reject(), Some(&reject));
    }

    #[test]
    fn the_funnel_keeps_what_zingolib_said() {
        let error = ffi_error(LightClientError::SendError(SendError::NoStoredProposal));
        assert!(failed_as(&error, FailureKind::Send), "{error:?}");
        assert!(matches!(ffi_error(LightClientError::Offline), ZingolibError::Offline));
    }

    #[test]
    fn a_swap_deposit_failure_before_any_deshield_names_none() {
        let failure = SwapDepositError::from(LightClientError::SendError(SendError::NoStoredProposal));
        assert_eq!(failure.code(), "Send");
        assert!(failure.after_deshield().is_none());
    }

    #[test]
    fn a_request_over_nym_crosses_under_its_variant_name() {
        let error = NymRequestError::Deadline { after_ms: 30_000 };
        assert_eq!(error.code(), "Deadline");
        assert_eq!(error.message(), "no answer within 30000 ms");
    }
}
