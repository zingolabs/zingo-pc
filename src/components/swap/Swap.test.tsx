import React, { useState } from "react";
import { MemoryRouter } from "react-router-dom";
import { act, fireEvent, render, screen } from "@testing-library/react";
import Swap from "./Swap";
import { ContextApp, defaultAppState } from "../../context/ContextAppState";
import { ServerChainNameEnum, TotalBalanceClass } from "../appstate";
import type { SwapToType } from "../appstate";
import { SwapDirectionEnum } from "../../swap/enums/SwapDirectionEnum";
import type { TokenEntryType } from "../../swap";
import { StaticI18n } from "../../i18n/i18n";

jest.mock("../../electronBridge");

// The scan dialog stands in as a button that runs the screen's own check on
// whatever the test sets, then hands it over if the check accepts it.
let mockScanned = "";
let mockScanRefusal: string | null = null;
jest.mock("../common/ScanQrModal", () => ({
  __esModule: true,
  default: (props: { onScanned: (text: string) => void; validate?: (text: string) => Promise<string | null> }) => (
    <button
      type="button"
      onClick={async () => {
        mockScanRefusal = props.validate ? await props.validate(mockScanned) : null;
        if (!mockScanRefusal) props.onScanned(mockScanned);
      }}
    >
      fake scan
    </button>
  ),
}));

// The screen's catalog comes from the swap service, one per direction.
let mockService: unknown = null;
let mockStatus: { status: string; retry: jest.Mock } = { status: "ready", retry: jest.fn() };
jest.mock("../../context/ContextSwapService", () => ({
  useSwapService: () => mockService,
  useSwapServiceStatus: () => mockStatus,
  useSwapRecords: () => [],
}));

beforeAll(() => {
  const div = document.createElement("div");
  div.setAttribute("id", "root");
  document.body.appendChild(div);
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require("react-modal").setAppElement("#root");
});

beforeEach(() => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require("../../electronBridge").ipcRenderer.invoke = jest.fn(async () => ({}));
});

afterEach(() => {
  mockService = null;
  mockStatus = { status: "ready", retry: jest.fn() };
});

const asset = (chain: string, symbol: string, chainId: string): TokenEntryType => ({
  chain,
  chainId,
  ticker: symbol,
  identifier: `${chain}.${symbol}`,
  symbol,
  name: symbol,
  decimals: 8,
});

const NoService: React.FC<{ chain: ServerChainNameEnum }> = ({ chain }) => (
  <StaticI18n>
    <MemoryRouter>
      <ContextApp.Provider
        value={{ ...defaultAppState, currentWallet: { chain_name: chain } as never, readOnly: false }}
      >
        <Swap
          sendSwapDeposit={jest.fn()}
          resumeSwapDeposit={jest.fn()}
          addAddressBookEntry={jest.fn()}
          tagSwapAddress={jest.fn()}
        />
      </ContextApp.Provider>
    </MemoryRouter>
  </StaticI18n>
);

