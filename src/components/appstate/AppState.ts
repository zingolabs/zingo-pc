import TotalBalanceClass from "./classes/TotalBalanceClass";
import type { SwapDirectionEnum } from "../../swap/enums/SwapDirectionEnum";
import type { SwapRecordType } from "../../swap/types/SwapRecordType";
import ValueTransferClass from "./classes/ValueTransferClass";
import SendPageStateClass from "./classes/SendPageStateClass";
import FetchErrorClass from "./classes/FetchErrorClass";
import ConfirmModalClass from "./classes/ConfirmModalClass";
import ErrorModalClass from "./classes/ErrorModalClass";
import AddressUnifiedClass from "./classes/UnifiedAddressClass";
import AddressTransparentClass from "./classes/TransparentAddressClass";
import AddressBookEntryClass from "./classes/AddressBookEntryClass";
import InfoClass from "./classes/InfoClass";
import { DEFAULT_FIAT, FiatCode, FiatValue } from "../../price/fiatCurrencies";
import { SyncStatusType } from "./types/SyncStatusType";
import { MixnetView, UNKNOWN_MIXNET_VIEW } from "../../rpc/components/mixnetPresenter";
import { INITIAL_SERVER_HEALTH, ServerHealthState } from "../../rpc/components/serverHealth";
import { ZcashURITarget } from "../../utils/uris";
import { WalletType } from "./types/WalletType";
import { BlockExplorerEnum } from "./enums/BlockExplorerEnum";
import { ServerSelectionEnum } from "./enums/ServerSelectionEnum";
import type { ServerChainNameEnum } from "./enums/ServerChainNameEnum";

/**
 * A swap handed to the Swap screen: from the Address Book, a contact's chain
 * and address; from an expired or failed swap, the same swap again, with its
 * exact asset and amount; from the Dashboard's Quick Swap, an asset and an
 * amount with no address.
 */
export type SwapToType = {
  address: string;
  swapChain: string;
  direction: SwapDirectionEnum;
  /** The exact asset, when more than the chain is known. */
  swapKitId?: string;
  /** The amount sold, in display units. */
  amount?: string;
};

export default class AppState {
  // The total confirmed and unconfirmed balance in this wallet
  totalBalance: TotalBalanceClass;

  // List of all addresses in the wallet
  addressesUnified: AddressUnifiedClass[];
  addressesTransparent: AddressTransparentClass[];

  // List of Address / Label pairs
  addressBook: AddressBookEntryClass[];

  // List of all T and Z ValueTransfer
  valueTransfers: ValueTransferClass[];

  // List of all T and Z ValueTransfer for messages
  messages: ValueTransferClass[];

  // The state of the send page, as the user constructs a transaction
  sendPageState: SendPageStateClass;

  // getinfo result
  info: InfoClass;

  // Error modal data
  errorModal: ErrorModalClass;

  // Config modal data
  confirmModal: ConfirmModalClass;

  // if the wallet is from seed or from VK
  readOnly: boolean;

  // list of servers with the latency calculated at launch

  // general error of some fetching command
  fetchError: FetchErrorClass;

  // syncing general progress
  syncingStatus: SyncStatusType;
  verificationProgress: number | null;

  // current wallet
  currentWallet: WalletType | null;

  // current wallet Open Error
  currentWalletOpenError: string;

  // list of wallets
  wallets: WalletType[];

  birthday: number;

  // pools
  orchardPool: boolean;
  saplingPool: boolean;
  transparentPool: boolean;

  // A contact the user chose to swap to, handed from the Address Book to the
  // Swap screen. Null once the screen has consumed it, so returning to Swap
  // later does not silently refill a field the user cleared.
  // A contact handed to the Swap screen, and which side of the swap it takes:
  // outbound it is where the bought asset goes, inbound where the sold asset
  // comes back to on a refund.
  swapToState: SwapToType | null;

  // props to context
  openErrorModal: (t: string, b: string | JSX.Element) => void;
  closeErrorModal: () => void;
  openConfirmModal: (
    t: string,
    b: string | JSX.Element,
    a: () => void,
    alternate?: { label: string; action: () => void },
    action?: { label: string; danger?: boolean },
  ) => void;
  closeConfirmModal: () => void;
  setSendTo: (t: ZcashURITarget | ZcashURITarget[]) => void;
  calculateShieldFee: () => Promise<number>;
  // Why the last shielding quote gave no fee, empty when it gave one. A
  // refusal here is often an ordinary state — a wallet that cannot quote yet —
  // and it used to be swallowed: no fee means no button, and the screen simply
  // lost the button with nothing said anywhere.
  shieldQuoteReason: string;
  handleShieldButton: () => void;
  // Files a contact. Every screen that saves one asks for its name in place,
  // with the Save contact dialog, rather than sending the user to the Address
  // Book.
  addAddressBookEntry: (
    label: string,
    address: string,
    chain: ServerChainNameEnum,
    swapChain?: string,
    znsAlias?: string,
  ) => void;
  setSwapTo: (t: SwapToType | null) => void;
  /** Amounts masked on every screen; for this session only. */
  discreet: boolean;
  setDiscreet: (on: boolean) => void;
  /** Deletes a swap, and the tag of the address it made with it. */
  removeSwapRecord: (record: SwapRecordType) => Promise<void>;

