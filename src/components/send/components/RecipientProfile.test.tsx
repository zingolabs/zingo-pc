import React from "react";
import { act, renderHook, screen, waitFor } from "@testing-library/react";
import { render } from "../../../test-utils";
import { ServerChainNameEnum } from "../../appstate";
import { useNameProfiles } from "../../../utils/useNameProfiles";
import type { ZcashMeProfile, ZcashMeResult } from "../../../utils/zcashMe";
import RecipientProfile from "./RecipientProfile";

jest.mock("../../../electronBridge");
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { ipcRenderer } = require("../../../electronBridge");

const maria: ZcashMeProfile = {
  username: "maria",
  displayName: "Maria Lopez",
  address: "u1maria",
  addressVerified: true,
  links: [{ label: "maria", url: "https://x.com/maria" }],
};

let lookup: (name: string) => Promise<ZcashMeResult>;
const lookups = () =>
  (ipcRenderer.invoke as jest.Mock).mock.calls.filter(([channel]) => channel === "zcashme:lookup").map(([, n]) => n);

const switchProfiles = (enabled: boolean) => {
  const { result, unmount } = renderHook(() => useNameProfiles());
  act(() => result.current.setEnabled(enabled));
  unmount();
};

/** Long enough for a lookup that should not happen to have happened. */
const settle = () => act(() => new Promise<void>((done) => setTimeout(done, 20)));

beforeEach(() => {
  lookup = async () => ({ ok: true, profile: maria });
  (ipcRenderer.invoke as jest.Mock).mockReset().mockImplementation(async (channel: string, arg: string) => {
    if (channel === "zcashme:lookup") return lookup(arg);
    return channel === "loadSettings" ? {} : undefined;
  });
});

// First on purpose: the switch is read from the settings once per run.
describe("with profiles never turned on", () => {
  it("Tests that no request goes out and nothing shows", async () => {
    render(<RecipientProfile name="maria.zec" address="u1maria" />);
    await waitFor(() => expect(ipcRenderer.invoke).toHaveBeenCalledWith("loadSettings"));
    await settle();
    expect(lookups()).toEqual([]);
    expect(screen.queryByText(/zcash\.me/i)).not.toBeInTheDocument();
  });
});

describe("with profiles on", () => {
  beforeEach(() => switchProfiles(true));

  it("Tests that a proved address shows the name, the links as plain text and the verified badge", async () => {
    render(<RecipientProfile name="maria.zec" address="u1maria" />);
    expect(await screen.findByText("Maria Lopez")).toBeInTheDocument();
    expect(screen.getByText("Verified on Zcash.me")).toBeInTheDocument();
    expect(screen.getByText(/x\.com\/maria/)).toBeInTheDocument();
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
    expect(lookups()).toEqual(["maria"]);
  });

  it("Tests that an address never proved is not called verified", async () => {
    lookup = async () => ({ ok: true, profile: { ...maria, displayName: null, addressVerified: false } });
    render(<RecipientProfile name="maria.zec" address="u1maria" />);
    expect(await screen.findByText("maria")).toBeInTheDocument();
    expect(screen.getByText("Not verified")).toBeInTheDocument();
    expect(screen.queryByText("Verified on Zcash.me")).not.toBeInTheDocument();
  });

  it("Tests that a profile holding another address asks the user to check", async () => {
    render(<RecipientProfile name="maria.zec" address="u1other" />);
    expect(await screen.findByText("Different address")).toBeInTheDocument();
    expect(screen.getByText(/holds a different address/)).toBeInTheDocument();
    expect(screen.queryByText("Verified on Zcash.me")).not.toBeInTheDocument();
  });

  it("Tests that the badge follows the address being paid without another lookup", async () => {
    const { rerender } = render(<RecipientProfile name="maria.zec" address="u1maria" />);
    await screen.findByText("Verified on Zcash.me");
    rerender(<RecipientProfile name="maria.zec" address="u1moved" />);
    expect(screen.queryByText("Verified on Zcash.me")).not.toBeInTheDocument();
    expect(screen.getByText("Different address")).toBeInTheDocument();
    expect(lookups()).toEqual(["maria"]);
  });

  it.each<[string, () => Promise<ZcashMeResult>]>([
    ["no profile", async () => ({ ok: false, reason: "not-found" })],
    ["a network failure", async () => ({ ok: false, reason: "network" })],
    ["a broken channel", () => Promise.reject(new Error("no handler"))],
  ])("Tests that %s shows nothing", async (_what, answer) => {
    lookup = answer;
    render(<RecipientProfile name="maria.zec" address="u1maria" />);
    await waitFor(() => expect(lookups()).toEqual(["maria"]));
    await settle();
    expect(screen.queryByText(/zcash\.me/i)).not.toBeInTheDocument();
  });

  it("Tests that an answer for the previous recipient is ignored", async () => {
    const release: Record<string, (r: ZcashMeResult) => void> = {};
    lookup = (name) => new Promise((done) => (release[name] = done));
    const { rerender } = render(<RecipientProfile name="maria.zec" address="u1maria" />);
    rerender(<RecipientProfile name="bob.zec" address="u1bob" />);
    await act(async () =>
      release.bob({ ok: true, profile: { ...maria, username: "bob", displayName: "Bob", address: "u1bob" } }),
    );
    await act(async () => release.maria({ ok: true, profile: maria }));
    expect(screen.getByText("Bob")).toBeInTheDocument();
    expect(screen.queryByText("Maria Lopez")).not.toBeInTheDocument();
  });

  it("Tests that the previous recipient's profile goes away at once", async () => {
    const { rerender } = render(<RecipientProfile name="maria.zec" address="u1maria" />);
    await screen.findByText("Maria Lopez");
    lookup = () => new Promise(() => {});
    rerender(<RecipientProfile name="bob.zec" address="u1maria" />);
    expect(screen.queryByText("Maria Lopez")).not.toBeInTheDocument();
  });

  // Zcash.me holds mainnet addresses only, so any testnet payment would read as a mismatch.
  it("Tests that nothing is asked on testnet", async () => {
    render(<RecipientProfile name="maria.zec" address="utest1maria" />, {
      contextOverrides: { currentWallet: { chain_name: ServerChainNameEnum.testChainName } as any },
    });
    await settle();
    expect(lookups()).toEqual([]);
  });

  it("Tests that turning profiles off hides the profile", async () => {
    render(<RecipientProfile name="maria.zec" address="u1maria" />);
    await screen.findByText("Maria Lopez");
    switchProfiles(false);
    expect(screen.queryByText("Maria Lopez")).not.toBeInTheDocument();
  });
});
