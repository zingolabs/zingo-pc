import React from "react";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { render } from "../../test-utils";
import ServerHealthLine from "./ServerHealthLine";
import {
  CreationTypeEnum,
  PerformanceLevelEnum,
  ServerChainNameEnum,
  ServerSelectionEnum,
  WalletType,
  InfoClass,
} from "../appstate";
import { INITIAL_SERVER_HEALTH, ServerHealthState, recordProbe } from "../../rpc/components/serverHealth";
import fetchServerList from "../../utils/fetchServerList";
import selectFastestServer, { latencyOf } from "../../utils/selectFastestServer";

jest.mock("../../electronBridge");
jest.mock("../../utils/fetchServerList");
jest.mock("../../utils/selectFastestServer", () => ({
  __esModule: true,
  default: jest.fn(),
  latencyOf: jest.fn(),
  RACE_CANDIDATES: 3,
}));

const liveList = fetchServerList as jest.MockedFunction<typeof fetchServerList>;
const race = selectFastestServer as jest.MockedFunction<typeof selectFastestServer>;
const probe = latencyOf as jest.MockedFunction<typeof latencyOf>;

const mockNavigate = jest.fn();
jest.mock("react-router-dom", () => ({
  ...jest.requireActual("react-router-dom"),
  useNavigate: () => mockNavigate,
}));

const wallet = (
  selection: ServerSelectionEnum,
  chain_name: ServerChainNameEnum = ServerChainNameEnum.mainChainName,
  uri: string = "https://zec.rocks:443",
): WalletType => ({
  id: 1,
  fileName: "",
  alias: "Main Wallet",
  chain_name,
  creationType: CreationTypeEnum.Main,
  uri,
  selection,
  performanceLevel: PerformanceLevelEnum.High,
});

const fold = (outcomes: boolean[]): ServerHealthState =>
  outcomes.reduce((state, answered) => recordProbe(state, answered), INITIAL_SERVER_HEALTH);

const delegateServerChoice = jest.fn();
const switchServer = jest.fn();
const openConfirmModal = jest.fn();
const openErrorModal = jest.fn();
const rotateServer = jest.fn();

const show = (selection: ServerSelectionEnum, outcomes: boolean[], currentWallet: WalletType = wallet(selection)) =>
  render(<ServerHealthLine />, {
    contextOverrides: {
      currentWallet,
      serverHealth: fold(outcomes),
      openConfirmModal,
      openErrorModal,
      rotateServer,
      delegateServerChoice,
      switchServer,
    },
  });

// The dot is a drawn circle now, so it carries no text to query by.
const tile = () => screen.getByRole("button", { name: "Active server health" });
const dotHealth = () => screen.getByTestId("server-health-dot").getAttribute("data-health");

const HEALTHY = [true];
const DEAD = [false, false, false];

beforeEach(() => {
  mockNavigate.mockReset();
  openConfirmModal.mockReset();
  openErrorModal.mockReset();
  rotateServer.mockReset();
  delegateServerChoice.mockReset();
  switchServer.mockReset();
  liveList.mockReset().mockResolvedValue([]);
  race.mockReset().mockResolvedValue(null);
  // The picker times its own list; without an answer here every row would
  // settle on "no answer" and the sweep would say nothing.
  probe.mockReset().mockResolvedValue(12);
});

test("shows the active server by its name with its network, and the whole of it in the tooltip", () => {
  show(ServerSelectionEnum.auto, HEALTHY);

  expect(screen.getByText("zec.rocks")).toBeInTheDocument();
  expect(screen.getByText("Mainnet")).toBeInTheDocument();
  expect(tile().title).toContain("https://zec.rocks:443 · Mainnet · auto");
  expect(dotHealth()).toBe("ok");
});

// The wallet selector's optgroups label the network, but a closed select shows
// only the alias — so without this the app never says which chain it is on.
test("names whichever network the wallet is on", () => {
  render(<ServerHealthLine />, {
    contextOverrides: {
      currentWallet: { ...wallet(ServerSelectionEnum.auto), chain_name: ServerChainNameEnum.testChainName },
      serverHealth: fold(HEALTHY),
      openConfirmModal,
      openErrorModal,
      rotateServer,
      delegateServerChoice,
      switchServer,
    },
  });

  expect(screen.getByText("Testnet")).toBeInTheDocument();
  expect(screen.queryByText("Mainnet")).not.toBeInTheDocument();
});

// The mode comes off the wallet record, which makes this the one place the app
// admits at all times which mode is really in force.
test("shows whichever mode the wallet actually carries", () => {
  show(ServerSelectionEnum.custom, HEALTHY);

  expect(tile().title).toContain("custom");
});

test.each([
  ["ok", HEALTHY, "Mainnet", /answering/i],
  ["unstable", [true, false], "Unstable", /not three in a row/i],
  ["down", DEAD, "Down", /last three checks/i],
])("the %s server says so, and explains itself in a tooltip", (level, outcomes, word, wording) => {
  show(ServerSelectionEnum.auto, outcomes as boolean[]);

  expect(dotHealth()).toBe(level);
  expect(screen.getByText(word as string)).toBeInTheDocument();
  expect(tile()).toHaveAttribute("title", expect.stringMatching(wording as RegExp));
});

