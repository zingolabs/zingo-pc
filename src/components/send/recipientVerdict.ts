import { AddressKindEnum, ServerChainNameEnum } from "../appstate";
import Utils from "../../utils/utils";

/** The longest memo, its reply-to line included. */
export const MAX_MEMO_LENGTH: number = 511;

/** One recipient as the Send screen and Quick send check it. */
export type RecipientVerdict = {
  addressKind?: AddressKindEnum;
  /** 0 with nothing typed, 1 for an address this wallet can pay, -1 otherwise. */
  addressIsValid: number;
  /** An i18n key for an address of this network the wallet cannot pay, or null. */
  addressError: string | null;
  /** A unified address paid on its transparent receiver. */
  publicReceiver: boolean;
  /** That transparent receiver is a ZIP 273 post-quantum one. */
  pqReceiver: boolean;
  /** A unified address whose Sapling receiver is passed over for Ironwood. */
  legacyReceiver: boolean;
  /** An i18n key, or null. */
  amountError: string | null;
  /** An i18n key, or null. */
  memoError: string | null;
  /** Only a unified address paid on a shielded receiver takes a memo. */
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
  /** The chain tip an expiry height is checked against, 0 when unknown. */
  tip?: number;
}): Promise<RecipientVerdict> {
  const { to, amount, memo, memoReplyTo = "", fromAmount, chain, tip = 0 } = args;
  const info = await Utils.getAddressInfo(to, chain);
  const addressKind: AddressKindEnum | undefined = info?.kind;
  const receivers: string[] = info?.receivers ?? [];
  const expired: boolean =
    (info?.expiryHeight !== undefined && tip > 0 && tip >= info.expiryHeight) ||
    (info?.expiryTime !== undefined && Date.now() / 1000 >= info.expiryTime);
  const addressError: string | null =
    addressKind === AddressKindEnum.sapling ||
    (addressKind === AddressKindEnum.unified && receivers.length === 1 && receivers[0] === "sapling")
      ? "send.to-sapling"
      : addressKind === AddressKindEnum.unified && receivers.length === 0
        ? "send.to-unsupported"
        : expired
          ? "send.to-expired"
          : null;
  const publicReceiver: boolean =
    addressKind === AddressKindEnum.unified && !receivers.includes("orchard") && receivers.includes("transparent");
  const legacyReceiver: boolean =
    addressKind === AddressKindEnum.unified && receivers.includes("orchard") && receivers.includes("sapling");
  const pqReceiver: boolean = publicReceiver && info?.transparentReceiver === "pq_p2sh";
  const memoAllowed: boolean = addressKind === AddressKindEnum.unified && !publicReceiver;
  const addressIsValid: number = !to ? 0 : addressKind !== undefined && !addressError ? 1 : -1;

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
    addressError,
    publicReceiver,
    pqReceiver,
    legacyReceiver,
    amountError,
    memoError,
    memoAllowed,
    valid: addressIsValid === 1 && amountError === null && memoError === null && fromAmount >= 0,
  };
}
