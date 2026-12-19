import { renderHook, waitFor } from "@testing-library/react";
import { _clearReverseNamesForTests, resolveNames, useReverseNames } from "./reverseNames";
import { ServerChainNameEnum } from "../components/appstate";

jest.mock("../electronBridge");
let mockEnabled = true;
jest.mock("./useNameProfiles", () => ({
  useNameProfiles: () => ({ enabled: mockEnabled, setEnabled: jest.fn() }),
}));

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { ipcRenderer } = require("../electronBridge");

const main = ServerChainNameEnum.mainChainName;
const test = ServerChainNameEnum.testChainName;

/** Answers like the main process does, from a registry of name to address. */
const registry = (names: Record<string, string>) =>
  ipcRenderer.invoke.mockImplementation(async (channel: string, asked: string) => {
    if (channel === "zns:resolve") {
      return names[asked] ? { ok: true, address: names[asked] } : { ok: false, reason: "not-found" };
    }
    return { ok: true, names: Object.keys(names).filter((name) => names[name] === asked) };
  });

const asked = (channel: string) => ipcRenderer.invoke.mock.calls.filter(([c]: string[]) => c === channel);

const resolveAll = async (addresses: string[], chain = main, signal = new AbortController().signal) => {
  const found: Record<string, string> = {};
  await resolveNames(addresses, chain, (address, name) => (found[address] = name), signal);
  return found;
};

beforeEach(() => {
  mockEnabled = true;
  _clearReverseNamesForTests();
  ipcRenderer.invoke.mockReset();
});

describe("resolveNames", () => {
  it("names each address once, with the suffix a contact does not have", async () => {
    registry({ maria: "u1maria" });
    expect(await resolveAll(["u1maria", "u1nobody", "u1maria"])).toEqual({ u1maria: "maria.zec" });
    expect(asked("zns:reverse")).toHaveLength(2);
  });

  it("picks the same name whatever order the registry lists them in", async () => {
    registry({ zoe: "u1one", anna: "u1one", mia: "u1one" });
    expect(await resolveAll(["u1one"])).toEqual({ u1one: "anna.zec" });
  });

  it("drops a name that does not resolve back to exactly that address", async () => {
    ipcRenderer.invoke.mockImplementation(async (channel: string, name: string) =>
      channel === "zns:reverse"
        ? { ok: true, names: ["fake", "Not A Name", "real"] }
        : { ok: true, address: name === "real" ? "u1one" : "u1ONE" },
    );
    expect(await resolveAll(["u1one"])).toEqual({ u1one: "real.zec" });
    ipcRenderer.invoke.mockImplementation(async (channel: string) =>
      channel === "zns:reverse" ? { ok: true, names: ["fake"] } : { ok: true, address: "u1other" },
    );
    expect(await resolveAll(["u1two"])).toEqual({});
  });

  it("remembers found and not-found answers, each chain apart", async () => {
    registry({ maria: "u1maria" });
    await resolveAll(["u1maria", "u1nobody"]);
    ipcRenderer.invoke.mockClear();
    expect(await resolveAll(["u1maria", "u1nobody"])).toEqual({ u1maria: "maria.zec" });
    expect(ipcRenderer.invoke).not.toHaveBeenCalled();
    await resolveAll(["u1maria"], test);
    expect(ipcRenderer.invoke).toHaveBeenCalledWith("zns:reverse", "u1maria", test);
  });

  it("asks again after a network error, in either direction", async () => {
    ipcRenderer.invoke.mockResolvedValue({ ok: false, reason: "network" });
    expect(await resolveAll(["u1maria"])).toEqual({});
    ipcRenderer.invoke.mockRejectedValue(new Error("ipc"));
    expect(await resolveAll(["u1maria"])).toEqual({});
    ipcRenderer.invoke.mockImplementation(async (channel: string) =>
      channel === "zns:reverse" ? { ok: true, names: ["maria"] } : { ok: false, reason: "network" },
    );
    expect(await resolveAll(["u1maria"])).toEqual({});
    registry({ maria: "u1maria" });
    expect(await resolveAll(["u1maria"])).toEqual({ u1maria: "maria.zec" });
  });

  it("asks about four addresses at a time", async () => {
    let running = 0;
    let most = 0;
    ipcRenderer.invoke.mockImplementation(async () => {
      most = Math.max(most, ++running);
      await new Promise((resolve) => setTimeout(resolve, 1));
      running--;
      return { ok: true, names: [] };
    });
    await resolveAll(Array.from({ length: 20 }, (_, i) => `u1${i}`));
    expect(ipcRenderer.invoke).toHaveBeenCalledTimes(20);
    expect(most).toBe(4);
  });

  it("sends nothing more once stopped, not even the check of a name just found", async () => {
    const abort = new AbortController();
    ipcRenderer.invoke.mockImplementation(async () => {
      abort.abort();
      return { ok: true, names: ["maria"] };
    });
    expect(await resolveAll(["u1maria"], main, abort.signal)).toEqual({});
    expect(ipcRenderer.invoke).toHaveBeenCalledTimes(1);
  });
});

describe("useReverseNames", () => {
  const mount = () => renderHook(({ chain }) => useReverseNames(["u1maria"], chain), { initialProps: { chain: main } });

  it("asks nothing while the setting is off", () => {
    mockEnabled = false;
    registry({ maria: "u1maria" });
    const { result } = mount();
    expect(result.current.size).toBe(0);
    expect(ipcRenderer.invoke).not.toHaveBeenCalled();
  });

  it("names the addresses while it is on, and forgets them when it is turned off", async () => {
    registry({ maria: "u1maria" });
    const { result, rerender } = mount();
    await waitFor(() => expect(result.current.get("u1maria")).toBe("maria.zec"));
    mockEnabled = false;
    rerender({ chain: main });
    expect(result.current.size).toBe(0);
  });
});
