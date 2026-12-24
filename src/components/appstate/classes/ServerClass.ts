import { ServerChainNameEnum } from "../enums/ServerChainNameEnum";

export default class ServerClass {
  uri: string;
  chain_name: ServerChainNameEnum;
  latency: number | null;
  default: boolean;
  obsolete: boolean;
  // A zingod server Zingo recommends, pinned on top of the server lists.
  recommended?: boolean;

  constructor(uri: string, chain_name: ServerChainNameEnum) {
    this.uri = uri;
    this.chain_name = chain_name;
    this.latency = null;
    this.default = false;
    this.obsolete = false;
  }
}
