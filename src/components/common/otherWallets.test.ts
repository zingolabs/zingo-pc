import { CreationTypeEnum, ServerChainNameEnum, WalletType } from "../appstate";
import { otherWalletsOf, walletNameOf } from "./otherWallets";

const wallet = (id: number, extra: Partial<WalletType> = {}): WalletType =>
  ({
    id,
    fileName: `zingo-wallet-${id}.dat`,
    alias: `W${id}`,
    chain_name: ServerChainNameEnum.mainChainName,
    creationType: CreationTypeEnum.Seed,
    savedAddress: `u1w${id}`,
    ...extra,
  }) as WalletType;

describe("otherWalletsOf", () => {
  it("Tests that it offers the network's other wallets with a saved address, in the user's order, when a wallet is open", () => {
    const wallets = [
      wallet(1),
      wallet(2, { order: 1 }),
      wallet(3, { order: 0, creationType: CreationTypeEnum.Ufvk }),
      wallet(4, { savedAddress: undefined }),
      wallet(5, { chain_name: ServerChainNameEnum.testChainName }),
    ];
    expect(otherWalletsOf(wallets, wallets[0])).toEqual([
      { id: 3, name: "W3", address: "u1w3", viewOnly: true },
      { id: 2, name: "W2", address: "u1w2", viewOnly: false },
    ]);
  });

  it("Tests that it offers nothing when no wallet is open", () => {
    expect(otherWalletsOf([wallet(1)], null)).toEqual([]);
  });
});

describe("walletNameOf", () => {
  it("Tests that an address is named after the other wallet that offers it, and the open one is not", () => {
    const wallets = [wallet(1), wallet(2)];
    expect(walletNameOf(wallets, wallets[0], "u1w2")).toBe("W2");
    expect(walletNameOf(wallets, wallets[0], "u1w1")).toBeUndefined();
  });
});
