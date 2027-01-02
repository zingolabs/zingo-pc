import RPC from "./rpc";
import {
  CreationTypeEnum,
  PerformanceLevelEnum,
  ServerChainNameEnum,
  ServerSelectionEnum,
  WalletType,
} from "../components/appstate";

// Every native method the loop reaches for, by name. The bridge is a Proxy so
// a method added later is recorded too, and fails the test until it is
// classified below.
const mockCalls: string[] = [];
jest.mock("../electronBridge", () => ({
  native: new Proxy(
    {},
    {
      get: (_target, name: string) => async () => {
        mockCalls.push(name);
        return name === "poll_sync" ? "Sync task has not been launched." : "{}";
      },
    },
  ),
  ipcRenderer: {
    invoke: jest.fn(async () => ({ mode: "unattached" })),
    on: jest.fn(() => jest.fn()),
    send: jest.fn(),
  },
}));

// What an Offline wallet may still ask of the native module: its own file and
// state, nothing that dials a server or the mixnet.
const WALLET_LOCAL: readonly string[] = [
  "get_value_transfers",
  "get_messages",
  "get_latest_block_wallet",
  "get_unified_addresses",
  "get_transparent_addresses",
  "get_balance",
  "get_spendable_balance_total",
  "get_version",
  "get_ironwood_activation_height",
  "check_save_error",
  "status_sync",
  "plan_orchard_drain",
  "migration_status",
  "reconcile_migration",
  "get_wallet_save_required",
  "save_wallet_file",
];

const wallet = (selection: ServerSelectionEnum, uri: string): WalletType => ({
  id: 4,
  fileName: "zingo-wallet-4.dat",
  alias: "Offline",
  chain_name: ServerChainNameEnum.mainChainName,
  creationType: CreationTypeEnum.Seed,
  uri,
  selection,
  performanceLevel: PerformanceLevelEnum.High,
});

const makeRpc = (current: WalletType) => {
  const setters = Array.from({ length: 13 }, () => jest.fn());
  return new (RPC as unknown as new (...args: unknown[]) => RPC)(...setters, current);
};

/** Everything the session does by itself: the launch sequence, a cycle, the price clocks, and a sync or rescan asked for. */
const session = async (rpc: RPC) => {
  await rpc.configure();
  await rpc.runTaskPromises();
  await rpc.getZecPrice();
  await rpc.getFiatPrice();
  await rpc.refreshSync();
  await rpc.refreshSync(true);
  await rpc.clearTimers();
};

beforeEach(() => {
  mockCalls.length = 0;
  jest.spyOn(console, "error").mockImplementation(() => {});
  jest.spyOn(console, "log").mockImplementation(() => {});
});

describe("an Offline wallet", () => {
  it("asks the native module only for what the wallet itself holds", async () => {
    await session(makeRpc(wallet(ServerSelectionEnum.offline, "")));

    const breaches = Array.from(new Set(mockCalls)).filter((name) => !WALLET_LOCAL.includes(name));
    expect(breaches).toEqual([]);
  });

  it("is told apart from an online one by the same session reaching its server", async () => {
    await session(makeRpc(wallet(ServerSelectionEnum.list, "https://zec.rocks:443")));

    expect(mockCalls).toEqual(
      expect.arrayContaining([
        "poll_sync",
        "run_sync",
        "run_rescan",
        "info_server",
        "get_latest_block_server",
        "zec_price",
      ]),
    );
  });
});
