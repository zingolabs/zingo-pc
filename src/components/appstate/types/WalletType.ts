import { CreationTypeEnum } from "../enums/CreationTypeEnum";
import { PerformanceLevelEnum } from "../enums/PerformanceLevelEnum";
import { ServerChainNameEnum } from "../enums/ServerChainNameEnum";
import { ServerSelectionEnum } from "../enums/ServerSelectionEnum";

/** The names the user gave to addresses of one wallet, by address. */
export type AddressTags = Record<string, { label: string }>;

export interface WalletType {
  id: number;
  fileName: string;
  alias: string;
  chain_name: ServerChainNameEnum;
  creationType: CreationTypeEnum;
  // new fields
  uri: string;
  selection: ServerSelectionEnum;
  performanceLevel: PerformanceLevelEnum;
  /**
   * The file this wallet was last opened from. Kept to say where a wallet
   * that cannot be found was before, never to open it: zingolib resolves the
   * path.
   */
  lastKnownPath?: string;
  /**
   * False for a wallet created here whose seed was not yet written down and
   * checked; true once it was, or when it was restored from a seed. Absent on
   * view-only wallets and on those from before the check existed.
   */
  backedUp?: boolean;
  /** The total in ZEC the wallet last read, for the wallet list. Written only through `wallets:setSavedBalance`. */
  savedBalance?: number;
  /** Written only through `wallets:setAddressTags`; an update keeps the stored ones. */
  addressTags?: AddressTags;
  /** Where the user placed it among the wallets of its network. Written only through `wallets:setOrder`. */
  order?: number;
  /**
   * Its newest unified address no swap made, which the recipient picker offers
   * while another wallet is open. Written only through main (public/savedAddress.js).
   */
  savedAddress?: string;
}
