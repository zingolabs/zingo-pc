import { native } from "../electronBridge";
import RPC from "./rpc";
import { INITIAL_SERVER_HEALTH, ServerHealthState } from "./components/serverHealth";
import { ServerSelectionEnum, WalletType } from "../components/appstate";

jest.mock("../electronBridge");

const OURS = "https://zec.global:443";
const ELSEWHERE = "https://zec.rocks:443";
const TEN_MINUTES = 10 * 60 * 1000;

const tip = native.get_latest_block_server as jest.Mock;

const walletOn = (uri: string, selection: ServerSelectionEnum = ServerSelectionEnum.auto) =>
  ({ id: 1, uri, chain_name: "main", selection }) as unknown as WalletType;

let now = 0;

const makeRpc = (wallet: WalletType = walletOn(ELSEWHERE)): { rpc: RPC; health: ServerHealthState[] } => {
  const health: ServerHealthState[] = [];
  const setters = Array.from({ length: 13 }, () => jest.fn());
  setters[12] = jest.fn((h: unknown) => health.push(h as ServerHealthState));
  const rpc = new (RPC as unknown as new (...args: unknown[]) => RPC)(...setters, wallet);
  rpc.serverHealth = { ...INITIAL_SERVER_HEALTH, height: 3000000 };
  return { rpc, health };
};

/** One return check, ten minutes after the last. */
const checkLater = async (rpc: RPC, height: string) => {
  now += TEN_MINUTES;
  tip.mockResolvedValue(height);
  await rpc.probeReturn();
};

beforeEach(() => {
  now = 1_000_000;
  jest.spyOn(Date, "now").mockImplementation(() => now);
  tip.mockReset();
});

afterEach(() => {
  jest.restoreAllMocks();
});

test("Tests that the way back is offered after two up-to-date answers of our server ten minutes apart", async () => {
  const { rpc, health } = makeRpc();

  await checkLater(rpc, "3000000");
  expect(rpc.serverHealth.defaultBack).toBe(false);

  await checkLater(rpc, "3000002");
  expect(rpc.serverHealth.defaultBack).toBe(true);
  expect(health.at(-1)?.defaultBack).toBe(true);
  expect(tip).toHaveBeenCalledWith(OURS);
});

test("Tests that our server is not checked again before ten minutes have passed", async () => {
  const { rpc } = makeRpc();

  now += TEN_MINUTES - 1;
  await rpc.probeReturn();

  expect(tip).not.toHaveBeenCalled();
});

test("Tests that an answer more than five blocks behind the current server starts the run over", async () => {
  const { rpc } = makeRpc();

  await checkLater(rpc, "3000000");
  await checkLater(rpc, "2999990");
  await checkLater(rpc, "3000000");

  expect(rpc.serverHealth.defaultBack).toBe(false);
});

test.each([
  ["the wallet is on our server", walletOn(OURS)],
  ["the wallet is on a list server", walletOn(ELSEWHERE, ServerSelectionEnum.list)],
])("Tests that our server is never checked when %s", async (_, wallet) => {
  const { rpc } = makeRpc(wallet);

  await checkLater(rpc, "3000000");
  await checkLater(rpc, "3000000");

  expect(tip).not.toHaveBeenCalled();
  expect(rpc.serverHealth.defaultBack).toBe(false);
});

test("Tests that staying ends the offer and the checks for the session. A new server does not bring them back.", async () => {
  const { rpc } = makeRpc();
  await checkLater(rpc, "3000000");
  await checkLater(rpc, "3000000");

  rpc.declineReturn();
  expect(rpc.serverHealth.defaultBack).toBe(false);

  rpc.setCurrentWallet(walletOn("https://eu.zec.rocks:443"));
  rpc.resetServerHealth();
  tip.mockClear();
  await checkLater(rpc, "3000000");
  expect(tip).not.toHaveBeenCalled();
});

test("Tests that a new server clears the offer and starts the run over", async () => {
  const { rpc } = makeRpc();
  await checkLater(rpc, "3000000");
  await checkLater(rpc, "3000000");

  rpc.setCurrentWallet(walletOn("https://eu.zec.rocks:443"));
  rpc.resetServerHealth();

  expect(rpc.serverHealth.defaultBack).toBe(false);
  await checkLater(rpc, "3000000");
  expect(rpc.serverHealth.defaultBack).toBe(false);
});

test("Tests that our server is not checked while the machine is offline", async () => {
  const { rpc } = makeRpc();
  jest.spyOn(navigator, "onLine", "get").mockReturnValue(false);

  await checkLater(rpc, "3000000");

  expect(tip).not.toHaveBeenCalled();
});

test("Tests that our server is not checked within ten seconds of the connection coming back", async () => {
  const { rpc } = makeRpc();
  now += TEN_MINUTES;
  window.dispatchEvent(new Event("online"));

  now += 9_999;
  tip.mockResolvedValue("3000000");
  await rpc.probeReturn();
  expect(tip).not.toHaveBeenCalled();

  now += 1;
  await rpc.probeReturn();
  expect(tip).toHaveBeenCalledWith(OURS);
});

test("Tests that our server is not checked while a spend is on its way", async () => {
  const { rpc } = makeRpc();
  let finish: (value: string) => void = () => {};
  const spend = RPC.spending(() => new Promise<string>((resolve) => (finish = resolve)));

  await checkLater(rpc, "3000000");
  expect(tip).not.toHaveBeenCalled();

  finish("ok");
  await spend;
  await checkLater(rpc, "3000000");
  expect(tip).toHaveBeenCalledWith(OURS);
});

test("Tests that an answer that arrives while a spend started is not counted", async () => {
  const { rpc } = makeRpc();
  await checkLater(rpc, "3000000");

  let finish: (value: string) => void = () => {};
  now += TEN_MINUTES;
  tip.mockImplementation(async () => {
    void RPC.spending(() => new Promise<string>((resolve) => (finish = resolve)));
    return "3000000";
  });
  await rpc.probeReturn();
  finish("ok");

  expect(rpc.serverHealth.defaultBack).toBe(false);
});
