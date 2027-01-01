export const native = {
  parse_address: jest.fn(),
  check_my_address: jest.fn(),
  // LoadingScreen
  wallet_exists: jest.fn(),
  locate_wallet: jest.fn(),
  wallet_path: jest.fn(),
  wallet_kind: jest.fn(),
  init_from_b64: jest.fn(),
  set_wallet_base_dir: jest.fn(),
  start_security_scoped_access: jest.fn(),
  get_latest_block_server: jest.fn(),
  change_server: jest.fn(),
  get_lightd_info_server: jest.fn(),
  // AddNewWallet
  init_new: jest.fn(),
  stop_sync: jest.fn(),
  delete_wallet: jest.fn(),
  // Sync
  poll_sync: jest.fn(),
  status_sync: jest.fn(),
  background_open: jest.fn(),
  background_run_sync: jest.fn(),
  background_poll_sync: jest.fn(),
  background_sync_caught_up: jest.fn(),
  background_stop_sync: jest.fn(),
  background_save: jest.fn(),
  background_close: jest.fn(),
  run_sync: jest.fn(),
  // Send
  send: jest.fn(),
  confirm: jest.fn(),
  shield: jest.fn(),
  decline: jest.fn(),
  preview_send: jest.fn(),
  preview_shield: jest.fn(),
  send_all_shielded_funds: jest.fn(),
  preview_send_all_shielded_funds: jest.fn(),
  get_spendable_balance_with_address: jest.fn(),
  // History
  remove_transaction: jest.fn(),
  // Swap
  send_swap_deposit: jest.fn(),
  resume_swap_deposit: jest.fn(),
  pending_swap_deposit: jest.fn(),
  derive_refund_address: jest.fn(),
  reserve_refund_address: jest.fn(),
  // Insight
  get_total_value_to_address: jest.fn(),
  get_total_number_of_sends: jest.fn(),
  get_total_spends_to_address: jest.fn(),
  get_total_memobytes_to_address: jest.fn(),
  // Wallet reads
  get_value_transfers: jest.fn(),
  get_messages: jest.fn(),
  get_balance: jest.fn(),
  get_spendable_balance_total: jest.fn(),
  get_latest_block_wallet: jest.fn(),
};

export const clipboard = {
  writeText: jest.fn(),
};

export const shell = {
  openExternal: jest.fn(),
  openPaymentUri: jest.fn(async () => ({ ok: true })),
};

export const ipcRenderer = {
  // Returns a disposer, as the real bridge does: the preload owns the
  // registration because contextBridge proxies anything named from this side.
  // A mock that returned nothing would let a component forget to unsubscribe
  // and still pass.
  on: jest.fn(() => jest.fn()),
  invoke: jest.fn(),
  send: jest.fn(),
};

export const fs = {
  promises: { readFile: jest.fn(), writeFile: jest.fn() },
  existsSync: jest.fn(),
};

export const isSandboxed = false;
export const isFlatpak = false;
