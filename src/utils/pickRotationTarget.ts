import { ServerChainNameEnum, ServerClass } from "../components/appstate";
import { native } from "../electronBridge";
import fetchServerList from "./fetchServerList";
import { defaultServerUri, withRecommended, withStatic } from "./recommendedServers";

// A rotation is the user waiting on a click, not a launch settling in, so it
// gives up on a silent server sooner.
const ROTATION_PROBE_MS = 5 * 1000;

/** The most blocks a server may trail the highest one seen and still count as up to date, as in zingo-mobile. */
export const MAX_BEHIND_BLOCKS = 5;

type Measured = { uri: string; latency: number | null; height: number };

/**
 * Where the wallet could move, excluding everything already rejected: the
 * recommended servers, the registry, then the static servers it lacks. Cheap:
 * the registry read is served from the main-process cache and nothing is
 * probed, so a caller can ask before offering the user a choice.
 */
export const rotationCandidates = async (
  chainName: ServerChainNameEnum,
  rejected: string[],
): Promise<ServerClass[]> => {
  const live: ServerClass[] = await fetchServerList(chainName);
  return withRecommended(chainName, withStatic(chainName, live), rejected).filter(
    (s: ServerClass) => !rejected.includes(s.uri),
  );
};

/** One tip request: its round trip and the height, or no latency when it does not answer in time. */
const measure = async (uri: string): Promise<Measured> => {
  const start: number = Date.now();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const expiry = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), ROTATION_PROBE_MS);
  });
  const answer: string | null = await Promise.race([native.get_latest_block_server(uri).catch(() => null), expiry]);
  clearTimeout(timer);
  const height: number = Number(answer) || 0;
  return answer && height > 0 ? { uri, latency: Date.now() - start, height } : { uri, latency: null, height: 0 };
};

/**
 * The server to move to, as zingo-mobile's health sheet offers it: ours when
 * it answers up to date, else the quickest one that does, never one of
 * `rejected` and never another chain's. The tip is the highest block any of
 * them, or `tip`, gave. Null when none does.
 */
const pickRotationTarget = async (
  chainName: ServerChainNameEnum,
  rejected: string[],
  tip: number = 0,
): Promise<string | null> => {
  const ours: string | undefined = defaultServerUri(chainName);
  const pool: string[] = [
    ...new Set([...(ours ? [ours] : []), ...(await rotationCandidates(chainName, rejected)).map((s) => s.uri)]),
  ].filter((uri: string) => !rejected.includes(uri));
  const measured: Measured[] = await Promise.all(pool.map(measure));
  const reference: number = Math.max(tip, ...measured.map((m: Measured) => m.height));
  const fit: Measured[] = measured
    .filter((m: Measured) => m.latency !== null && m.height >= reference - MAX_BEHIND_BLOCKS)
    .sort((a: Measured, b: Measured) => (a.latency ?? 0) - (b.latency ?? 0));
  return (fit.find((m: Measured) => m.uri === ours) ?? fit[0])?.uri ?? null;
};

export default pickRotationTarget;
