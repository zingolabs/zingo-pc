import { AddressBookEntryClass, ServerChainNameEnum } from "../appstate";

/** Whether `entry` belongs to `chain`. A contact saved before entries carried a chain is a mainnet one. */
export const onChain = (entry: AddressBookEntryClass, chain: ServerChainNameEnum | "" | undefined): boolean =>
  (entry.chain ?? ServerChainNameEnum.mainChainName) === chain;
