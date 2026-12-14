import React from "react";
import { fireEvent, render, screen } from "../../test-utils";
import SwapRoutes, { costVsMarketText } from "./SwapRoutes";
import { SwapKitProviderEnum } from "../../swap";
import type { RouteOptionType, UnavailableProviderType } from "../../swap";

jest.mock("../../electronBridge");

const route = (routeId: string, provider: SwapKitProviderEnum, extra: Partial<RouteOptionType> = {}): RouteOptionType =>
  ({
    routeId,
    provider,
    expectedReceiveAmount: "0.00012",
    minReceiveAmount: "0.00010",
    ...extra,
  }) as RouteOptionType;

const show = (
  props: Partial<React.ComponentProps<typeof SwapRoutes>> & { routes?: RouteOptionType[] } = {},
): { onSelect: jest.Mock } => {
  const onSelect = jest.fn();
  render(
    <SwapRoutes
      routes={[route("a", SwapKitProviderEnum.Near), route("b", SwapKitProviderEnum.MayachainStreaming)]}
      unavailable={[]}
      selectedRouteId="a"
      onSelect={onSelect}
      isOutbound
      receiveSymbol="BTC"
      sellSymbol="ZEC"
      isShielded={() => false}
      {...props}
    />,
  );
  return { onSelect };
};

describe("SwapRoutes", () => {
  it("Tests that each route shows what arrives, the floor, the time and the fee in the asset sold", () => {
    show({
      routes: [route("a", SwapKitProviderEnum.Near, { estimatedTimeText: "~2 min", totalFeesInSellAsset: "0.002" })],
    });

    expect(screen.getByText("0.00012 BTC")).toBeInTheDocument();
    expect(screen.getByText("At least 0.0001 BTC · ~2 min · fee 0.002 ZEC")).toBeInTheDocument();
  });

  it("Tests that each route states its cost against market value", () => {
    show({
      routes: [
        route("a", SwapKitProviderEnum.Near, { costVsMarketBps: -92.16 }),
        route("b", SwapKitProviderEnum.MayachainStreaming, { costVsMarketBps: 0.2 }),
      ],
    });

    expect(screen.getByText("0.92% below market value, fees included")).toBeInTheDocument();
    expect(screen.getByText("At market value, fees included")).toBeInTheDocument();
  });

  it("Tests that the selected route is pressed and a click picks another", () => {
    const { onSelect } = show();

    const [near, maya] = screen.getAllByRole("button");
    expect(near).toHaveAttribute("aria-pressed", "true");
    expect(maya).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(maya);
    expect(onSelect).toHaveBeenCalledWith("b");
  });

  it("Tests that beside each provider it says who holds the deposit", () => {
    show();

    expect(screen.getByText("operator")).toHaveAttribute(
      "title",
      "The deposit goes to an address the provider's operator controls, which can hold it under review.",
    );
    expect(screen.getByText("vault")).toHaveAttribute(
      "title",
      "The deposit goes to a vault the network's nodes control together.",
    );
  });

  it("Tests that the optimal and shielded routes are marked", () => {
    show({
      routes: [
        route("a", SwapKitProviderEnum.Near, { tags: ["RECOMMENDED"] }),
        route("b", SwapKitProviderEnum.MayachainStreaming),
      ],
      isShielded: (provider) => provider === SwapKitProviderEnum.Near,
    });

    expect(screen.getAllByText("Optimal")).toHaveLength(1);
    expect(screen.getAllByText("Shielded")).toHaveLength(1);
  });

  it("Tests that buying ZEC says which routes need a memo and which take an address only", () => {
    show({ isOutbound: false, receiveSymbol: "ZEC", sellSymbol: "BTC" });

    expect(screen.getByText("Address only")).toBeInTheDocument();
    expect(screen.getByText("Needs a memo. Exchanges can’t add it.")).toBeInTheDocument();
  });

  it("Tests that providers with no route are listed with their reason, none selectable", () => {
    const unavailable: UnavailableProviderType[] = [
      { provider: SwapKitProviderEnum.Flashnet, reason: "Does not trade this pair." },
    ];
    show({ routes: [], unavailable });

    expect(screen.getByText("Flashnet")).toBeInTheDocument();
    expect(screen.getByText("Unavailable")).toBeInTheDocument();
    expect(screen.getByText("Does not trade this pair.")).toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });
});

describe("costVsMarketText", () => {
  const t = (key: string, options?: Record<string, unknown>) => `${key}${options ? JSON.stringify(options) : ""}`;

  it("Tests that a route that reports no cost says nothing", () => {
    expect(costVsMarketText(undefined, t)).toBe("");
  });

  it("Tests that a route above market says so with two decimals", () => {
    expect(costVsMarketText(125, t)).toBe('swap.msg-above-market{"percent":"1.25"}');
  });
});
