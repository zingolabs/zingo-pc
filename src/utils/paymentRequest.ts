import { Base64 } from "js-base64";

/**
 * A ZIP 321 payment request for one of this wallet's addresses: the `zcash:`
 * link another wallet opens, or scans, with the address, the amount and the
 * memo already filled in. The reader side is `parseZcashURITargets`.
 */

/** A Zcash memo holds 512 bytes. */
export const PAYMENT_REQUEST_MEMO_MAX_BYTES = 512;

/**
 * A title is a line of text over the code, not a letter: longer ones wrap into
 * a block and make the code denser to scan, since it rides in the link.
 */
export const PAYMENT_REQUEST_TITLE_MAX_CHARS = 80;

const MAX_ZEC = 21_000_000;
const AMOUNT_PATTERN = /^\d+(\.\d{1,8})?$/;

/** What is wrong with a field, as a code the screen words in the user's language. */
export type PaymentRequestError =
  | "amount-format"
  | "amount-zero"
  | "amount-large"
  | "memo-transparent"
  | "memo-long"
  | "title-long";

export type PaymentRequestErrors = {
  titleError: PaymentRequestError | null;
  amountError: PaymentRequestError | null;
  memoError: PaymentRequestError | null;
};

const memoBytes = (memo: string): number => new TextEncoder().encode(memo).length;

/**
 * What stops these fields from making a request. The amount is optional; given,
 * it is in ZEC, as the user types it: digits, at most eight decimals, above
 * zero. A memo only rides to a shielded address; ZIP 321 forbids one on a
 * transparent address.
 */
export function validatePaymentRequest(args: {
  title?: string;
  amount: string;
  memo: string;
  allowsMemo: boolean;
}): PaymentRequestErrors {
  const amount = args.amount.trim();
  let amountError: PaymentRequestError | null = null;
  if (amount === "") {
    amountError = null;
  } else if (!AMOUNT_PATTERN.test(amount)) {
    amountError = "amount-format";
  } else if (Number(amount) <= 0) {
    amountError = "amount-zero";
  } else if (Number(amount) > MAX_ZEC) {
    amountError = "amount-large";
  }

  let memoError: PaymentRequestError | null = null;
  if (args.memo !== "" && !args.allowsMemo) {
    memoError = "memo-transparent";
  } else if (memoBytes(args.memo) > PAYMENT_REQUEST_MEMO_MAX_BYTES) {
    memoError = "memo-long";
  }

  const titleError: PaymentRequestError | null =
    (args.title ?? "").trim().length > PAYMENT_REQUEST_TITLE_MAX_CHARS ? "title-long" : null;

  return { titleError, amountError, memoError };
}

/**
 * The amount as ZIP 321 writes it: no leading zeros, no trailing decimal
 * zeros, no exponent.
 */
function normaliseAmount(amount: string): string {
  const [whole, fraction = ""] = amount.trim().split(".");
  const wholePart = whole.replace(/^0+(?=\d)/, "");
  const fractionPart = fraction.replace(/0+$/, "");
  return fractionPart ? `${wholePart}.${fractionPart}` : wholePart;
}

/**
 * The `zcash:` link for a request the fields above accept. The memo is
 * base64url without padding, as ZIP 321 requires. The message is ZIP 321's
 * text for the payer's wallet to show, percent-encoded. Empty ones, the amount
 * too, are left out: the payer's wallet then asks for what is missing.
 */
export function buildPaymentRequestUri(args: {
  address: string;
  amount: string;
  memo?: string;
  message?: string;
}): string {
  const params: string[] = [];
  if (args.amount.trim()) params.push(`amount=${normaliseAmount(args.amount)}`);
  if (args.memo) params.push(`memo=${Base64.encodeURI(args.memo)}`);
  const message = args.message?.trim();
  if (message) params.push(`message=${encodeURIComponent(message)}`);
  return params.length > 0 ? `zcash:${args.address}?${params.join("&")}` : `zcash:${args.address}`;
}
