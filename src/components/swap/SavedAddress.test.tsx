import React from "react";
import { waitFor } from "@testing-library/react";
import { render } from "../../test-utils";
import { ipcRenderer } from "../../electronBridge";
import { UnifiedAddressClass, WalletType } from "../appstate";
import SavedAddress from "./SavedAddress";

jest.mock("../../electronBridge");
jest.mock("./useSwapAddresses", () => ({ useSwapAddresses: () => new Map() }));

const invoke = ipcRenderer.invoke as jest.Mock;
const contextOverrides = {
  currentWallet: { id: 7 } as WalletType,
  addressesUnified: [{ encoded_address: "u1mine" } as UnifiedAddressClass],
};

describe("SavedAddress", () => {
  beforeEach(() => invoke.mockReset());

  it("Tests that the open wallet's address is refreshed and the others read once, the list reloaded, when the wallet is open", async () => {
    invoke.mockResolvedValue(true);
    const onSaved = jest.fn();
    render(<SavedAddress enabled={true} onSaved={onSaved} />, { contextOverrides });
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(2));
    expect(invoke).toHaveBeenCalledWith("wallets:refreshSavedAddress", 7);
    expect(invoke).toHaveBeenCalledWith("wallets:backfillSavedAddresses", 7);
  });

  it("Tests that nothing is asked when the wallet is still loading", () => {
    render(<SavedAddress enabled={false} onSaved={jest.fn()} />, { contextOverrides });
    expect(invoke).not.toHaveBeenCalled();
  });
});
