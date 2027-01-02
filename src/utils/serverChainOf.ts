import { native } from "../electronBridge";

/** The network the server at `uri` says it is on, or null when it does not answer. */
export const serverChainOf = async (uri: string): Promise<string | null> => {
  try {
    const info: { chain_name?: string } = JSON.parse(await native.get_lightd_info_server(uri));
    return info.chain_name || null;
  } catch {
    return null;
  }
};

export default serverChainOf;
