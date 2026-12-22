import {
  isSameZnsAlias,
  isZnsAlias,
  extractZnsName,
  labelWithZnsAlias,
  znsAliasInLabel,
  resolveZnsAlias,
  znsHistory,
  _clearZnsCacheForTests,
} from "./zns";
import { ServerChainNameEnum } from "../components/appstate";

jest.mock("../electronBridge");
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { ipcRenderer } = require("../electronBridge");

describe("zns utility", () => {
  describe("isZnsAlias", () => {
    it.each([
      ["alice.zcash", true],
      ["bob123.zcash", true],
      ["Alice.zcash", true],
      // Edge hands out names in this form, against the same registry.
      ["alice.zec", true],
      ["bob123.zec", true],
      ["ALICE.ZEC", true],
      ["alice", false],
      ["alice.zcash.zcash", false],
      ["", false],
      ["u1qq...fff", false],
      ["alice space.zcash", false],
      ["alice@.zcash", false],
      // The list is closed on purpose: a suffix nobody issues is a mistyped
      // address, and resolving it would hand back someone else's.
      ["alice.zzzzzzzzzzz", false],
      ["alice.com", false],
      ["alice.zcash.zec", false],
    ])("isZnsAlias(%j) === %s", (input, expected) => {
      expect(isZnsAlias(input)).toBe(expected);
    });
  });

  describe("extractZnsName", () => {
    it("strips the suffix and lowercases", () => {
      expect(extractZnsName("Alice.zcash")).toBe("alice");
      expect(extractZnsName("BOB123.ZCASH")).toBe("bob123");
    });

    // Both suffixes name the same registration: the registry stores the bare
    // label and never sees either one.
    it("reaches the same name through either suffix", () => {
      expect(extractZnsName("alice.zec")).toBe("alice");
      expect(extractZnsName("Alice.ZEC")).toBe(extractZnsName("Alice.zcash"));
    });
    it("returns null for non-aliases", () => {
      expect(extractZnsName("alice")).toBeNull();
      expect(extractZnsName("")).toBeNull();
      expect(extractZnsName("u1qq...fff")).toBeNull();
    });
  });

  describe("labelWithZnsAlias", () => {
    it("puts the alias at the end of the label, in parentheses", () => {
      expect(labelWithZnsAlias("Pepe", "pepe.zec")).toBe("Pepe (pepe.zec)");
    });

    it("writes the alias in lower case, and trims both", () => {
      expect(labelWithZnsAlias(" Pepe ", " Pepe.ZEC ")).toBe("Pepe (pepe.zec)");
    });

    // The migration runs at every start until it succeeds.
    it("adds nothing when the label already ends with the alias", () => {
      expect(labelWithZnsAlias("Pepe (pepe.zec)", "pepe.zec")).toBe("Pepe (pepe.zec)");
    });
  });

  describe("znsAliasInLabel", () => {
    it("reads back the one alias a label ends with", () => {
      expect(znsAliasInLabel("Pepe (Pepe.ZEC)")).toBe("pepe.zec");
      expect(znsAliasInLabel(labelWithZnsAlias("Alice", "alice.zcash"))).toBe("alice.zcash");
    });

    it("reads nothing from two aliases, one in the middle, or none", () => {
      expect(znsAliasInLabel("Pepe (a.zec) (b.zec)")).toBeNull();
      expect(znsAliasInLabel("Pepe (a.zec) old")).toBeNull();
      expect(znsAliasInLabel("Pepe (work)")).toBeNull();
    });
  });

  describe("isSameZnsAlias", () => {
    // One registration, two ways of writing it. Filing them as separate
    // contacts would show the user two entries resolving to one address.
    it("sees through the suffix", () => {
      expect(isSameZnsAlias("pepe.zcash", "pepe.zec")).toBe(true);
    });

    it("sees through the case", () => {
      expect(isSameZnsAlias("Pepe.ZCASH", "pepe.zcash")).toBe(true);
    });

    it("keeps different names apart", () => {
      expect(isSameZnsAlias("pepe.zcash", "juan.zec")).toBe(false);
    });

    // Two addresses are not "the same name" just because neither is one.
    it("is false when either side is not an alias", () => {
      expect(isSameZnsAlias("u1qq...fff", "u1qq...fff")).toBe(false);
      expect(isSameZnsAlias("pepe.zcash", "")).toBe(false);
      expect(isSameZnsAlias("", "")).toBe(false);
    });
  });

  describe("resolveZnsAlias", () => {
    beforeEach(() => {
      _clearZnsCacheForTests();
      ipcRenderer.invoke.mockReset();
    });

    it("returns the address when ZNS resolves the name (IPC ok)", async () => {
      ipcRenderer.invoke.mockResolvedValue({ ok: true, address: "u1qq...mainnet" });
      const result = await resolveZnsAlias("alice.zcash", ServerChainNameEnum.mainChainName);
      expect(result).toEqual({ ok: true, address: "u1qq...mainnet" });
      expect(ipcRenderer.invoke).toHaveBeenCalledWith("zns:resolve", "alice", ServerChainNameEnum.mainChainName);
    });

    // Mainnet's indexer now serves the new mint, which spells actions in
    // lowercase ("claim") and names a purchase "sale".
    it("reads the action in any case, and drops one it does not know", async () => {
      const actionOf = async (lastAction: unknown) => {
        _clearZnsCacheForTests();
        ipcRenderer.invoke.mockResolvedValue({ ok: true, address: "u1qq", action: lastAction, height: 3_680_208 });
        const result = await resolveZnsAlias("alice.zec", ServerChainNameEnum.mainChainName, { fresh: true });
        return result.ok ? result.action : "not ok";
      };
      expect(await actionOf("claim")).toBe("CLAIM");
      expect(await actionOf("sale")).toBe("SALE");
      expect(await actionOf("UPDATE")).toBe("UPDATE");
      expect(await actionOf("rename")).toBeUndefined();
      expect(await actionOf(42)).toBeUndefined();
    });

    it("reads a name's history from IPC, and nothing when IPC fails", async () => {
      ipcRenderer.invoke.mockResolvedValue({
        ok: true,
        events: [
          { action: "claim", address: "u1old", height: 100, index: 0 },
          { action: "update", address: "u1new", height: 200 },
          { action: "claim", address: "u1x", height: "bad" },
        ],
      });
      expect(await znsHistory("pepe.zec", ServerChainNameEnum.mainChainName)).toEqual([
        { action: "CLAIM", address: "u1old", height: 100, index: 0 },
        { action: "UPDATE", address: "u1new", height: 200, index: 0 },
      ]);
      expect(ipcRenderer.invoke).toHaveBeenCalledWith("zns:events", "pepe", ServerChainNameEnum.mainChainName);

      ipcRenderer.invoke.mockResolvedValue({ ok: false });
      expect(await znsHistory("pepe.zec", ServerChainNameEnum.mainChainName)).toBeUndefined();
    });

    it("passes the bare name to IPC (strips .zcash)", async () => {
      ipcRenderer.invoke.mockResolvedValue({ ok: true, address: "u1qq...xxx" });
      await resolveZnsAlias("Bob123.ZCASH", ServerChainNameEnum.testChainName);
      expect(ipcRenderer.invoke).toHaveBeenCalledWith("zns:resolve", "bob123", ServerChainNameEnum.testChainName);
    });

    it("returns not-found when IPC reports not-found", async () => {
      ipcRenderer.invoke.mockResolvedValue({ ok: false, reason: "not-found" });
      const result = await resolveZnsAlias("ghost.zcash", ServerChainNameEnum.mainChainName);
      expect(result).toEqual({ ok: false, reason: "not-found" });
    });

    it("returns invalid-name for disallowed characters without calling IPC", async () => {
      const result = await resolveZnsAlias("ALICE!.zcash", ServerChainNameEnum.mainChainName);
      expect(result).toEqual({ ok: false, reason: "invalid-name" });
      expect(ipcRenderer.invoke).not.toHaveBeenCalled();
    });

    it("forwards unsupported-chain from main", async () => {
      ipcRenderer.invoke.mockResolvedValue({ ok: false, reason: "unsupported-chain" });
      const result = await resolveZnsAlias("alice.zcash", "" as ServerChainNameEnum | "");
      expect(result).toEqual({ ok: false, reason: "unsupported-chain" });
    });

    it("asks again with fresh, past a cached answer", async () => {
      ipcRenderer.invoke
        .mockResolvedValueOnce({ ok: true, address: "u1old" })
        .mockResolvedValueOnce({ ok: true, address: "u1new" });
      await resolveZnsAlias("pepe.zec", ServerChainNameEnum.mainChainName);
      expect(await resolveZnsAlias("pepe.zec", ServerChainNameEnum.mainChainName)).toEqual({
        ok: true,
        address: "u1old",
      });
      expect(await resolveZnsAlias("pepe.zec", ServerChainNameEnum.mainChainName, { fresh: true })).toEqual({
        ok: true,
        address: "u1new",
      });
      expect(await resolveZnsAlias("pepe.zec", ServerChainNameEnum.mainChainName)).toEqual({
        ok: true,
        address: "u1new",
      });
    });

    it("forwards network errors from main", async () => {
      ipcRenderer.invoke.mockResolvedValue({ ok: false, reason: "network" });
      const result = await resolveZnsAlias("alice.zcash", ServerChainNameEnum.mainChainName);
      expect(result).toEqual({ ok: false, reason: "network" });
    });

    it("caches successful resolutions and does not call IPC twice", async () => {
      ipcRenderer.invoke.mockResolvedValue({ ok: true, address: "u1qq...cached" });
      const a = await resolveZnsAlias("alice.zcash", ServerChainNameEnum.mainChainName);
      const b = await resolveZnsAlias("alice.zcash", ServerChainNameEnum.mainChainName);
      expect(a).toEqual(b);
      expect(ipcRenderer.invoke).toHaveBeenCalledTimes(1);
    });

    it("caches not-found responses (negative caching)", async () => {
      ipcRenderer.invoke.mockResolvedValue({ ok: false, reason: "not-found" });
      await resolveZnsAlias("ghost.zcash", ServerChainNameEnum.mainChainName);
      await resolveZnsAlias("ghost.zcash", ServerChainNameEnum.mainChainName);
      expect(ipcRenderer.invoke).toHaveBeenCalledTimes(1);
    });

    it("does NOT cache network errors (retries on next call)", async () => {
      ipcRenderer.invoke.mockResolvedValue({ ok: false, reason: "network" });
      await resolveZnsAlias("alice.zcash", ServerChainNameEnum.mainChainName);
      await resolveZnsAlias("alice.zcash", ServerChainNameEnum.mainChainName);
      expect(ipcRenderer.invoke).toHaveBeenCalledTimes(2);
    });

    it("separates cache by chain (mainnet vs testnet are different keys)", async () => {
      ipcRenderer.invoke
        .mockResolvedValueOnce({ ok: true, address: "u1qq...main" })
        .mockResolvedValueOnce({ ok: true, address: "utest1qq...test" });
      const main = await resolveZnsAlias("alice.zcash", ServerChainNameEnum.mainChainName);
      const test = await resolveZnsAlias("alice.zcash", ServerChainNameEnum.testChainName);
      expect(main).toEqual({ ok: true, address: "u1qq...main" });
      expect(test).toEqual({ ok: true, address: "utest1qq...test" });
      expect(ipcRenderer.invoke).toHaveBeenCalledTimes(2);
    });
  });
});
