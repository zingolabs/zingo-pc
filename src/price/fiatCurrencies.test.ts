import { FIAT_CODES, fiatsFor, isFiatCode, regionFiats } from "./fiatCurrencies";
import { formatFromUsd, usdRate } from "./fiatQuote";

jest.mock("../electronBridge");

describe("fiat currencies", () => {
  it("recommends the currencies of the system's regions in their order", () => {
    expect(regionFiats(["es-ES", "en-GB", "es", "de-DE", "xx-ZZ"])).toEqual(["EUR", "GBP"]);
  });

  it("puts the recommended currencies first and keeps every listed one", () => {
    const { recommended, rest } = fiatsFor(["EUR"]);
    expect(recommended).toEqual(["EUR"]);
    expect(rest).not.toContain("EUR");
    expect(recommended.length + rest.length).toBe(FIAT_CODES.length);
  });

  it("reads only listed codes from settings", () => {
    expect(isFiatCode("ARS")).toBe(true);
    expect(isFiatCode("XYZ")).toBe(false);
    expect(isFiatCode(undefined)).toBe(false);
  });

  it("converts a USD value at the ratio of the two ZEC prices", () => {
    const rate = usdRate({ currency: "EUR", price: 40 }, 50);
    expect(rate).toEqual({ currency: "EUR", perUsd: 0.8 });
    expect(formatFromUsd(10, rate)).toBe("EUR 8.00");
  });

  it("reads -- in the chosen currency while it has no price", () => {
    const rate = usdRate({ currency: "EUR", price: 0 }, 50);
    expect(formatFromUsd(10, rate)).toBe("EUR --");
  });
});
