import {
  CreationTypeEnum,
  PerformanceLevelEnum,
  ServerChainNameEnum,
  ServerSelectionEnum,
  WalletType,
} from "../components/appstate";
import { compareWalletOrder, placedIds, reorderedIds } from "./walletOrder";

const wallet = (id: number, chain_name: ServerChainNameEnum, order?: number): WalletType => ({
  id,
  fileName: `w${id}.dat`,
  alias: `W${id}`,
  chain_name,
  creationType: CreationTypeEnum.Seed,
  uri: "https://zec.global:443",
  selection: ServerSelectionEnum.auto,
  performanceLevel: PerformanceLevelEnum.High,
  ...(order === undefined ? {} : { order }),
});

const MAIN = ServerChainNameEnum.mainChainName;
const TEST = ServerChainNameEnum.testChainName;

describe("walletOrder", () => {
  it("Tests that unplaced wallets keep their creation order after the placed ones", () => {
    const sorted = [wallet(5, MAIN), wallet(2, MAIN), wallet(9, MAIN, 0)].sort(compareWalletOrder).map((w) => w.id);
    expect(sorted).toEqual([9, 2, 5]);
  });

  it("Tests that a move swaps a wallet with its neighbour in the same network only", () => {
    const wallets = [wallet(1, MAIN), wallet(2, TEST), wallet(3, MAIN), wallet(4, MAIN)];
    expect(reorderedIds(wallets, 4, "up")).toEqual([1, 4, 3]);
    expect(reorderedIds(wallets, 1, "down")).toEqual([3, 1, 4]);
  });

  it("Tests that no order comes back when the wallet is already at that end", () => {
    const wallets = [wallet(1, MAIN), wallet(3, MAIN)];
    expect(reorderedIds(wallets, 1, "up")).toBeNull();
    expect(reorderedIds(wallets, 3, "down")).toBeNull();
    expect(reorderedIds(wallets, 7, "up")).toBeNull();
  });

  it("Tests that a dropped wallet takes the target's place within its network, and never crosses networks", () => {
    const wallets = [wallet(1, MAIN), wallet(2, TEST), wallet(3, MAIN), wallet(4, MAIN)];
    expect(placedIds(wallets, 4, 1)).toEqual([4, 1, 3]);
    expect(placedIds(wallets, 1, 4)).toEqual([3, 4, 1]);
    expect(placedIds(wallets, 1, 2)).toBeNull();
    expect(placedIds(wallets, 1, 1)).toBeNull();
  });
});
