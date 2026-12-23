import React from "react";
import { act, screen } from "@testing-library/react";
import { render, waitFor } from "../../test-utils";
import { native, ipcRenderer } from "../../electronBridge";
import {
  CreationTypeEnum,
  PerformanceLevelEnum,
  ServerChainNameEnum,
  ServerClass,
  ServerSelectionEnum,
  WalletType,
} from "../appstate";
import fetchServerList from "../../utils/fetchServerList";
import * as fastest from "../../utils/selectFastestServer";

jest.mock("../../electronBridge");
jest.mock("../../utils/fetchServerList");

const liveList = fetchServerList as jest.MockedFunction<typeof fetchServerList>;
const ZINGOD = "https://zec.global:443";

const liveServer = (uri: string, chain = ServerChainNameEnum.mainChainName): ServerClass => ({
  uri,
  chain_name: chain,
  latency: null,
  default: false,
  obsolete: false,
});

const probedUris = () => (native.get_latest_block_server as jest.Mock).mock.calls.map(([uri]) => uri);

// LoadingScreen is exported as named export { LoadingScreenWithLocation as LoadingScreen }
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { LoadingScreen } = require("./LoadingScreen");

const baseProps = {
  runRPCConfigure: jest.fn(),
  setInfo: jest.fn(),
  setReadOnly: jest.fn(),
  navigateToDashboard: jest.fn(),
  setBirthday: jest.fn(),
  setPools: jest.fn(),
  setWallets: jest.fn(),
  setCurrentWallet: jest.fn(),
  setCurrentWalletOpenError: jest.fn(),
  setFetchError: jest.fn(),
  setBlockExplorer: jest.fn(),
  releaseForScreen: jest.fn(async () => undefined),
};

beforeEach(() => {
  // componentDidMount calls these — return false/empty so it doesn't try to init wallets
  (native.wallet_exists as jest.Mock).mockResolvedValue(false);
  (native.wallet_kind as jest.Mock).mockResolvedValue("");
  (native.get_latest_block_server as jest.Mock).mockReset().mockResolvedValue("0");
  (ipcRenderer.invoke as jest.Mock).mockResolvedValue([]);
  // Registry silent by default, so every test that doesn't care about it runs
  // against the static list.
  liveList.mockReset().mockResolvedValue([]);
});

test("LoadingScreen renders without crashing", () => {
  render(<LoadingScreen {...baseProps} />);
});

// Boot with the mode the user picked, and read back what got persisted.
const bootWithSelection = (
  selection: ServerSelectionEnum,
  uri: string,
  chain: ServerChainNameEnum = ServerChainNameEnum.mainChainName,
  avoidedServers: string[] = [],
  initAnswer: string = '{"birthday":0}',
  openErrorModal: jest.Mock = jest.fn(),
  walletOverrides: Partial<WalletType> = {},
  walletFileExists: boolean = true,
) => {
  const wallet: WalletType = {
    id: 1,
    fileName: "",
    alias: "Main Wallet",
    chain_name: chain,
    creationType: CreationTypeEnum.Main,
    uri,
    selection,
    performanceLevel: PerformanceLevelEnum.High,
    ...walletOverrides,
  };
  // The wallet file has to be there: a missing one sends componentDidMount
  // round again, which never terminates against a fixed wallets list.
  (native.wallet_exists as jest.Mock).mockResolvedValue(walletFileExists);
  (native.init_from_b64 as jest.Mock).mockResolvedValue(initAnswer);
  (native.wallet_kind as jest.Mock).mockResolvedValue(
    '{"kind":"Loaded from unified full viewing key","orchard":true,"sapling":true,"transparent":true}',
  );
  (ipcRenderer.invoke as jest.Mock).mockImplementation(async (channel: string) => {
    switch (channel) {
      case "wallets:all":
        return [wallet];
      case "loadSettings":
        return {
          serveruri: uri,
          serverchain_name: chain,
          serverselection: selection,
          currentwalletid: 1,
        };
      default:
        return undefined;
    }
  });
  render(<LoadingScreen {...baseProps} />, { contextOverrides: { avoidedServers, openErrorModal } });
};

const savedSetting = (key: string) =>
  (ipcRenderer.invoke as jest.Mock).mock.calls
    .filter(([channel, kv]) => channel === "saveSettings" && kv?.key === key)
    .map(([, kv]) => kv.value);

