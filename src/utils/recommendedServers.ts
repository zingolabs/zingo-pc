import { ServerChainNameEnum, ServerClass } from "../components/appstate";
import serverUrisList from "./serverUrisList";

/** The recommended (zingod) servers of a chain, from the static list, minus `avoided`. */
export const recommendedServers = (chain: ServerChainNameEnum, avoided: string[] = []): ServerClass[] =>
  serverUrisList().filter(
    (s: ServerClass) => s.recommended && !s.obsolete && s.chain_name === chain && !avoided.includes(s.uri),
  );

/** `servers` with the chain's recommended ones first, each listed once. */
export const withRecommended = (
  chain: ServerChainNameEnum,
  servers: ServerClass[],
  avoided: string[] = [],
): ServerClass[] => {
  const recommended: ServerClass[] = recommendedServers(chain, avoided);
  const uris = new Set(recommended.map((s: ServerClass) => s.uri));
  return [...recommended, ...servers.filter((s: ServerClass) => !uris.has(s.uri))];
};

/** The registry's servers, then the chain's static servers the registry lacks, each listed once. */
export const withStatic = (chain: ServerChainNameEnum, live: ServerClass[]): ServerClass[] => {
  const uris = new Set(live.map((s: ServerClass) => s.uri));
  return [
    ...live,
    ...serverUrisList().filter((s: ServerClass) => !s.obsolete && s.chain_name === chain && !uris.has(s.uri)),
  ];
};

/** The chain's default server, which is ours, or undefined for a chain without one. */
export const defaultServerUri = (chain: ServerChainNameEnum): string | undefined =>
  serverUrisList().find((s: ServerClass) => s.chain_name === chain && s.default && !s.obsolete)?.uri;
