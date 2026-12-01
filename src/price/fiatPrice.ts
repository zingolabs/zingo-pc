import { native } from "../electronBridge";
import { FiatCode } from "./fiatCurrencies";

/** Each source gets this long: a mixnet fetch spends about ten seconds building its client. */
const SOURCE_TIMEOUT_MS = 25_000;

type Source = {
  url: (currency: FiatCode) => string;
  read: (body: unknown, currency: FiatCode) => unknown;
};

const field = (body: unknown, path: string[]): unknown =>
  path.reduce<unknown>(
    (node, key) => (node && typeof node === "object" ? (node as Record<string, unknown>)[key] : undefined),
    body,
  );

const SOURCES: ReadonlyArray<Source> = [
  {
    url: (currency) =>
      `https://api.coingecko.com/api/v3/simple/price?ids=zcash&vs_currencies=${currency.toLowerCase()}`,
    read: (body, currency) => field(body, ["zcash", currency.toLowerCase()]),
  },
  {
    url: (currency) => `https://api.coinbase.com/v2/prices/ZEC-${currency}/spot`,
    read: (body, currency) =>
      field(body, ["data", "currency"]) === currency ? Number(field(body, ["data", "amount"])) : undefined,
  },
];

export type FiatPriceOutcome = { kind: "fiatPrice"; price: number } | { kind: "none" };

const NONE: FiatPriceOutcome = { kind: "none" };

/** Reads one source's answer as a price when it is a positive, finite number. */
export function readFiatPrice(source: number, status: number, body: string, currency: FiatCode): FiatPriceOutcome {
  if (status < 200 || status > 299) {
    return NONE;
  }
  try {
    const price = SOURCES[source].read(JSON.parse(body), currency);
    return typeof price === "number" && Number.isFinite(price) && price > 0 ? { kind: "fiatPrice", price } : NONE;
  } catch {
    return NONE;
  }
}

/** Asks one source for ZEC's price in `currency` over the mixnet. */
async function ask(source: number, currency: FiatCode): Promise<FiatPriceOutcome> {
  try {
    const answer = JSON.parse(await native.mixnet_fetch(SOURCES[source].url(currency), SOURCE_TIMEOUT_MS));
    return typeof answer?.status === "number" && typeof answer?.body === "string"
      ? readFiatPrice(source, answer.status, answer.body, currency)
      : NONE;
  } catch {
    return NONE;
  }
}

/** Fetches ZEC's price in `currency` from CoinGecko and Coinbase over the mixnet, keeping the first valid answer. */
export function fetchFiatPrice(currency: FiatCode): Promise<FiatPriceOutcome> {
  return new Promise((resolve) => {
    let pending = SOURCES.length;
    SOURCES.forEach((_source, index) => {
      ask(index, currency).then((answer) => {
        pending -= 1;
        if (answer.kind === "fiatPrice") {
          resolve(answer);
        } else if (pending === 0) {
          resolve(NONE);
        }
      });
    });
  });
}
