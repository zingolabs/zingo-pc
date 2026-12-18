import { ipcRenderer } from "../electronBridge";
import { fetchFiatPrice, readFiatPrice } from "./fiatPrice";

jest.mock("../electronBridge");

const fetchMock = ipcRenderer.invoke as jest.Mock;

const answer = (status: number, body: unknown) => ({ status, body: JSON.stringify(body) });

beforeEach(() => fetchMock.mockReset());

describe("fiat price", () => {
  it("reads CoinGecko's price for the asked currency", () => {
    expect(readFiatPrice(0, 200, JSON.stringify({ zcash: { eur: 41.5 } }), "EUR")).toEqual({
      kind: "fiatPrice",
      price: 41.5,
    });
  });

  it("refuses a Coinbase answer for another currency", () => {
    const body = JSON.stringify({ data: { currency: "USD", amount: "45.1" } });
    expect(readFiatPrice(1, 200, body, "EUR")).toEqual({ kind: "none" });
  });

  it("refuses an error status", () => {
    expect(readFiatPrice(0, 503, JSON.stringify({ zcash: { eur: 41.5 } }), "EUR")).toEqual({ kind: "none" });
  });

  it("asks both sources through main and keeps the first valid answer", async () => {
    fetchMock.mockImplementation(async (_channel: string, url: string) =>
      url.includes("coinbase") ? answer(200, { data: { currency: "EUR", amount: "41.2" } }) : answer(500, {}),
    );
    await expect(fetchFiatPrice("EUR")).resolves.toEqual({ kind: "fiatPrice", price: 41.2 });
    expect(fetchMock).toHaveBeenCalledWith(
      "fiat:fetch",
      "https://api.coingecko.com/api/v3/simple/price?ids=zcash&vs_currencies=eur",
    );
    expect(fetchMock).toHaveBeenCalledWith("fiat:fetch", "https://api.coinbase.com/v2/prices/ZEC-EUR/spot");
  });

  it("answers none when neither request is answered", async () => {
    fetchMock.mockRejectedValue(new Error("fiat: no answer"));
    await expect(fetchFiatPrice("EUR")).resolves.toEqual({ kind: "none" });
  });
});
