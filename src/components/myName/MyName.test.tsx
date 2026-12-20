import React from "react";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { render } from "../../test-utils";
import {
  InfoClass,
  ServerChainNameEnum,
  UnifiedAddressClass,
  ValueTransferClass,
  ValueTransferKindEnum,
  ValueTransferStatusEnum,
} from "../appstate";
import { ipcRenderer } from "../../electronBridge";
import { _clearZnsCacheForTests } from "../../utils/zns";
import { onOpenPayURI } from "../sideBar/menuBridge";
import MyName from "./MyName";

jest.mock("../../electronBridge");

const UA = "utest1mine";
const URI = "zcash:utest1treasury?amount=0.1890&memo=Wk5T";

let answers: Record<string, unknown>;
const invoke = ipcRenderer.invoke as jest.Mock;

const base = {
  info: Object.assign(new InfoClass(), { currencyName: "TAZ" }),
  currentWallet: { id: 1, alias: "w", chain_name: ServerChainNameEnum.testChainName } as any,
  addressesUnified: [new UnifiedAddressClass(0, 0, UA, true, false, false)],
};

const claimSent = (status: ValueTransferStatusEnum): ValueTransferClass => ({
  ...new ValueTransferClass(ValueTransferKindEnum.sent, 0, 1, status, "tx", 1, 0.1, "utest1treasury"),
  memos: [`ZNS:claim:1y:zingodemo2026:${UA}`],
});

const type = (value: string) => fireEvent.change(screen.getByLabelText("Name"), { target: { value } });

beforeEach(() => {
  _clearZnsCacheForTests();
  answers = {
    "zns:availability": { ok: true, available: true, annualUsd: 18, foreverUsd: 72 },
    "zns:claimUri": { ok: true, uri: URI },
    "zns:resolve": { ok: false, reason: "not-found" },
  };
  invoke.mockImplementation(async (channel: string) => answers[channel]);
});

describe("MyName", () => {
  it("Tests that a free name is priced and its claim opens in Pay URI", async () => {
    const opened = jest.fn();
    const stop = onOpenPayURI(opened);
    render(<MyName />, { contextOverrides: base });
    type("ZingoDemo2026.zcash");
    expect(await screen.findByText("zingodemo2026.zcash is free")).toBeInTheDocument();
    expect(screen.getByText("$18")).toBeInTheDocument();

    const buy = screen.getByRole("button", { name: "Buy zingodemo2026.zcash" });
    expect(buy).toBeDisabled();
    fireEvent.change(screen.getByLabelText("ZEC price, USD"), { target: { value: "100" } });
    expect(screen.getByText("0.1890 TAZ")).toBeInTheDocument();

    fireEvent.click(buy);
    await waitFor(() => expect(opened).toHaveBeenCalledWith(URI));
    expect(invoke).toHaveBeenCalledWith(
      "zns:claimUri",
      { name: "zingodemo2026", ua: UA, term: { years: 1 }, amount: "0.1890" },
      "test",
    );
    stop();
  });

  it("Tests that the wallet's own price is used when it has one", async () => {
    render(<MyName />, { contextOverrides: { ...base, zecPrice: 100 } });
    type("zingodemo2026");
    fireEvent.click(await screen.findByRole("button", { name: "Forever" }));
    expect(screen.getByText("$72")).toBeInTheDocument();
    expect(screen.getByText("0.7560 TAZ")).toBeInTheDocument();
    expect(screen.queryByLabelText("ZEC price, USD")).not.toBeInTheDocument();
  });

  it("Tests that a taken name cannot be bought", async () => {
    answers["zns:availability"] = { ok: true, available: false, annualUsd: 18, foreverUsd: 72 };
    render(<MyName />, { contextOverrides: base });
    type("alice");
    expect(await screen.findByText("alice.zcash is taken")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Buy/ })).not.toBeInTheDocument();
  });

  it("Tests that a name with other characters is refused without asking", () => {
    render(<MyName />, { contextOverrides: base });
    type("my-name");
    expect(screen.getByText(/Only letters a-z/)).toBeInTheDocument();
    expect(invoke).not.toHaveBeenCalled();
  });

  it("Tests that a check with no answer is reported and made again", async () => {
    answers["zns:availability"] = { ok: false, reason: "network" };
    render(<MyName />, { contextOverrides: base });
    type("alice");
    expect(await screen.findByText(/Could not reach or verify/)).toBeInTheDocument();
    answers["zns:availability"] = { ok: true, available: true, annualUsd: 188, foreverUsd: 752 };
    expect(await screen.findByText("alice.zcash is free", {}, { timeout: 4500 })).toBeInTheDocument();
  });

  it.each([
    ["Sent", ValueTransferStatusEnum.mempool, { ok: false, reason: "not-found" }],
    ["Waiting for the mint", ValueTransferStatusEnum.confirmed, { ok: false, reason: "not-found" }],
    ["Failed", ValueTransferStatusEnum.failed, { ok: false, reason: "not-found" }],
    ["Yours", ValueTransferStatusEnum.confirmed, { ok: true, address: UA }],
    ["Not yours", ValueTransferStatusEnum.confirmed, { ok: true, address: "utest1other" }],
  ])("Tests that a claim in the history reads %s", async (label, status, found) => {
    answers["zns:resolve"] = found;
    render(<MyName />, { contextOverrides: { ...base, valueTransfers: [claimSent(status)] } });
    expect(await screen.findByText(label)).toBeInTheDocument();
  });
});
