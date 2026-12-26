import { CreationTypeEnum, WalletType } from "../appstate";
import { compareWalletOrder } from "../../utils/walletOrder";
import type { OtherWallet } from "./ContactPicker";

/** The wallets of the open one's network that have a saved address, in the user's order. */
export const otherWalletsOf = (wallets: WalletType[], current: WalletType | null): OtherWallet[] =>
  !current
    ? []
    : wallets
        .filter((w) => w.id !== current.id && w.chain_name === current.chain_name && !!w.savedAddress)
        .sort(compareWalletOrder)
        .map((w) => ({
          id: w.id,
          name: w.alias,
          address: w.savedAddress as string,
          viewOnly: w.creationType === CreationTypeEnum.Ufvk,
        }));

/** The name of the user's other wallet of this network whose saved address this is. */
export const walletNameOf = (wallets: WalletType[], current: WalletType | null, address: string): string | undefined =>
  otherWalletsOf(wallets, current).find((w) => w.address === address)?.name;
