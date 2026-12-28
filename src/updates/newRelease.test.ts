import { confirmsLatest, isNewer, parseAppVersion } from "./newRelease";

jest.mock("../electronBridge");

const release = (version: string, build: number) => ({ version, build, url: "u" });

describe("newRelease", () => {
  it("Tests that the app's version and build are read from its label", () => {
    expect(parseAppVersion("3.1.2 (212)")).toEqual([3, 1, 2, 212]);
    expect(parseAppVersion("3.1.2")).toBeNull();
  });

  it("Tests that a later version, or a later build of the same version, is newer", () => {
    expect(isNewer(release("3.1.3", 1), "3.1.2 (212)")).toBe(true);
    expect(isNewer(release("3.1.2", 213), "3.1.2 (212)")).toBe(true);
    expect(isNewer(release("3.10.0", 1), "3.9.9 (500)")).toBe(true);
  });

  it("Tests that the same or an older release is not newer", () => {
    expect(isNewer(release("3.1.2", 212), "3.1.2 (212)")).toBe(false);
    expect(isNewer(release("3.1.1", 999), "3.1.2 (212)")).toBe(false);
    expect(isNewer(release("x", 1), "3.1.2 (212)")).toBe(false);
  });

  it("Tests that only a check that read the feed now, and found nothing newer, confirms the latest", () => {
    expect(confirmsLatest({ release: release("3.1.2", 212), fresh: true, checkedAt: 1 }, "3.1.2 (212)")).toBe(true);
    expect(confirmsLatest({ release: release("3.1.2", 212), fresh: false, checkedAt: 1 }, "3.1.2 (212)")).toBe(false);
    expect(confirmsLatest({ release: release("3.1.3", 1), fresh: true, checkedAt: 1 }, "3.1.2 (212)")).toBe(false);
    expect(confirmsLatest({ release: null, fresh: true, checkedAt: 1 }, "3.1.2 (212)")).toBe(false);
    expect(confirmsLatest(null, "3.1.2 (212)")).toBe(false);
  });
});