const savedSelection = () => savedSetting("serverselection");

// `auto` used to be written back as `list` on the first boot, pinning the
// wallet to whichever server won that one race and showing the user a mode
// they never chose.
test("auto survives a boot instead of degrading to list", async () => {
  bootWithSelection(ServerSelectionEnum.auto, "https://zec.rocks:443");

  await waitFor(() => expect(savedSelection().length).toBeGreaterThan(0));
  expect(savedSelection()).not.toContain(ServerSelectionEnum.list);
  expect(savedSelection()).toContain(ServerSelectionEnum.auto);
});

// An `auto` wallet parked on a server that has since been marked obsolete
// takes the obsolete-rewrite path. That path also used to force `list`.
test("auto survives a boot from an obsolete server", async () => {
  bootWithSelection(ServerSelectionEnum.auto, "https://lwd1.zcash-infra.com:9067");

  await waitFor(() => expect(savedSelection().length).toBeGreaterThan(0));
  expect(savedSelection()).not.toContain(ServerSelectionEnum.list);
});

test("an explicit list choice is left alone", async () => {
  bootWithSelection(ServerSelectionEnum.list, "https://eu.zec.rocks:443");

  await waitFor(() => expect(savedSelection().length).toBeGreaterThan(0));
  expect(savedSelection()).not.toContain(ServerSelectionEnum.auto);
});

test("a custom server is left alone", async () => {
  bootWithSelection(ServerSelectionEnum.custom, "https://my.own.node:443");

  await waitFor(() => expect(savedSelection().length).toBeGreaterThan(0));
  expect(savedSelection()).toContain(ServerSelectionEnum.custom);
});

// The anomaly rule: a mode whose server died is worth less than a mode that
// can recover, so it lands on `auto` rather than on a dead URI.
test("a list choice on a now-obsolete server lands on auto", async () => {
  bootWithSelection(ServerSelectionEnum.list, "https://lwd1.zcash-infra.com:9067");

  await waitFor(() => expect(savedSelection().length).toBeGreaterThan(0));
  expect(savedSelection()).toContain(ServerSelectionEnum.auto);
});

test("a custom choice on a now-obsolete server lands on auto", async () => {
  bootWithSelection(ServerSelectionEnum.custom, "https://mainnet.lightwalletd.com:9067");

  await waitFor(() => expect(savedSelection().length).toBeGreaterThan(0));
  expect(savedSelection()).toContain(ServerSelectionEnum.auto);
});

// Automatic takes our server, answering or not. A server that does not answer
// at boot is the user's call, from the health indicator.
test("auto takes our server without timing any server", async () => {
  (native.get_latest_block_server as jest.Mock).mockImplementation(() => new Promise(() => {}));
  bootWithSelection(ServerSelectionEnum.auto, "https://zec.rocks:443");

  await waitFor(() => expect(savedSetting("serveruri").length).toBeGreaterThan(0));
  expect(savedSetting("serveruri")).toEqual([ZINGOD]);
  expect(savedSelection()).toEqual([ServerSelectionEnum.auto]);
  expect(probedUris()).toEqual([]);
  expect(liveList).not.toHaveBeenCalled();
});

// A list server keeps its place while the registry or the static list holds it
// and it answers. Otherwise it lands on auto, as an obsolete one does.
test("a list server still published stays on list", async () => {
  liveList.mockResolvedValue([liveServer("https://eu.zec.rocks:443")]);
  bootWithSelection(ServerSelectionEnum.list, "https://eu.zec.rocks:443");

  await waitFor(() => expect(savedSelection().length).toBeGreaterThan(0));
  expect(savedSelection()).toEqual([ServerSelectionEnum.list]);
  expect(savedSetting("serveruri")).toEqual(["https://eu.zec.rocks:443"]);
});

test("a list server the registry dropped stays on list while the static list holds it", async () => {
  liveList.mockResolvedValue([liveServer("https://na.zec.rocks:443")]);
  bootWithSelection(ServerSelectionEnum.list, "https://eu.zec.rocks:443");

  await waitFor(() => expect(savedSelection().length).toBeGreaterThan(0));
  expect(savedSelection()).toEqual([ServerSelectionEnum.list]);
  expect(savedSetting("serveruri")).toEqual(["https://eu.zec.rocks:443"]);
});

