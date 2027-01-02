import { PerformanceLevelEnum, ServerChainNameEnum } from "./components/appstate";

/**
 * Every method resolves a success payload only. A failure is a rejection: an
 * `Error` whose `code` is a `FailureKind` or a `ZingolibError` variant
 * name, the contract of the mobile binding. The renderer reads it as an
 * `FfiFailure` (`src/rpc/ffi.ts`).
 */

export function deinitialize(): string;
export function locate_wallet(
  server_uri: string,
  chain_hint: string,
  performance_level: string,
  min_confirmations: number,
  wallet_name: string,
  last_known_path: string,
): Promise<string>;
export function wallet_path(): Promise<string>;
export function wallet_exists(
  server_uri: string,
  chain_hint: ServerChainNameEnum,
  performance_level: PerformanceLevelEnum,
  min_confirmations: number,
  wallet_name: string,
): boolean;
export function init_new(
  server_uri: string,
  chain_hint: ServerChainNameEnum,
  performance_level: PerformanceLevelEnum,
  min_confirmations: number,
  wallet_name: string,
): Promise<string>;
export function init_from_seed(
  seed: string,
  birthday: number,
  server_uri: string,
  chain_hint: ServerChainNameEnum,
  performance_level: PerformanceLevelEnum,
  min_confirmations: number,
  wallet_name: string,
): Promise<string>;
export function init_from_ufvk(
  ufvk: string,
  birthday: number,
  server_uri: string,
  chain_hint: ServerChainNameEnum,
  performance_level: PerformanceLevelEnum,
  min_confirmations: number,
  wallet_name: string,
): Promise<string>;
export function init_from_b64(
  server_uri: string,
  chain_hint: ServerChainNameEnum,
  performance_level: PerformanceLevelEnum,
  min_confirmations: number,
  wallet_name: string,
): Promise<string>;
export function background_open(
  server_uri: string,
  chain_hint: ServerChainNameEnum,
  performance_level: PerformanceLevelEnum,
  min_confirmations: number,
  wallet_name: string,
): Promise<string>;
export function background_run_sync(): Promise<string>;
export function background_poll_sync(): Promise<string>;
export function background_sync_caught_up(): Promise<string>;
export function background_stop_sync(): Promise<string>;
export function background_save(): Promise<string>;
export function background_close(): Promise<string>;
export function save_wallet_file(): Promise<string>;
export function check_save_error(): Promise<string>;
export function get_developer_donation_address(): string;
export function get_zennies_for_zingo_donation_address(): string;
export function get_latest_block_server(server_uri: string): Promise<string>;
/** Moves the open wallet to `server_uri` without reopening it. Rejects, with nothing changed, when it does not answer. */
export function change_server(server_uri: string): Promise<string>;
/** How far a check of `server_uri` got, without a wallet. Rejects only for an address with no host. */
export function probe_server(server_uri: string): Promise<string>;
export function get_latest_block_wallet(): Promise<string>;
export function get_value_transfers(): Promise<string>;
export function poll_sync(): Promise<string>;
export function run_sync(): Promise<string>;
export function pause_sync(): Promise<string>;
export function stop_sync(): Promise<string>;
export function status_sync(): Promise<string>;
export function run_rescan(): Promise<string>;
export function info_server(): Promise<string>;
export function wallet_kind(): Promise<string>;
export function parse_address(address: string): Promise<string>;
export function check_my_address(address: string): Promise<string>;
export function parse_ufvk(ufvk: string): Promise<string>;
export function get_version(): Promise<string>;
export function get_messages(address: string): Promise<string>;
export function get_balance(): Promise<string>;
export function get_total_memobytes_to_address(): Promise<string>;
export function get_total_value_to_address(): Promise<string>;
export function get_total_spends_to_address(): Promise<string>;
export function zec_price(): Promise<string>;
export function set_nym_cache_dir(path: string): boolean;
export function network_status(): Promise<string>;
export function os_reported_change(): Promise<string>;
export function nym_http_get(url: string, timeoutMs: number, maxBody: number): Promise<string>;
export function nym_http_post(
  url: string,
  body: string,
  contentType: string,
  timeoutMs: number,
  maxBody: number,
): Promise<string>;
export function remove_transaction(txid: string): Promise<string>;
export function get_spendable_balance_with_address(address: string): Promise<string>;
export function get_spendable_balance_total(): Promise<string>;
export function set_option_wallet(): Promise<string>;
export function get_unified_addresses(): Promise<string>;
export function get_transparent_addresses(): Promise<string>;
export function create_new_unified_address(receivers: string): Promise<string>;
export function create_new_transparent_address(): Promise<string>;
export function derive_refund_address(): Promise<string>;
export function reserve_refund_address(): Promise<string>;
export function get_wallet_save_required(): Promise<string>;
export function set_config_wallet_to_test(): Promise<string>;
export function set_config_wallet_to_prod(performance_level: string, min_confirmations: number): Promise<string>;
export function get_config_wallet_performance(): Promise<string>;
export function get_wallet_version(): Promise<string>;
/**
 * Proposes a send for `confirm` to transmit: `{ fee, source_pools,
 * destination_pools }`. The stored proposal holds sync paused until `confirm`
 * or `decline` settles it.
 */
export function send(send_json: string): Promise<string>;
/** `send`'s answer, with no proposal stored and sync left running. */
export function preview_send(send_json: string): Promise<string>;
/**
 * Proposes a send of all the shielded funds to `address`, the MAX send:
 * `send`'s answer plus `amount`, what the recipient receives. An empty memo
 * is none.
 */
export function send_all_shielded_funds(address: string, memo: string): Promise<string>;
/** `send_all_shielded_funds`'s answer, with no proposal stored. */
export function preview_send_all_shielded_funds(address: string, memo: string): Promise<string>;
export function send_swap_deposit(vault_address: string, amount: number, memo_hex: string): Promise<string>;
export function resume_swap_deposit(op_return_txid: string): Promise<string>;
export function pending_swap_deposit(): Promise<string>;
export function shield(): Promise<string>;
/** `shield`'s answer, with no proposal stored and sync left running. */
export function preview_shield(): Promise<string>;
/** Drops the stored proposal without transmitting it and lets sync resume. */
export function decline(): Promise<string>;
export function confirm(): Promise<string>;
export function drain_orchard_to_ironwood(): Promise<string>;
export function drain_status(): Promise<string>;
export function get_ironwood_activation_height(): Promise<string>;
export function plan_orchard_drain(): Promise<string>;
// Private (scheduled) Ironwood migration — zingolib parts/buckets engine.
export function plan_ironwood_migration(): Promise<string>;
export function start_ironwood_migration(consented_plan_hash: string, per_bucket: number): Promise<string>;
export function continue_note_splitting(): Promise<string>;
export function reschedule_parts(per_bucket: number): Promise<string>;
export function migration_status(): Promise<string>;
export function reconcile_migration(): Promise<string>;
export function broadcast_due_parts(): Promise<string>;
export function auto_broadcast_if_due(): Promise<string>;
export function catch_up_migration(): Promise<string>;
export function migrate_to_ironwood(): Promise<string>;
export function cancel_ironwood_migration(): Promise<string>;
export function execute_due_parts(spacing_ms: number): Promise<string>;
export function execute_due_parts_status(): Promise<string>;
export function delete_wallet(
  server_uri: string,
  chain_hint: ServerChainNameEnum,
  performance_level: PerformanceLevelEnum,
  min_confirmations: number,
  wallet_name: string,
): Promise<string>;