const openPanel = () => fireEvent.click(screen.getByRole("button", { name: "Active server health" }));
const panel = () => screen.findByRole("dialog");

test.each([
  [ServerSelectionEnum.auto, "Auto"],
  [ServerSelectionEnum.list, "List"],
  [ServerSelectionEnum.custom, "Custom"],
])("opens the Server panel at the wallet's mode (%s)", async (selection, tab) => {
  show(selection, HEALTHY);
  openPanel();

  const dialog = await panel();
  expect(within(dialog).getByText("Server")).toBeInTheDocument();
  expect(within(dialog).getByRole("button", { name: tab })).toHaveAttribute("aria-pressed", "true");
  expect(mockNavigate).not.toHaveBeenCalled();
});

test("says when the server is down, with what the mode can do about it", async () => {
  show(ServerSelectionEnum.list, DEAD);
  openPanel();

  expect(await screen.findByText(/last three checks.*Choose another one from the list/)).toBeInTheDocument();
});

// A rotation is auto doing what auto is for: it moves the server and leaves the mode alone.
test("auto switches to another server, and nothing moves until asked", async () => {
  show(ServerSelectionEnum.auto, HEALTHY);
  openPanel();

  const button = await screen.findByRole("button", { name: "Switch server" });
  expect(rotateServer).not.toHaveBeenCalled();
  await waitFor(() => expect(button).toBeEnabled());
  fireEvent.click(button);
  expect(rotateServer).toHaveBeenCalledTimes(1);
  expect(switchServer).not.toHaveBeenCalled();
});

