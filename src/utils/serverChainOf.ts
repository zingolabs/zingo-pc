import { probeServer } from "./probeServer";

/** The network the server at `uri` says it is on, or null when it does not answer. */
export const serverChainOf = async (uri: string): Promise<string | null> => {
  const result = await probeServer(uri);
  return result.ok && result.value.outcome === "verified" ? result.value.chainName || null : null;
};

export default serverChainOf;
