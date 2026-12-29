/**
 * A read still on its way when the loop stops (a wallet switch above all)
 * answers for the wallet open when it started. Landing it would show that
 * wallet's history, and count it as unseen, under the one opened next.
 */
import { native, ipcRenderer } from "../electronBridge";
import RPC from "./rpc";
import { WalletType } from "../components/appstate";

jest.mock("../electronBridge");

const mocked = (name: string) => native[name as keyof typeof native] as unknown as jest.Mock;

const deferred = () => {
  let resolve: (value: string) => void = () => {};
  const promise = new Promise<string>((r) => (resolve = r));
  return { promise, resolve };
};

const wallet = (id: number) => ({ id, uri: "https://one.example:443", chain_name: "main" }) as unknown as WalletType;

const makeRpc = () => {
  const setters = Array.from({ length: 13 }, () => jest.fn());
  const rpc = new (RPC as unknown as new (...args: unknown[]) => RPC)(...setters, wallet(1));
  // fnSetTotalBalance is the first, fnSetValueTransfersList the fourth.
  return { rpc, setBalance: setters[0], setTransfers: setters[3] };
};

const transfers = JSON.stringify({
  value_transfers: [{ txid: "aa", datetime: 1, kind: "received", value: 1, pool_received: "Orchard" }],
});

const balances = JSON.stringify({ total_orchard_balance: 100_000_000 });

beforeEach(() => {
  jest.clearAllMocks();
  mocked("get_latest_block_server").mockResolvedValue("100");
  mocked("get_latest_block_wallet").mockResolvedValue(JSON.stringify({ height: 100 }));
  mocked("status_sync").mockResolvedValue("{}");
  mocked("get_balance").mockResolvedValue(balances);
  (ipcRenderer.invoke as jest.Mock).mockResolvedValue(undefined);
});

describe("reads that outlive the wallet they started on", () => {
  it("Tests that the history read lands when nothing stopped the loop", async () => {
    const { rpc, setTransfers } = makeRpc();
    mocked("get_value_transfers").mockResolvedValue(transfers);
    await rpc.fetchTandZandOValueTransfers();
    expect(setTransfers).toHaveBeenCalledWith([expect.objectContaining({ txid: "aa" })]);
  });

  it("Tests that the history read is dropped when another wallet opens before it answers", async () => {
    const { rpc, setTransfers } = makeRpc();
    const answer = deferred();
    mocked("get_value_transfers").mockReturnValue(answer.promise);
    const reading = rpc.fetchTandZandOValueTransfers();
    await rpc.clearTimers();
    rpc.setCurrentWallet(wallet(2));
    answer.resolve(transfers);
    await reading;
    expect(setTransfers).not.toHaveBeenCalled();
  });

  it("Tests that the balance read is neither shown nor saved for the wallet opened before it answers", async () => {
    const { rpc, setBalance } = makeRpc();
    const answer = deferred();
    mocked("get_spendable_balance_total").mockReturnValue(answer.promise);
    const reading = rpc.fetchTotalBalance();
    await rpc.clearTimers();
    rpc.setCurrentWallet(wallet(2));
    answer.resolve(JSON.stringify({ spendable_balance: 100_000_000 }));
    await reading;
    expect(setBalance).not.toHaveBeenCalled();
    expect(ipcRenderer.invoke).not.toHaveBeenCalledWith(
      "wallets:setSavedBalance",
      expect.anything(),
      expect.anything(),
    );
  });
});