// With no service the screen says why: off mainnet, still starting, or failed.
describe("Swap without its service", () => {
  it("Tests that a testnet wallet is told swaps are mainnet only", () => {
    mockStatus = { status: "off", retry: jest.fn() };
    render(<NoService chain={ServerChainNameEnum.testChainName} />);
    expect(screen.getByText(/mainnet only/)).toBeInTheDocument();
  });

  it("Tests that a mainnet wallet sees swaps preparing while the service starts", () => {
    mockStatus = { status: "starting", retry: jest.fn() };
    render(<NoService chain={ServerChainNameEnum.mainChainName} />);
    expect(screen.getByRole("status")).toHaveTextContent("Preparing swaps…");
    expect(screen.queryByText(/mainnet only/)).not.toBeInTheDocument();
  });

  it("Tests that a failed start says so and can be retried", () => {
    const retry = jest.fn();
    mockStatus = { status: "failed", retry };
    render(<NoService chain={ServerChainNameEnum.mainChainName} />);
    expect(screen.getByText("Swaps could not start")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(retry).toHaveBeenCalled();
  });
});

// Both catalogs lead with BTC, the screen's default, so a catalog that lands
// after the handoff and reselects its default visibly undoes it.
const CATALOG = [asset("BTC", "BTC", "bitcoin"), asset("SOL", "SOL", "solana")];

type Handoff = SwapToType;

/**
 * The screen as the app mounts it after an Address Book button, with a context
 * that holds the handoff in state so consuming it actually clears it.
 */
const Arriving: React.FC<{ handoff: Handoff; spendable: number }> = ({ handoff, spendable }) => {
  const [swapToState, setSwapTo] = useState<Handoff | null>(handoff);
  const totalBalance = Object.assign(new TotalBalanceClass(), { totalSpendableBalance: spendable });
  return (
    <StaticI18n>
      <MemoryRouter>
        <ContextApp.Provider
          value={{
            ...defaultAppState,
            totalBalance,
            info: { ...defaultAppState.info, currencyName: "ZEC" } as never,
            currentWallet: { chain_name: ServerChainNameEnum.mainChainName } as never,
            readOnly: false,
            swapToState,
            setSwapTo,
          }}
        >
          <Swap
            sendSwapDeposit={jest.fn()}
            resumeSwapDeposit={jest.fn()}
            addAddressBookEntry={jest.fn()}
            tagSwapAddress={jest.fn()}
          />
        </ContextApp.Provider>
      </MemoryRouter>
    </StaticI18n>
  );
};

const serviceWithCatalogs = () => {
  // Answered at once, as the app answers it: TokenCatalog keeps the catalog in
  // memory after its first fetch, so the reload a direction flip starts lands
  // within the same few ticks as the handoff, which is when it overwrote it.
  const listRoutableTokens = jest.fn(async (_direction: "outbound" | "inbound") => CATALOG);
  mockService = { usdPrice: async () => null, listRoutableTokens };
  return listRoutableTokens;
};

/**
 * An Address Book contact handed to the Swap screen. The catalog differs by
 * direction and reloads on a flip, selecting its default when it lands; an
 * asset picked from the catalog still on screen was replaced moments later,
 * after the address had gone in and the handoff had been consumed.
 */
// An expired or failed swap offers the same swap again: the exact asset and
// the amount come with the address.
describe("Swap arriving for a new quote", () => {
  it("fills in the asset, the amount and the address", async () => {
    serviceWithCatalogs();
    render(
      <Arriving
        spendable={0}
        handoff={{
          address: "SoLcontactAddress",
          swapChain: "SOL",
          swapKitId: "SOL.SOL",
          amount: "0.25",
          direction: SwapDirectionEnum.Inbound,
        }}
      />,
    );

    await act(() => new Promise((resolve) => setTimeout(resolve, 80)));

    expect(screen.getByRole("textbox", { name: "Your refund address on Solana" })).toHaveValue("SoLcontactAddress");
    expect(screen.getByRole("textbox", { name: "Amount" })).toHaveValue("0.25");
    expect(screen.getByRole("button", { name: "Change asset, currently SOL" })).toBeInTheDocument();
  });
});

// Buying ZEC, the amount is in the coin paid; it can be typed in dollars too,
// at the coin's price asked of SwapKit before any quote.
describe("Swap buying ZEC in dollars", () => {
  it("turns the dollars typed into the coin paid", async () => {
    const listRoutableTokens = jest.fn(async (_direction: "outbound" | "inbound") => CATALOG);
    const usdPrice = jest.fn(async () => 60000);
    mockService = { listRoutableTokens, usdPrice };
    render(
      <Arriving
        spendable={0}
        handoff={{ address: "bc1qrefund", swapChain: "BTC", direction: SwapDirectionEnum.Inbound }}
      />,
    );
    await act(() => new Promise((resolve) => setTimeout(resolve, 80)));
    expect(usdPrice).toHaveBeenCalledWith("BTC.BTC");

    fireEvent.click(screen.getByRole("button", { name: "Type the amount in USD" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Amount" }), { target: { value: "30" } });

    expect(screen.getByText("≈ 0.0005 BTC")).toBeInTheDocument();
  });

  it("names the coin under an empty amount once the field takes dollars", async () => {
    const listRoutableTokens = jest.fn(async (_direction: "outbound" | "inbound") => CATALOG);
    mockService = { listRoutableTokens, usdPrice: jest.fn(async () => 60000) };
    render(
      <Arriving
        spendable={0}
        handoff={{ address: "bc1qrefund", swapChain: "BTC", direction: SwapDirectionEnum.Inbound }}
      />,
    );
    await act(() => new Promise((resolve) => setTimeout(resolve, 80)));

    fireEvent.click(screen.getByRole("button", { name: "Type the amount in USD" }));

    expect(screen.getByText("≈ 0 BTC")).toBeInTheDocument();
  });
});

// Reversing turns the swap around: the coin stays, and what the quote would
// have bought becomes the amount sold.
describe("Swap reversed", () => {
  const quoted = () => {
    const quote = jest.fn(async () => ({
      routes: [
        {
          routeId: "r1",
          provider: "NEAR",
          expectedReceiveAmount: "0.5",
          minReceiveAmount: "0.49",
          expiresAtMs: Date.now() + 600_000,
        },
      ],
      unavailable: [],
      rawResponse: { routes: [], assets: [] },
    }));
    mockService = { usdPrice: async () => null, listRoutableTokens: jest.fn(async () => CATALOG), quote };
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { native } = require("../../electronBridge");
    native.derive_refund_address = jest.fn(async () => JSON.stringify({ encoded_address: "t1ephemeral" }));
  };

  it("Tests that a reversed swap keeps its coin and sells what the quote would have bought", async () => {
    quoted();
    jest.useFakeTimers();
    try {
      render(
        <Arriving
          spendable={0}
          handoff={{ address: "SoLcontactAddress", swapChain: "SOL", direction: SwapDirectionEnum.Inbound }}
        />,
      );
      await act(async () => {
        jest.advanceTimersByTime(100);
      });
      fireEvent.change(screen.getByRole("textbox", { name: "Amount" }), { target: { value: "1" } });
      await act(async () => {
        jest.advanceTimersByTime(1_100);
      });
      fireEvent.click(screen.getByRole("button", { name: "Reverse direction" }));
      await act(async () => {
        jest.advanceTimersByTime(100);
      });
    } finally {
      jest.useRealTimers();
    }
    expect(screen.getByRole("button", { name: "Change asset, currently SOL" })).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Amount" })).toHaveValue("0.5");
  });

  it("Tests that a reversed swap with no quote clears the amount, which was in the other coin", async () => {
    serviceWithCatalogs();
    render(
      <Arriving
        spendable={0}
        handoff={{ address: "SoLcontactAddress", swapChain: "SOL", direction: SwapDirectionEnum.Inbound }}
      />,
    );
    await act(() => new Promise((resolve) => setTimeout(resolve, 80)));
    fireEvent.change(screen.getByRole("textbox", { name: "Amount" }), { target: { value: "1" } });
    fireEvent.click(screen.getByRole("button", { name: "Reverse direction" }));
    await act(() => new Promise((resolve) => setTimeout(resolve, 80)));
    expect(screen.getByRole("button", { name: "Change asset, currently SOL" })).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Amount" })).toHaveValue("");
  });
});

describe("Swap arriving from the Address Book", () => {
  it("Swap From flips to inbound and keeps the contact's asset and refund address", async () => {
    serviceWithCatalogs();
    render(
      <Arriving
        spendable={1}
        handoff={{ address: "SoLcontactAddress", swapChain: "SOL", direction: SwapDirectionEnum.Inbound }}
      />,
    );

    // Past the inbound catalog's reload, which is what used to undo it. The
    // field is queried afterwards: the card remounts when the asset changes.
    await act(() => new Promise((resolve) => setTimeout(resolve, 80)));

    expect(screen.getByRole("textbox", { name: "Your refund address on Solana" })).toHaveValue("SoLcontactAddress");
    expect(screen.getByRole("button", { name: "Change asset, currently SOL" })).toBeInTheDocument();
  });

  // The mirror case: a wallet with nothing to spend opens inbound, so Swap To
  // is the one that flips and reloads.
  it("Swap To flips to outbound and keeps the contact's asset and destination", async () => {
    serviceWithCatalogs();
    render(
      <Arriving
        spendable={0}
        handoff={{ address: "SoLcontactAddress", swapChain: "SOL", direction: SwapDirectionEnum.Outbound }}
      />,
    );

    await act(() => new Promise((resolve) => setTimeout(resolve, 80)));

    expect(screen.getByRole("textbox", { name: "Your Solana address" })).toHaveValue("SoLcontactAddress");
    expect(screen.getByRole("button", { name: "Change asset, currently SOL" })).toBeInTheDocument();
  });
});

// With no connection the catalog request never reaches SwapKit, and the screen
// used to print the transport error whole: "Error invoking remote method
// 'swapHttp:request': TypeError: fetch failed", with no way to try again.
describe("Swap with no way out to the provider", () => {
  it("says the service cannot be reached, and offers to try again", async () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { SwapKitNetworkError } = require("../../swap");
    const listRoutableTokens = jest.fn(async () => {
      throw new SwapKitNetworkError("quote", new TypeError("fetch failed"));
    });
    mockService = { usdPrice: async () => null, listRoutableTokens };

    render(
      <Arriving
        spendable={1}
        handoff={{ address: "SoLcontactAddress", swapChain: "SOL", direction: SwapDirectionEnum.Outbound }}
      />,
    );

    await act(() => new Promise((resolve) => setTimeout(resolve, 80)));

    expect(screen.getByText(/Can’t reach the swap service/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Retry/ })).toBeInTheDocument();
    expect(screen.queryByText(/fetch failed/)).not.toBeInTheDocument();
  });
});

// SwapKit turned the app's key away for its request quota. Every user shares
// that quota, so the screen holds its quotes off for as long as SwapKit asked,
// says so with a countdown, and takes the hand refresh away until then.
describe("Swap over the app's request quota", () => {
  it("holds quotes off for as long as asked, says so, and quotes again after", async () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { SwapKitHttpError } = require("../../swap");
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { SwapOperationEnum } = require("../../swap/enums/SwapErrorCategoryEnum");
    const listRoutableTokens = jest.fn(async () => CATALOG);
    const quote = jest.fn(async () => {
      throw new SwapKitHttpError({
        operation: SwapOperationEnum.Quote,
        httpStatus: 429,
        body: '{"message":"Too Many Requests"}',
        retryAfter: "8",
      });
    });
    mockService = { usdPrice: async () => null, listRoutableTokens, quote };
    // The wallet-side address a quote carries.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { native } = require("../../electronBridge");
    native.derive_refund_address = jest.fn(async () => JSON.stringify({ encoded_address: "t1ephemeral" }));

    jest.useFakeTimers();
    try {
      render(
        <Arriving
          spendable={0}
          handoff={{ address: "SoLcontactAddress", swapChain: "SOL", direction: SwapDirectionEnum.Inbound }}
        />,
      );
      await act(async () => {
        jest.advanceTimersByTime(100);
      });

      fireEvent.change(screen.getByRole("textbox", { name: "Amount" }), { target: { value: "1" } });
      await act(async () => {
        jest.advanceTimersByTime(1_100);
      });
      expect(quote).toHaveBeenCalledTimes(1);
      expect(screen.getByTestId("swap-quote-error")).toHaveTextContent(
        "The swap service is busy right now. Quotes resume in 0:08.",
      );
      expect(screen.getByRole("button", { name: "Try again" })).toBeDisabled();

      // Nothing more is asked while it holds, however the screen ticks.
      await act(async () => {
        jest.advanceTimersByTime(5_000);
      });
      expect(quote).toHaveBeenCalledTimes(1);
      expect(screen.getByTestId("swap-quote-error")).toHaveTextContent("Quotes resume in 0:03.");

      // Once it is over, quoting picks up by itself.
      await act(async () => {
        jest.advanceTimersByTime(5_000);
      });
      await act(async () => {
        jest.advanceTimersByTime(1_100);
      });
      expect(quote).toHaveBeenCalledTimes(2);
    } finally {
      jest.useRealTimers();
    }
  });
});

// A failed quote leaves no routes on screen, and so no countdown ticking the
// screen's clock. The hand retry's short cooldown must still run out.
describe("Swap retrying a quote that found no route", () => {
  it("Tests that Try again counts down its cooldown and takes clicks again after it when no route came back", async () => {
    const listRoutableTokens = jest.fn(async () => CATALOG);
    const quote = jest.fn(async () => {
      throw new Error("no route");
    });
    mockService = { usdPrice: async () => null, listRoutableTokens, quote };
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { native } = require("../../electronBridge");
    native.derive_refund_address = jest.fn(async () => JSON.stringify({ encoded_address: "t1ephemeral" }));

    jest.useFakeTimers();
    try {
      render(
        <Arriving
          spendable={0}
          handoff={{ address: "SoLcontactAddress", swapChain: "SOL", direction: SwapDirectionEnum.Inbound }}
        />,
      );
      await act(async () => {
        jest.advanceTimersByTime(100);
      });
      fireEvent.change(screen.getByRole("textbox", { name: "Amount" }), { target: { value: "1" } });
      await act(async () => {
        jest.advanceTimersByTime(1_100);
      });
      expect(quote).toHaveBeenCalledTimes(1);

      fireEvent.click(screen.getByRole("button", { name: "Try again" }));
      await act(async () => {
        jest.advanceTimersByTime(100);
      });
      expect(quote).toHaveBeenCalledTimes(2);
      expect(screen.getByRole("button", { name: "Try again" })).toBeDisabled();
      expect(screen.getByText("Available in 5 s")).toBeInTheDocument();

      await act(async () => {
        jest.advanceTimersByTime(2_000);
      });
      expect(screen.getByText("Available in 3 s")).toBeInTheDocument();

      await act(async () => {
        jest.advanceTimersByTime(3_000);
      });
      expect(screen.getByRole("button", { name: "Try again" })).toBeEnabled();
      expect(screen.queryByText(/Available in/)).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Try again" }));
      await act(async () => {
        jest.advanceTimersByTime(100);
      });
      expect(quote).toHaveBeenCalledTimes(3);
    } finally {
      jest.useRealTimers();
    }
  });
});

// A QR code carries a bech32 address in uppercase. The quote goes out with the
// lowercase form SwapKit and the providers take.
describe("Swap with an uppercase bech32 address", () => {
  it("quotes with the address lowercased", async () => {
    const lower = "bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq";
    const listRoutableTokens = jest.fn(async () => CATALOG);
    const quote = jest.fn(async () => ({ routes: [], providerErrors: [] }));
    mockService = { usdPrice: async () => null, listRoutableTokens, quote };
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { native } = require("../../electronBridge");
    native.derive_refund_address = jest.fn(async () => JSON.stringify({ encoded_address: "t1ephemeral" }));

    jest.useFakeTimers();
    try {
      render(
        <Arriving
          spendable={0}
          handoff={{ address: lower.toUpperCase(), swapChain: "BTC", direction: SwapDirectionEnum.Inbound }}
        />,
      );
      await act(async () => {
        jest.advanceTimersByTime(100);
      });

      fireEvent.change(screen.getByRole("textbox", { name: "Amount" }), { target: { value: "1" } });
      await act(async () => {
        jest.advanceTimersByTime(1_100);
      });
      expect(quote).toHaveBeenCalledWith(expect.objectContaining({ sourceAddress: lower }));
    } finally {
      jest.useRealTimers();
    }
  });
});

// One sentence when nothing routes, with each provider's reason under it.
describe("Swap with no route", () => {
  it("lists each provider's reason under the error", async () => {
    const quote = jest.fn(async () => ({
      routes: [],
      unavailable: [
        { provider: "NEAR", reason: "No quote for this swap right now." },
        { provider: "FLASHNET", reason: "Not available for this swap right now." },
      ],
      rawResponse: { routes: [] },
    }));
    mockService = { usdPrice: async () => null, listRoutableTokens: jest.fn(async () => CATALOG), quote };
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { native } = require("../../electronBridge");
    native.derive_refund_address = jest.fn(async () => JSON.stringify({ encoded_address: "t1ephemeral" }));

    jest.useFakeTimers();
    try {
      render(
        <Arriving
          spendable={0}
          handoff={{
            address: "bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq",
            swapChain: "BTC",
            direction: SwapDirectionEnum.Inbound,
          }}
        />,
      );
      await act(async () => {
        jest.advanceTimersByTime(100);
      });
      fireEvent.change(screen.getByRole("textbox", { name: "Amount" }), { target: { value: "500" } });
      await act(async () => {
        jest.advanceTimersByTime(1_100);
      });

      expect(screen.getByTestId("swap-quote-error").textContent).toBe("No route is available for this swap right now.");
      expect(screen.getByText("NEAR")).toBeInTheDocument();
      expect(screen.getByText("No quote for this swap right now.")).toBeInTheDocument();
      expect(screen.getByText("Not available for this swap right now.")).toBeInTheDocument();
    } finally {
      jest.useRealTimers();
    }
  });
});

// Almost any lowercase string is a valid NEAR name, so one that could be
// another chain's address is confirmed before the swap is reviewed.
describe("Swap to a NEAR name that could be something else", () => {
  const review = async (address: string, openConfirmModal: jest.Mock, nearUsd = 0) => {
    const catalog = [asset("NEAR", "NEAR", "near"), ...CATALOG];
    const listRoutableTokens = jest.fn(async () => catalog);
    const quote = jest.fn(async () => ({
      routes: [
        {
          routeId: "r1",
          provider: "NEAR",
          expectedReceiveAmount: "0.5",
          minReceiveAmount: "0.49",
          expiresAtMs: Date.now() + 600_000,
        },
      ],
      unavailable: [],
      rawResponse: { routes: [], assets: [{ asset: "NEAR.NEAR", price: nearUsd }] },
    }));
    mockService = { usdPrice: async () => null, listRoutableTokens, quote };
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { native } = require("../../electronBridge");
    native.derive_refund_address = jest.fn(async () => JSON.stringify({ encoded_address: "t1ephemeral" }));

    const totalBalance = Object.assign(new TotalBalanceClass(), { totalSpendableBalance: 0 });
    const Wrapped: React.FC = () => {
      const [swapToState, setSwapTo] = useState<Handoff | null>({
        address,
        swapChain: "NEAR",
        direction: SwapDirectionEnum.Inbound,
      });
      return (
        <StaticI18n>
          <MemoryRouter>
            <ContextApp.Provider
              value={{
                ...defaultAppState,
                totalBalance,
                currentWallet: { chain_name: ServerChainNameEnum.mainChainName } as never,
                readOnly: false,
                swapToState,
                setSwapTo,
                openConfirmModal,
              }}
            >
              <Swap
                sendSwapDeposit={jest.fn()}
                resumeSwapDeposit={jest.fn()}
                addAddressBookEntry={jest.fn()}
                tagSwapAddress={jest.fn()}
              />
            </ContextApp.Provider>
          </MemoryRouter>
        </StaticI18n>
      );
    };

    jest.useFakeTimers();
    try {
      render(<Wrapped />);
      await act(async () => {
        jest.advanceTimersByTime(100);
      });
      fireEvent.change(screen.getByRole("textbox", { name: "Amount" }), { target: { value: "1" } });
      await act(async () => {
        jest.advanceTimersByTime(1_100);
      });
      fireEvent.click(screen.getByRole("button", { name: "Review swap" }));
    } finally {
      jest.useRealTimers();
    }
  };

  it("asks before reviewing a swap to an ambiguous name", async () => {
    await review("aurora", jest.fn());

    expect(screen.getByRole("heading", { name: "NEAR account" })).toBeInTheDocument();
    expect(screen.getByText(/Confirm this is a NEAR account/)).toBeInTheDocument();
    expect(screen.getByText("aurora")).toBeInTheDocument();
  });

  it("Tests that NEAR's no-refunds warning comes before the review when the purchase is under $300. Its checkbox hides it from then on.", async () => {
    await review("alice.tg", jest.fn(), 2);

    expect(screen.getByRole("heading", { name: "No refunds under $300" })).toBeInTheDocument();
    expect(screen.getByText(/NEAR doesn’t refund mistakes/)).toBeInTheDocument();
    expect(screen.queryByText(/Confirm this is a NEAR account/)).toBeNull();

    fireEvent.click(screen.getByTestId("swap.near-small.dont-show"));
    fireEvent.click(screen.getByRole("button", { name: "Continue to review" }));
    expect(await screen.findByRole("heading", { name: "Review swap" })).toBeInTheDocument();
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { ipcRenderer } = require("../../electronBridge");
    expect(ipcRenderer.invoke).toHaveBeenCalledWith("saveSettings", {
      key: "swap_near_small_warning_hidden",
      value: true,
    });
  });

  it("Tests that NEAR's no-refunds warning stays away when the purchase is worth $300 or more", async () => {
    await review("alice.tg", jest.fn(), 300);

    expect(screen.queryByText("No refunds under $300")).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Review swap" })).toBeInTheDocument();
  });

  it("does not ask for a name that can only be NEAR", async () => {
    await review("alice.tg", jest.fn());

    expect(screen.queryByText(/Confirm this is a NEAR account/)).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Review swap" })).toBeInTheDocument();
  });
});

// An address on paper or on another device: the field reads it from a QR code,
// for the chain on screen only.
describe("Swap address from a QR code", () => {
  const BTC_ADDRESS = "bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq";

  const scanInto = async (scanned: string) => {
    serviceWithCatalogs();
    mockScanned = scanned;
    mockScanRefusal = null;
    render(
      <Arriving spendable={1} handoff={{ address: "", swapChain: "BTC", direction: SwapDirectionEnum.Outbound }} />,
    );
    await act(() => new Promise((resolve) => setTimeout(resolve, 80)));
    fireEvent.click(screen.getByRole("button", { name: "Scan a QR code" }));
    fireEvent.click(screen.getByRole("button", { name: "fake scan" }));
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
  };

  it("takes the address out of the chain's payment URI", async () => {
    await scanInto(`bitcoin:${BTC_ADDRESS}?amount=0.01`);

    expect(mockScanRefusal).toBeNull();
    expect(screen.getByRole("textbox", { name: "Your Bitcoin address" })).toHaveValue(BTC_ADDRESS);
  });

  it("refuses a code for another chain", async () => {
    await scanInto("0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045");

    expect(mockScanRefusal).toBe("That QR code does not carry a Bitcoin address.");
    expect(screen.getByRole("textbox", { name: "Your Bitcoin address" })).toHaveValue("");
  });
});

describe("Swap form", () => {
  it("Tests that the routes column asks for an amount before there is one", async () => {
    serviceWithCatalogs();
    render(
      <Arriving spendable={1} handoff={{ address: "", swapChain: "BTC", direction: SwapDirectionEnum.Outbound }} />,
    );
    await act(() => new Promise((resolve) => setTimeout(resolve, 80)));

    expect(screen.getByText(/Enter an amount to compare live SwapKit routes/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Review swap/ })).toBeDisabled();
    expect(screen.getByText("Enter an amount to quote")).toBeInTheDocument();
  });

  it("Tests that selling ZEC, Available fills in the most that can be swapped", async () => {
    serviceWithCatalogs();
    render(
      <Arriving spendable={1.5} handoff={{ address: "", swapChain: "BTC", direction: SwapDirectionEnum.Outbound }} />,
    );
    await act(() => new Promise((resolve) => setTimeout(resolve, 80)));

    fireEvent.click(screen.getByRole("button", { name: "Fill in the most you can swap" }));
    expect(screen.getByRole("textbox", { name: "Amount" })).toHaveValue("1.5");
  });
});
