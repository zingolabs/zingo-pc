import { ServerSelectionEnum, WalletType } from "../components/appstate";

/** Whether the user chose no server for this wallet: nothing that needs one is asked or offered. */
export const isOffline = (wallet: Pick<WalletType, "selection"> | null | undefined): boolean =>
  wallet?.selection === ServerSelectionEnum.offline;

export default isOffline;
