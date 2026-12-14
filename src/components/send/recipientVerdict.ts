import { AddressKindEnum, ServerChainNameEnum } from "../appstate";
import Utils from "../../utils/utils";

/** The longest memo, its reply-to line included. */
export const MAX_MEMO_LENGTH: number = 511;

/** One recipient as the Send screen and Quick send check it. */
export type RecipientVerdict = {
  addressKind?: AddressKindEnum;
  /** 0 with nothing typed, 1 for an address of this network, -1 otherwise. */
  addressIsValid: number;
  /** An i18n key, or null. */
  amountError: string | null;
  /** An i18n key, or null. */
  memoError: string | null;
  /** Only Sapling and unified addresses take a memo. */
  memoAllowed: boolean;
  /** What the row reports to the batch: ready to be quoted. */
  valid: boolean;
};

/** Checks the address with the wallet, then the amount against `fromAmount` and the memo's length. */
export async function recipientVerdict(args: {
  to: string;
  amount: number;
  memo: string;
  memoReplyTo?: string;
  fromAmount: number;
  chain: "" | ServerChainNameEnum;
}): Promise<RecipientVerdict> {
  const { to, amount, memo, memoReplyTo = "", fromAmount, chain } = args;
  const addressKind: AddressKindEnum | undefined = await Utils.getAddressKind(to, chain);
  const memoAllowed: boolean = addressKind === AddressKindEnum.sapling || addressKind === AddressKindEnum.unified;
  const addressIsValid: number = !to ? 0 : addressKind !== undefined ? 1 : -1;

  let amountError: string | null = null;
  if (amount) {
    if (amount < 0) amountError = "sendscreen.amount-negative";
    if (amount > fromAmount) amountError = "sendscreen.amount-over";
    if (amount < 10 ** -8) amountError = "sendscreen.amount-small";
    const s = amount.toString().split(".");
    if (s && s.length > 1 && s[1].length > 8) amountError = "sendscreen.amount-decimals";
  }
  if (isNaN(amount)) amountError = "sendscreen.amount-empty";

  const memoError: string | null = (memo + memoReplyTo).length > MAX_MEMO_LENGTH ? "sendscreen.memo-too-long" : null;

  return {
    addressKind,
    addressIsValid,
    amountError,
    memoError,
    memoAllowed,
    valid: addressIsValid === 1 && amountError === null && memoError === null && fromAmount >= 0,
  };
}