test("a list server neither list holds lands on auto", async () => {
  liveList.mockResolvedValue([liveServer("https://na.zec.rocks:443")]);
  bootWithSelection(ServerSelectionEnum.list, "https://gone.example:443");

  await waitFor(() => expect(savedSelection().length).toBeGreaterThan(0));
  expect(savedSelection()).toEqual([ServerSelectionEnum.auto]);
  expect(savedSetting("serveruri")).toEqual([ZINGOD]);
});

test("a list server that does not answer lands on auto", async () => {
  const silent = jest.spyOn(fastest, "default").mockResolvedValue(null);
  liveList.mockResolvedValue([liveServer("https://eu.zec.rocks:443")]);
  bootWithSelection(ServerSelectionEnum.list, "https://eu.zec.rocks:443");

  await waitFor(() => expect(savedSelection().length).toBeGreaterThan(0));
  expect(savedSelection()).toEqual([ServerSelectionEnum.auto]);
  expect(savedSetting("serveruri")).toEqual([ZINGOD]);
  expect(silent).toHaveBeenCalledTimes(1);
  silent.mockRestore();
});

test("a list server stays on list when the registry is silent and it answers", async () => {
  bootWithSelection(ServerSelectionEnum.list, "https://gone.example:443");

  await waitFor(() => expect(savedSelection().length).toBeGreaterThan(0));
  expect(savedSelection()).toEqual([ServerSelectionEnum.list]);
});

test("a list server neither list holds stays on list when the machine is offline", async () => {
  const offline = jest.spyOn(navigator, "onLine", "get").mockReturnValue(false);
  const silent = jest.spyOn(fastest, "default").mockResolvedValue(null);
  liveList.mockResolvedValue([liveServer("https://na.zec.rocks:443")]);
  bootWithSelection(ServerSelectionEnum.list, "https://gone.example:443");

  await waitFor(() => expect(savedSelection().length).toBeGreaterThan(0));
  expect(savedSelection()).toEqual([ServerSelectionEnum.list]);
  expect(savedSetting("serveruri")).toEqual(["https://gone.example:443"]);
  expect(liveList).not.toHaveBeenCalled();
  expect(silent).not.toHaveBeenCalled();
  silent.mockRestore();
  offline.mockRestore();
});

test("a custom server never asks the registry", async () => {
  bootWithSelection(ServerSelectionEnum.custom, "https://my.own.node:443");

  await waitFor(() => expect(savedSelection().length).toBeGreaterThan(0));
  expect(liveList).not.toHaveBeenCalled();
});

// Regtest publishes no servers, so `auto` has nothing to pick. Blanking the URI
// there would wipe the user's local node on every launch.
test("auto keeps its server on a chain with none listed", async () => {
  bootWithSelection(ServerSelectionEnum.auto, "http://127.0.0.1:9067", ServerChainNameEnum.regtestChainName);

  await waitFor(() => expect(savedSetting("serveruri").length).toBeGreaterThan(0));
  expect(savedSetting("serveruri")).toEqual(["http://127.0.0.1:9067"]);
  expect(savedSelection()).toEqual([ServerSelectionEnum.auto]);
});

// Rotating reopens the wallet, which lands back in this same check. The server
// the rotation moved to holds for the session, and the next launch takes ours.
test("auto keeps the server a rotation moved to in this session", async () => {
  bootWithSelection(ServerSelectionEnum.auto, "https://two.zec.rocks:443", ServerChainNameEnum.mainChainName, [ZINGOD]);

  await waitFor(() => expect(savedSetting("serveruri").length).toBeGreaterThan(0));
  expect(savedSetting("serveruri")).toEqual(["https://two.zec.rocks:443"]);
  expect(savedSelection()).toEqual([ServerSelectionEnum.auto]);
});

test.each([
  [ServerSelectionEnum.list, "https://eu.zec.rocks:443"],
  [ServerSelectionEnum.custom, "https://my.own.node:443"],
])("a %s server is not moved to our server", async (selection, uri) => {
  liveList.mockResolvedValue([liveServer("https://eu.zec.rocks:443")]);
  bootWithSelection(selection, uri);

  await waitFor(() => expect(savedSetting("serveruri").length).toBeGreaterThan(0));
  expect(savedSetting("serveruri")).toEqual([uri]);
});

