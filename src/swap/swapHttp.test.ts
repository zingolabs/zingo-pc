import { transportReason } from "./swapHttp";

jest.mock("../electronBridge");

describe("transportReason", () => {
  it("Tests that the IPC wrapper is dropped when main rejected the request", () => {
    expect(
      transportReason(
        new Error("Error invoking remote method 'swapHttp:request': Error: fetch failed (UND_ERR_CONNECT_TIMEOUT)"),
      ),
    ).toBe("fetch failed (UND_ERR_CONNECT_TIMEOUT)");
  });

  it("Tests that a message without the wrapper is kept when it came from elsewhere", () => {
    expect(transportReason(new Error("net::ERR_PROXY_CONNECTION_FAILED"))).toBe("net::ERR_PROXY_CONNECTION_FAILED");
  });
});