  // Current USD price per ZEC. Fetched by RPC.getZecPrice on the 5s
  // scheduler, over the mixnet only (ADR 0024 arc 6): the fetch refuses
  // until Mixnet Mode is ready and never touches clearnet. Lives at the
  // top level (not inside InfoClass) because the periodic info-refresh
  // rebuilds InfoClass and would otherwise clobber the price between
  // cycles. 0 means "no price available right now" — all USD displays
  // render `--` in that case.
  zecPrice: number;

  /** ZEC's current price in the chosen currency. */
  fiat: FiatValue;
  setFiatCurrency: (currency: FiatCode) => void;

  // The screen projection of Mixnet Mode (ADR 0024): drives the header icon
  // and the fail-closed send gate. Defaults to the unknown (blocked) view
  // until the first status poll.
  mixnetView: MixnetView;
  serverHealth: ServerHealthState;
  rotateServer: () => void;
  switchServer: (uri: string, selection?: ServerSelectionEnum) => void | Promise<void>;
  /** Hand the choice of server back to the wallet, keeping the one in use. */
  delegateServerChoice: () => void;
  reopenWallet: () => void;
  avoidedServers: string[];
  /** Back on our server in Auto, once the user says so. */
  returnToOurServer: () => void;
  /** The user stays on the server in use: our server is not offered again this session. */
  stayOnServer: () => void;

  // block explorer selected. Type is the enum (not a literal) so a custom
  // value can be assigned and the type narrows cleanly.
  blockExplorerMainnetTransaction: BlockExplorerEnum;
  blockExplorerTestnetTransaction: BlockExplorerEnum;
  blockExplorerMainnetAddress: BlockExplorerEnum;
  blockExplorerTestnetAddress: BlockExplorerEnum;
  blockExplorerMainnetTransactionCustom: string;
  blockExplorerTestnetTransactionCustom: string;
  blockExplorerMainnetAddressCustom: string;
  blockExplorerTestnetAddressCustom: string;
  setBlockExplorer: (be: any) => void;

  constructor() {
    this.totalBalance = new TotalBalanceClass();
    this.addressesUnified = [] as AddressUnifiedClass[];
    this.addressesTransparent = [] as AddressTransparentClass[];
    this.addressBook = [] as AddressBookEntryClass[];
    this.valueTransfers = [] as ValueTransferClass[];
    this.messages = [] as ValueTransferClass[];
    this.errorModal = new ErrorModalClass();
    this.confirmModal = new ConfirmModalClass();
    this.sendPageState = new SendPageStateClass();
    this.info = new InfoClass();
    this.syncingStatus = {} as SyncStatusType;
    this.verificationProgress = null;
    this.readOnly = false;
    this.fetchError = {} as FetchErrorClass;
    this.currentWallet = {} as WalletType;
    this.currentWalletOpenError = "";
    this.wallets = [] as WalletType[];
    this.birthday = 0;
    this.orchardPool = true;
    this.saplingPool = true;
    this.transparentPool = true;
    this.swapToState = null;
    this.openErrorModal = () => {};
    this.closeErrorModal = () => {};
    this.openConfirmModal = () => {};
    this.closeConfirmModal = () => {};
    this.setSendTo = () => {};
    this.calculateShieldFee = async () => 0;
    this.shieldQuoteReason = "";
    this.handleShieldButton = () => {};
    this.addAddressBookEntry = () => {};
    this.setSwapTo = () => {};
    this.discreet = false;
    this.setDiscreet = () => {};
    this.removeSwapRecord = async () => {};
    this.zecPrice = 0;
    this.fiat = { currency: DEFAULT_FIAT, price: 0 };
    this.setFiatCurrency = () => {};
    this.mixnetView = UNKNOWN_MIXNET_VIEW;
    this.serverHealth = INITIAL_SERVER_HEALTH;
    this.rotateServer = () => {};
    this.switchServer = () => {};
    this.delegateServerChoice = () => {};
    this.reopenWallet = () => {};
    this.avoidedServers = [];
    this.returnToOurServer = () => {};
    this.stayOnServer = () => {};
    this.blockExplorerMainnetTransaction = BlockExplorerEnum.Zcashexplorer;
    this.blockExplorerTestnetTransaction = BlockExplorerEnum.Zcashexplorer;
    this.blockExplorerMainnetAddress = BlockExplorerEnum.Zcashexplorer;
    this.blockExplorerTestnetAddress = BlockExplorerEnum.Zcashexplorer;
    this.blockExplorerMainnetTransactionCustom = "";
    this.blockExplorerTestnetTransactionCustom = "";
    this.blockExplorerMainnetAddressCustom = "";
    this.blockExplorerTestnetAddressCustom = "";
    this.setBlockExplorer = () => {};
  }
}
