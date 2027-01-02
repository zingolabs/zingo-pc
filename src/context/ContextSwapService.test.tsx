import React from "react";
import { act, render, screen, waitFor } from "@testing-library/react";
import { ChainNameEnum } from "../swap/enums/ChainNameEnum";
import { SwapServiceProvider, useSwapServiceStatus } from "./ContextSwapService";

const mockFingerprint = jest.fn();
// Plain functions: the test setup resets jest.fn implementations between tests.
const mockService = { startPolling: () => {}, stopPolling: () => {} };
jest.mock("../swap", () => ({
  SwapStore: {
    bindToWallet: async () => {},
    unbind: async () => {},
    subscribe: () => () => {},
    readAll: async () => [],
  },
  createSwapService: () => mockService,
  readCurrentWalletFingerprint: () => mockFingerprint(),
  swapRecordToValueTransfer: () => undefined,
}));
jest.mock("../swap/swapKitSecrets", () => ({ SWAPKIT_API_KEY: "" }));
jest.mock("../electronBridge");

const Status = () => {
  const { status, retry } = useSwapServiceStatus();
  return (
    <button type="button" onClick={retry}>
      {status}
    </button>
  );
};

const mount = (chainName: ChainNameEnum) =>
  render(
    <SwapServiceProvider chainName={chainName} apiKey="test">
      <Status />
    </SwapServiceProvider>,
  );

beforeEach(() => {
  mockFingerprint.mockReset();
});

describe("SwapServiceProvider status", () => {
  it("Tests that a failed start is reported and a retry builds the service", async () => {
    mockFingerprint.mockResolvedValueOnce("").mockResolvedValueOnce("fp");
    mount(ChainNameEnum.mainChainName);
    await waitFor(() => expect(screen.getByRole("button")).toHaveTextContent("failed"));
    act(() => screen.getByRole("button").click());
    await waitFor(() => expect(screen.getByRole("button")).toHaveTextContent("ready"));
  });

  it("Tests that off mainnet the status is off, not failed", async () => {
    mockFingerprint.mockResolvedValue("fp");
    mount(ChainNameEnum.testChainName);
    await waitFor(() => expect(mockFingerprint).toHaveBeenCalled());
    expect(screen.getByRole("button")).toHaveTextContent("off");
  });

  it("Tests that an Offline wallet gets no service until it leaves Offline", async () => {
    mockFingerprint.mockResolvedValue("fp");
    const tree = (offline: boolean) => (
      <SwapServiceProvider chainName={ChainNameEnum.mainChainName} offline={offline} apiKey="test">
        <Status />
      </SwapServiceProvider>
    );
    const { rerender } = render(tree(true));
    await waitFor(() => expect(mockFingerprint).toHaveBeenCalled());
    expect(screen.getByRole("button")).toHaveTextContent("off");

    rerender(tree(false));
    await waitFor(() => expect(screen.getByRole("button")).toHaveTextContent("ready"));
  });
});