// A saved wallet whose birthday was below Sapling activation: zingolib raises it
// as the file is read, and the user is told once.
describe("opening a wallet whose birthday zingolib raised", () => {
  it("says the birthday was adjusted", async () => {
    const openErrorModal = jest.fn();
    bootWithSelection(
      ServerSelectionEnum.custom,
      "https://my.own.node:443",
      ServerChainNameEnum.mainChainName,
      [],
      '{"birthday":419200,"birthday_adjusted_from":0}',
      openErrorModal,
    );

    await waitFor(() =>
      expect(openErrorModal).toHaveBeenCalledWith("Wallet birthday adjusted", expect.stringContaining("was 0")),
    );
  });

  it("says nothing for a wallet zingolib left alone", async () => {
    const openErrorModal = jest.fn();
    bootWithSelection(
      ServerSelectionEnum.custom,
      "https://my.own.node:443",
      ServerChainNameEnum.mainChainName,
      [],
      '{"birthday":2500000}',
      openErrorModal,
    );

    await waitFor(() => expect(native.wallet_kind).toHaveBeenCalled());
    expect(openErrorModal).not.toHaveBeenCalledWith("Wallet birthday adjusted", expect.anything());
  });
});

// A wallet file that cannot be found is not a wallet the user deleted: it may
// have moved, as wallets did when zingolib changed its Linux folder (#430).
describe("a listed wallet whose file is missing", () => {
  it("stays in the list, and the error says where it was last opened from", async () => {
    (native.locate_wallet as jest.Mock).mockResolvedValue(
      JSON.stringify({ path: "/new/zingo-wallet-4.dat", exists: false, last_known_exists: true }),
    );
    bootWithSelection(
      ServerSelectionEnum.custom,
      "https://my.own.node:443",
      ServerChainNameEnum.mainChainName,
      [],
      '{"birthday":0}',
      jest.fn(),
      { lastKnownPath: "/old/zingo-wallet-4.dat" },
      false,
    );

    await waitFor(() => expect(baseProps.setCurrentWalletOpenError).toHaveBeenCalled());
    const message: string = (baseProps.setCurrentWalletOpenError as jest.Mock).mock.calls.at(-1)[0];
    expect(message).toContain("/new/zingo-wallet-4.dat");
    expect(message).toContain("last opened from /old/zingo-wallet-4.dat, and it is still there");
    expect(ipcRenderer.invoke).not.toHaveBeenCalledWith("wallets:remove", expect.anything());
  });
});

describe("opening a wallet", () => {
  it("remembers the file it was opened from", async () => {
    (native.wallet_path as jest.Mock).mockResolvedValue("/home/u/.local/share/.zcash/zingo-wallet.dat");
    bootWithSelection(ServerSelectionEnum.custom, "https://my.own.node:443");

    await waitFor(() =>
      expect(ipcRenderer.invoke).toHaveBeenCalledWith(
        "wallets:update",
        expect.objectContaining({ lastKnownPath: "/home/u/.local/share/.zcash/zingo-wallet.dat" }),
      ),
    );
  });
});

describe("the start screen", () => {
  it("Tests that with no wallets it hands over to Add wallet and does not open the dashboard", async () => {
    render(<LoadingScreen {...baseProps} />);
    await waitFor(() => expect(screen.queryByRole("heading", { name: "Zingo PC" })).not.toBeInTheDocument());
    expect(baseProps.navigateToDashboard).not.toHaveBeenCalled();
  });

  it("Tests that a failed setup shows the step and the error in place", async () => {
    (ipcRenderer.invoke as jest.Mock).mockImplementation(async (channel: string) => {
      if (channel === "wallets:all") throw new Error("wallets.json is corrupted");
      return [];
    });
    jest.spyOn(console, "error").mockImplementation(() => {});
    render(<LoadingScreen {...baseProps} />);
    expect(await screen.findByText("Zingo PC could not start")).toBeInTheDocument();
    expect(screen.getByText("loading wallets")).toBeInTheDocument();
    expect(screen.getByText(/wallets\.json is corrupted/)).toBeInTheDocument();
  });

  it("Tests that a stalled start names the step it waits on", async () => {
    jest.useFakeTimers();
    (ipcRenderer.invoke as jest.Mock).mockImplementation(() => new Promise(() => {}));
    render(<LoadingScreen {...baseProps} />);
    act(() => {
      jest.advanceTimersByTime(45000);
    });
    expect(screen.getByText("Taking longer than expected.")).toBeInTheDocument();
    jest.useRealTimers();
  });
});
