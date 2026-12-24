import { ServerChainNameEnum, ServerClass } from "../components/appstate";
import { native } from "../electronBridge";
import fetchServerList from "./fetchServerList";
import pickRotationTarget, { rotationCandidates } from "./pickRotationTarget";

jest.mock("../electronBridge");
jest.mock("./fetchServerList");

const liveList = fetchServerList as jest.MockedFunction<typeof fetchServerList>;
const tip = native.get_latest_block_server as jest.Mock;

const MAIN = ServerChainNameEnum.mainChainName;
const TEST = ServerChainNameEnum.testChainName;
const ZINGOD = "https://zec.global:443";

const server = (uri: string, chain = MAIN): ServerClass => ({
  uri,
  chain_name: chain,
  latency: null,
  default: false,
  obsolete: false,
});

/** Servers that answer, each with its height and delay in ms; every other server fails at once. */
const answering = (servers: Record<string, [height: number, ms: number]>) =>
  tip.mockImplementation(
    (uri: string) =>
      new Promise((resolve, reject) => {
        const answer = servers[uri];
        if (!answer) return reject(new Error("down"));
        setTimeout(() => resolve(String(answer[0])), answer[1]);
      }),
  );

beforeEach(() => {
  liveList.mockReset().mockResolvedValue([]);
  tip.mockReset();
  answering({});
});

test("Tests that ours is offered when it answers up to date, even when another is faster", async () => {
  liveList.mockResolvedValue([server("https://one.zec.rocks:443")]);
  answering({ [ZINGOD]: [3000000, 40], "https://one.zec.rocks:443": [3000000, 1] });

  expect(await pickRotationTarget(MAIN, ["https://zec.rocks:443"])).toBe(ZINGOD);
});

test("Tests that the quickest up-to-date server is offered when ours does not answer", async () => {
  liveList.mockResolvedValue([server("https://one.zec.rocks:443"), server("https://two.zec.rocks:443")]);
  answering({ "https://one.zec.rocks:443": [3000000, 40], "https://two.zec.rocks:443": [3000000, 1] });

  expect(await pickRotationTarget(MAIN, [])).toBe("https://two.zec.rocks:443");
});

test("Tests that a server more than five blocks behind the highest seen is never offered, however fast", async () => {
  liveList.mockResolvedValue([server("https://one.zec.rocks:443"), server("https://two.zec.rocks:443")]);
  answering({ "https://one.zec.rocks:443": [3000000, 40], "https://two.zec.rocks:443": [2999994, 1] });

  expect(await pickRotationTarget(MAIN, [])).toBe("https://one.zec.rocks:443");
});

test("Tests that ours is passed over when it is behind", async () => {
  liveList.mockResolvedValue([server("https://one.zec.rocks:443")]);
  answering({ [ZINGOD]: [2999990, 1], "https://one.zec.rocks:443": [3000000, 40] });

  expect(await pickRotationTarget(MAIN, [])).toBe("https://one.zec.rocks:443");
});

// Each rotation adds to the rejected list, so rotating twice keeps moving
// forward instead of bouncing back to the first server.
test("Tests that no rejected server is offered when it answers best", async () => {
  liveList.mockResolvedValue([server("https://one.zec.rocks:443"), server("https://two.zec.rocks:443")]);
  answering({
    [ZINGOD]: [3000000, 1],
    "https://one.zec.rocks:443": [3000000, 1],
    "https://two.zec.rocks:443": [3000000, 30],
  });

  expect(await pickRotationTarget(MAIN, [ZINGOD, "https://one.zec.rocks:443"])).toBe("https://two.zec.rocks:443");
});

test("Tests that a static server the registry lacks is offered when it is the one answering", async () => {
  liveList.mockResolvedValue([server("https://one.zec.rocks:443")]);
  answering({ "https://eu.zec.rocks:443": [3000000, 5] });

  expect(await pickRotationTarget(MAIN, [])).toBe("https://eu.zec.rocks:443");
});

test("Tests that only the wallet's chain is offered when its default is rejected", async () => {
  answering({ "https://testnet.zec.rocks:443": [4774700, 5], "https://one.zec.rocks:443": [3000000, 1] });

  expect(await pickRotationTarget(TEST, ["https://testnet.zec.global:443"])).toBe("https://testnet.zec.rocks:443");
});

test("Tests that nothing is offered when no server answers", async () => {
  liveList.mockResolvedValue([server("https://one.zec.rocks:443")]);

  expect(await pickRotationTarget(MAIN, [])).toBeNull();
});

test("Tests that nothing is offered on a chain without servers", async () => {
  expect(await pickRotationTarget(ServerChainNameEnum.regtestChainName, ["http://127.0.0.1:9067"])).toBeNull();
});

test("Tests that the candidates are the recommended, the registry and then the static servers it lacks, without the rejected", async () => {
  liveList.mockResolvedValue([server("https://one.zec.rocks:443")]);

  const uris = (await rotationCandidates(MAIN, ["https://zec.rocks:443"])).map((s: ServerClass) => s.uri);

  expect(uris.slice(0, 2)).toEqual([ZINGOD, "https://one.zec.rocks:443"]);
  expect(uris).toContain("https://eu.zec.rocks:443");
  expect(uris).not.toContain("https://zec.rocks:443");
});

test("Tests that nothing is offered when every candidate trails the height the current server gave", async () => {
  liveList.mockResolvedValue([server("https://one.zec.rocks:443")]);
  answering({ [ZINGOD]: [2999990, 1], "https://one.zec.rocks:443": [2999990, 1] });

  expect(await pickRotationTarget(MAIN, ["https://zec.rocks:443"], 3000000)).toBeNull();
});
