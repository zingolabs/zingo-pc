/** The currencies the ZEC price can be shown in: the ECB reference set, RUB and ARS. */
export const FIAT_CODES = [
  "USD",
  "EUR",
  "GBP",
  "JPY",
  "CHF",
  "AUD",
  "CAD",
  "NZD",
  "CNY",
  "HKD",
  "SGD",
  "INR",
  "KRW",
  "IDR",
  "MYR",
  "PHP",
  "THB",
  "ILS",
  "TRY",
  "ZAR",
  "BRL",
  "MXN",
  "ARS",
  "RUB",
  "PLN",
  "CZK",
  "HUF",
  "RON",
  "SEK",
  "NOK",
  "DKK",
  "ISK",
] as const;

export type FiatCode = (typeof FIAT_CODES)[number];

export const DEFAULT_FIAT: FiatCode = "USD";

export const FIAT_NAMES: Record<FiatCode, string> = {
  USD: "US Dollar",
  EUR: "Euro",
  GBP: "British Pound",
  JPY: "Japanese Yen",
  CHF: "Swiss Franc",
  AUD: "Australian Dollar",
  CAD: "Canadian Dollar",
  NZD: "New Zealand Dollar",
  CNY: "Chinese Yuan",
  HKD: "Hong Kong Dollar",
  SGD: "Singapore Dollar",
  INR: "Indian Rupee",
  KRW: "South Korean Won",
  IDR: "Indonesian Rupiah",
  MYR: "Malaysian Ringgit",
  PHP: "Philippine Peso",
  THB: "Thai Baht",
  ILS: "Israeli New Shekel",
  TRY: "Turkish Lira",
  ZAR: "South African Rand",
  BRL: "Brazilian Real",
  MXN: "Mexican Peso",
  ARS: "Argentine Peso",
  RUB: "Russian Ruble",
  PLN: "Polish Zloty",
  CZK: "Czech Koruna",
  HUF: "Hungarian Forint",
  RON: "Romanian Leu",
  SEK: "Swedish Krona",
  NOK: "Norwegian Krone",
  DKK: "Danish Krone",
  ISK: "Icelandic Krona",
};

/** Tells whether a stored value names one of the listed currencies. */
export const isFiatCode = (code: unknown): code is FiatCode => FIAT_CODES.some((listed) => listed === code);

const EURO_AREA = [
  "AT",
  "BE",
  "BG",
  "CY",
  "DE",
  "EE",
  "ES",
  "FI",
  "FR",
  "GR",
  "HR",
  "IE",
  "IT",
  "LT",
  "LU",
  "LV",
  "MT",
  "NL",
  "PT",
  "SI",
  "SK",
];

/** The listed currency of each region whose currency is listed. */
const REGION_FIAT: Record<string, FiatCode> = {
  ...Object.fromEntries(EURO_AREA.map((region) => [region, "EUR"])),
  US: "USD",
  EC: "USD",
  SV: "USD",
  PA: "USD",
  PR: "USD",
  GB: "GBP",
  JP: "JPY",
  CH: "CHF",
  LI: "CHF",
  AU: "AUD",
  CA: "CAD",
  NZ: "NZD",
  CN: "CNY",
  HK: "HKD",
  SG: "SGD",
  IN: "INR",
  KR: "KRW",
  ID: "IDR",
  MY: "MYR",
  PH: "PHP",
  TH: "THB",
  IL: "ILS",
  TR: "TRY",
  ZA: "ZAR",
  BR: "BRL",
  MX: "MXN",
  AR: "ARS",
  RU: "RUB",
  PL: "PLN",
  CZ: "CZK",
  HU: "HUF",
  RO: "RON",
  SE: "SEK",
  NO: "NOK",
  DK: "DKK",
  IS: "ISK",
};

/** The listed currencies of the regions in `locales`, in their order, without repeats. */
export const regionFiats = (locales: ReadonlyArray<string>): FiatCode[] => {
  const found = locales
    .map((locale) => locale.split(/[-_]/)[1]?.toUpperCase() ?? "")
    .map((region) => REGION_FIAT[region])
    .filter((code): code is FiatCode => !!code);
  return found.filter((code, index) => found.indexOf(code) === index);
};

/** The recommended currencies first, then every other listed one. */
export const fiatsFor = (recommended: ReadonlyArray<FiatCode>): { recommended: FiatCode[]; rest: FiatCode[] } => ({
  recommended: [...recommended],
  rest: FIAT_CODES.filter((code) => !recommended.includes(code)),
});

/** Writes a figure in `currency`, the way the app writes USD. */
export const fiatFigure = (currency: FiatCode, figure: string): string => `${currency} ${figure}`;

/** ZEC's current price in `currency`, 0 while it is missing. */
export type FiatValue = { currency: FiatCode; price: number };
