import { ServerChainNameEnum, ServerClass } from "../components/appstate";
import selectFastestServer from "./selectFastestServer";
import { pickRecommended, recommendedServers, withRecommended, withStatic } from "./recommendedServers";

jest.mock("../electronBridge");
jest.mock("./selectFastestServer");

const race = selectFastestServer as jest.MockedFunction<typeof selectFastestServer>;
const ZAINO = "https://zec.global:443";

const server = (uri: string): ServerClass => ({
  uri,
  chain_name: ServerChainNameEnum.mainChainName,
  latency: null,
  default: false,
  obsolete: false,
});

beforeEach(() => {
  race.mockReset().mockResolvedValue(null);
});

test("each network recommends its Zaino server, the default on mainnet", () => {
  const [zaino] = recommendedServers(ServerChainNameEnum.mainChainName);
  expect(zaino.uri).toBe(ZAINO);
  expect(zaino.default).toBe(true);
  expect(recommendedServers(ServerChainNameEnum.testChainName).map((s: ServerClass) => s.uri)).toEqual([
    "https://testnet.zec.global:443",
  ]);
});

test("a recommended server the user moved away from is not recommended", () => {
  expect(recommendedServers(ServerChainNameEnum.mainChainName, [ZAINO])).toEqual([]);
});

test("picks the recommended server when it answers, and nothing when it does not", async () => {
  race.mockImplementation(async (servers: ServerClass[]) => servers[0] ?? null);
  expect(await pickRecommended(ServerChainNameEnum.mainChainName)).toBe(ZAINO);

  race.mockResolvedValue(null);
  expect(await pickRecommended(ServerChainNameEnum.mainChainName)).toBeNull();
});

test("lists the recommended server first, once", () => {
  const listed = withRecommended(ServerChainNameEnum.mainChainName, [
    server("https://one.zec.rocks:443"),
    server(ZAINO),
  ]);
  expect(listed.map((s: ServerClass) => s.uri)).toEqual([ZAINO, "https://one.zec.rocks:443"]);
});

test("lists the static servers after the registry's, once, and only the chain's", () => {
  const listed = withStatic(ServerChainNameEnum.mainChainName, [
    server("https://registry.example:443"),
    server("https://eu.zec.rocks:443"),
  ]).map((s: ServerClass) => s.uri);
  expect(listed.slice(0, 2)).toEqual(["https://registry.example:443", "https://eu.zec.rocks:443"]);
  expect(listed.filter((uri: string) => uri === "https://eu.zec.rocks:443")).toHaveLength(1);
  expect(listed).toContain("https://zec.rocks:443");
  expect(listed).not.toContain("https://testnet.zec.rocks:443");
  expect(listed).not.toContain("https://lwd1.zcash-infra.com:9067");
});
