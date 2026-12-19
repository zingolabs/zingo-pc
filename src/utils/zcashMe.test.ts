import { profileTrust, resolveZcashMeProfile, ZcashMeProfile } from "./zcashMe";

jest.mock("../electronBridge");
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { ipcRenderer } = require("../electronBridge");

const profile: ZcashMeProfile = {
  username: "maria",
  displayName: "Maria",
  address: "u1maria",
  addressVerified: true,
  links: [],
};

describe("profileTrust", () => {
  it("is verified when the profile proved it owns the address being paid", () => {
    expect(profileTrust(profile, "u1maria")).toBe("verified");
  });
  it("is unverified when the address matches but was never proved", () => {
    expect(profileTrust({ ...profile, addressVerified: false }, "u1maria")).toBe("unverified");
  });
  it("is mismatch when the profile holds another address, verified or not", () => {
    expect(profileTrust(profile, "u1other")).toBe("mismatch");
  });
});

describe("resolveZcashMeProfile", () => {
  beforeEach(() => ipcRenderer.invoke.mockReset());

  it("asks main for the bare name of an alias", async () => {
    ipcRenderer.invoke.mockResolvedValue({ ok: true, profile });
    expect(await resolveZcashMeProfile("Maria.zec")).toEqual({ ok: true, profile });
    expect(ipcRenderer.invoke).toHaveBeenCalledWith("zcashme:lookup", "maria");
  });
});
