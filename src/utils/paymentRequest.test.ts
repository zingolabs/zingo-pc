import {
  buildPaymentRequestUri,
  validatePaymentRequest,
  PAYMENT_REQUEST_MEMO_MAX_BYTES,
  PAYMENT_REQUEST_TITLE_MAX_CHARS,
} from "./paymentRequest";

const valid = { amount: "1", memo: "", allowsMemo: true };

describe("validatePaymentRequest", () => {
  it("accepts an amount in ZEC with up to eight decimals", () => {
    expect(validatePaymentRequest({ ...valid, amount: "0.00000001" }).amountError).toBeNull();
    expect(validatePaymentRequest({ ...valid, amount: "12.5" }).amountError).toBeNull();
  });

  // A request without an amount leaves it to the payer.
  it("accepts no amount at all", () => {
    expect(validatePaymentRequest({ ...valid, amount: "" }).amountError).toBeNull();
    expect(validatePaymentRequest({ ...valid, amount: "  " }).amountError).toBeNull();
  });

  it.each([
    ["abc", "amount-format"],
    ["1.123456789", "amount-format"],
    ["1e3", "amount-format"],
    ["-1", "amount-format"],
    ["0", "amount-zero"],
    ["21000001", "amount-large"],
  ])("refuses the amount %p", (amount, error) => {
    expect(validatePaymentRequest({ ...valid, amount }).amountError).toBe(error);
  });

  // ZIP 321: a memo is only valid for a shielded address.
  it("refuses a memo for a transparent address", () => {
    expect(validatePaymentRequest({ ...valid, memo: "hi", allowsMemo: false }).memoError).toBe("memo-transparent");
    expect(validatePaymentRequest({ ...valid, memo: "", allowsMemo: false }).memoError).toBeNull();
  });

  // Counted in bytes, not characters: an emoji is four.
  it("refuses a memo over 512 bytes", () => {
    expect(validatePaymentRequest({ ...valid, memo: "a".repeat(PAYMENT_REQUEST_MEMO_MAX_BYTES) }).memoError).toBeNull();
    expect(validatePaymentRequest({ ...valid, memo: "✨".repeat(171) }).memoError).toBe("memo-long");
  });
});

describe("the title", () => {
  it("is optional, and refused past its limit", () => {
    expect(validatePaymentRequest({ ...valid }).titleError).toBeNull();
    expect(
      validatePaymentRequest({ ...valid, title: "x".repeat(PAYMENT_REQUEST_TITLE_MAX_CHARS) }).titleError,
    ).toBeNull();
    expect(
      validatePaymentRequest({ ...valid, title: "x".repeat(PAYMENT_REQUEST_TITLE_MAX_CHARS + 1) }).titleError,
    ).toBe("title-long");
  });

  // ZIP 321's message: text the payer's wallet shows.
  it("rides in the link as the message, percent-encoded, and is left out when blank", () => {
    expect(buildPaymentRequestUri({ address: "u1abc", amount: "1", message: "Invoice 34 & more" })).toBe(
      "zcash:u1abc?amount=1&message=Invoice%2034%20%26%20more",
    );
    expect(buildPaymentRequestUri({ address: "u1abc", amount: "1", message: "   " })).toBe("zcash:u1abc?amount=1");
  });
});

describe("buildPaymentRequestUri", () => {
  it("writes the amount without leading or trailing zeros", () => {
    expect(buildPaymentRequestUri({ address: "u1abc", amount: "0010.2500" })).toBe("zcash:u1abc?amount=10.25");
    expect(buildPaymentRequestUri({ address: "u1abc", amount: "3.000" })).toBe("zcash:u1abc?amount=3");
    expect(buildPaymentRequestUri({ address: "u1abc", amount: "0.5" })).toBe("zcash:u1abc?amount=0.5");
  });

  it("leaves out an amount not given, and the question mark with nothing after it", () => {
    expect(buildPaymentRequestUri({ address: "u1abc", amount: "", memo: "hi" })).toBe("zcash:u1abc?memo=aGk");
    expect(buildPaymentRequestUri({ address: "u1abc", amount: " " })).toBe("zcash:u1abc");
  });

  // base64url without padding: no '+', '/' or '='.
  it("encodes the memo as unpadded base64url", () => {
    const uri = buildPaymentRequestUri({ address: "u1abc", amount: "1", memo: "??>>" });
    const memo = uri.split("memo=")[1];
    expect(memo).not.toMatch(/[+/=]/);
  });
});
