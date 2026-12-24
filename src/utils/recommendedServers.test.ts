import { ServerChainNameEnum, ServerClass } from "../components/appstate";
import { defaultServerUri, recommendedServers, withRecommended, withStatic } from "./recommendedServers";
import serverUrisList from "./serverUrisList";

jest.mock("../electronBridge");

const ZINGOD = "https://zec.global:443";

const server = (uri: string): ServerClass => ({
  uri,
  chain_name: ServerChainNameEnum.mainChainName,
  latency: null,
  default: false,
  obsolete: false,
});

test("each network recommends its zingod server, the default on mainnet", () => {
  const [zingod] = recommendedServers(ServerChainNameEnum.mainChainName);
  expect(zingod.uri).toBe(ZINGOD);
  expect(zingod.default).toBe(true);
  expect(recommendedServers(ServerChainNameEnum.testChainName).map((s: ServerClass) => s.uri)).toEqual([
    "https://testnet.zec.global:443",
  ]);
});

test("a recommended server the user moved away from is not recommended", () => {
  expect(recommendedServers(ServerChainNameEnum.mainChainName, [ZINGOD])).toEqual([]);
});

test("lists the recommended server first, once", () => {
  const listed = withRecommended(ServerChainNameEnum.mainChainName, [
    server("https://one.zec.rocks:443"),
    server(ZINGOD),
  ]);
  expect(listed.map((s: ServerClass) => s.uri)).toEqual([ZINGOD, "https://one.zec.rocks:443"]);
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

test.each([ServerChainNameEnum.mainChainName, ServerChainNameEnum.testChainName])(
  "Tests that %s has exactly one default server, ours, among one or more recommended ones",
  (chain) => {
    const defaults = serverUrisList().filter((s: ServerClass) => s.chain_name === chain && s.default && !s.obsolete);
    expect(defaults).toHaveLength(1);
    expect(defaults[0].recommended).toBe(true);
    expect(defaultServerUri(chain)).toBe(defaults[0].uri);
    expect(recommendedServers(chain).length).toBeGreaterThanOrEqual(1);
  },
);