// A network that publishes no other server: offering a move with nowhere to go was the bug.
test("auto says so instead of offering a move when there is nowhere to go", async () => {
  show(
    ServerSelectionEnum.auto,
    HEALTHY,
    wallet(ServerSelectionEnum.auto, ServerChainNameEnum.regtestChainName, "http://127.0.0.1:9067"),
  );
  openPanel();

  expect(await screen.findByText("This network publishes no other server to move to.")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Switch server" })).toBeDisabled();
});

const registry = (...uris: string[]) =>
  liveList.mockResolvedValue(
    uris.map((uri) => ({
      uri,
      chain_name: ServerChainNameEnum.mainChainName,
      latency: 10,
      default: false,
      obsolete: false,
    })),
  );

const useAutomatic = async (uri: string = "https://zec.rocks:443") => {
  show(ServerSelectionEnum.list, HEALTHY, wallet(ServerSelectionEnum.list, ServerChainNameEnum.mainChainName, uri));
  openPanel();
  fireEvent.click(within(await panel()).getByRole("button", { name: "Auto" }));
  fireEvent.click(screen.getByRole("button", { name: "Use automatic" }));
};

test("Use automatic moves to our server without timing it", async () => {
  await useAutomatic();

  await waitFor(() => expect(switchServer).toHaveBeenCalledWith("https://zec.global:443", ServerSelectionEnum.auto));
  expect(race).not.toHaveBeenCalled();
  expect(delegateServerChoice).not.toHaveBeenCalled();
});

test("Use automatic records the mode alone when the wallet already uses our server", async () => {
  await useAutomatic("https://zec.global:443");

  await waitFor(() => expect(delegateServerChoice).toHaveBeenCalledTimes(1));
  expect(switchServer).not.toHaveBeenCalled();
});

test("a wallet on auto can switch server and has no race for the fastest", async () => {
  show(ServerSelectionEnum.auto, HEALTHY);
  openPanel();

  expect(await screen.findByRole("button", { name: "Switch server" })).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Pick the fastest" })).toBeNull();
});

test("custom takes a typed URI, and still leads to the wallet settings", async () => {
  show(ServerSelectionEnum.custom, HEALTHY);
  openPanel();

  const field = await screen.findByLabelText("Server URI");
  fireEvent.change(field, { target: { value: "not a uri" } });
  expect(screen.getByRole("button", { name: "Use this server" })).toBeDisabled();
  fireEvent.change(field, { target: { value: "https://mine.example:9067" } });
  fireEvent.click(screen.getByRole("button", { name: "Use this server" }));
  expect(switchServer).toHaveBeenCalledWith("https://mine.example:9067", ServerSelectionEnum.custom);

  openPanel();
  fireEvent.click(await screen.findByRole("button", { name: "Wallet settings" }));
  expect(mockNavigate).toHaveBeenCalled();
});

test("renders nothing without a wallet", () => {
  const { container } = render(<ServerHealthLine />, { contextOverrides: { currentWallet: null } });

  expect(container).toBeEmptyDOMElement();
});

// A wallet record with no URI used to hide the line entirely, which is exactly
// when you would want to see what the session is actually talking to.
test("falls back to the URI the server reports when the record has none", () => {
  const info = new InfoClass();
  info.serverUri = "https://eu.zec.rocks:443";
  render(<ServerHealthLine />, {
    contextOverrides: { currentWallet: { ...wallet(ServerSelectionEnum.auto), uri: "" }, info },
  });

  expect(screen.getByText("eu.zec.rocks")).toBeInTheDocument();
});

const one = (latency = 42) =>
  liveList.mockResolvedValue([
    {
      uri: "https://one.zec.rocks:443",
      chain_name: ServerChainNameEnum.mainChainName,
      latency,
      default: false,
      obsolete: false,
    },
  ]);

const openList = () => {
  show(ServerSelectionEnum.list, HEALTHY);
  openPanel();
};

test("the list names each server's network and its round trip from here", async () => {
  one();
  openList();

  expect(await screen.findByText("https://one.zec.rocks:443")).toBeInTheDocument();
  expect((await screen.findAllByText("Mainnet · 12 ms")).length).toBeGreaterThan(0);
});

// Until this machine has an answer the registry's estimate is all there is: shown, marked borrowed.
test("the list shows the registry estimate while it measures", async () => {
  one();
  let answer: (ms: number | null) => void = () => {};
  probe.mockImplementation(() => new Promise<number | null>((resolve) => (answer = resolve)));
  openList();

  expect(await screen.findByText("Mainnet · ~42 ms")).toBeInTheDocument();
  await act(async () => {
    answer(12);
  });
  expect((await screen.findAllByText("Mainnet · 12 ms")).length).toBeGreaterThan(0);
});

test("the list says which servers did not answer", async () => {
  one();
  probe.mockResolvedValue(null);
  openList();

  // Every row, the recommended one added on top included, stayed silent.
  expect((await screen.findAllByText("Mainnet · no answer")).length).toBeGreaterThan(0);
});

test("the list reorders on what it measured, and a pick is a hand pick", async () => {
  registry("https://slow.example:443", "https://quick.example:443");
  probe.mockImplementation(async (server) => (server.uri === "https://quick.example:443" ? 5 : 500));
  openList();

  await screen.findByText("Mainnet · 5 ms");
  await waitFor(() => {
    // Recommended stays on top; among the rest, the quickest first.
    const rows = screen.getAllByRole("option").filter((o) => o.textContent?.includes("example"));
    expect(rows[0].textContent).toContain("quick.example");
  });
  fireEvent.click(screen.getAllByRole("option").find((o) => o.textContent?.includes("quick.example"))!);
  expect(switchServer).toHaveBeenCalledWith("https://quick.example:443", ServerSelectionEnum.list);
});

test("Tests that the line says our server works again and asks before going back when the return checks found it up to date", () => {
  const returnToOurServer = jest.fn();
  const stayOnServer = jest.fn();
  render(<ServerHealthLine />, {
    contextOverrides: {
      currentWallet: wallet(ServerSelectionEnum.auto),
      serverHealth: { ...fold(HEALTHY), defaultBack: true },
      openConfirmModal,
      returnToOurServer,
      stayOnServer,
    },
  });

  expect(screen.getByText("zec.global works again")).toBeInTheDocument();
  fireEvent.click(tile());

  expect(openConfirmModal).toHaveBeenCalledWith(
    "zec.global works again",
    "Go back to the default server, or stay on zec.rocks?",
    returnToOurServer,
    { label: "Stay on zec.rocks", action: stayOnServer },
    { label: "Go back to zec.global" },
  );
  expect(screen.queryByRole("dialog")).toBeNull();
});

test("Tests that the Offline switch takes the open wallet off its server", () => {
  show(ServerSelectionEnum.list, HEALTHY);
  fireEvent.click(tile());

  fireEvent.click(screen.getByRole("switch", { name: "Offline" }));

  expect(switchServer).toHaveBeenCalledWith("", ServerSelectionEnum.offline);
});

test("Tests that an Offline wallet says so, names no server, and goes back to our server in Automatic", () => {
  show(ServerSelectionEnum.offline, DEAD, wallet(ServerSelectionEnum.offline, ServerChainNameEnum.mainChainName, ""));

  expect(screen.getByText("Offline")).toBeInTheDocument();
  expect(dotHealth()).toBe("unknown");
  fireEvent.click(tile());
  expect(screen.getByText("Zingo isn't connecting to any server")).toBeInTheDocument();
  expect(screen.queryByText(/has not answered/)).toBeNull();

  fireEvent.click(screen.getByRole("switch", { name: "Offline" }));

  expect(switchServer).toHaveBeenCalledWith("https://zec.global:443", ServerSelectionEnum.auto);
});

test("Tests that leaving Offline on a network with no server of ours asks for a typed one in the same panel", () => {
  show(
    ServerSelectionEnum.offline,
    DEAD,
    wallet(ServerSelectionEnum.offline, ServerChainNameEnum.regtestChainName, ""),
  );
  fireEvent.click(tile());

  fireEvent.click(screen.getByRole("switch", { name: "Offline" }));

  expect(switchServer).not.toHaveBeenCalled();
  expect(mockNavigate).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText("Server URI"), { target: { value: "http://127.0.0.1:9067" } });
  fireEvent.click(screen.getByRole("button", { name: "Use this server" }));
  expect(switchServer).toHaveBeenCalledWith("http://127.0.0.1:9067", ServerSelectionEnum.custom);
});
