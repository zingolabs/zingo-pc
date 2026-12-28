// The main-process half of the new-version notice, reached in public/ directly.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { newestRelease, createReleaseCheck } = require("../../public/releaseCheck");

const entry = (tag) =>
  `<entry><link rel="alternate" type="text/html" href="https://github.com/zingolabs/zingo-pc/releases/tag/${tag}"/><title>${tag}</title></entry>`;
const feed = (...tags) => `<feed>${tags.map(entry).join("")}</feed>`;

describe("releaseCheck", () => {
  it("Tests that the newest release is taken by version, then build, whatever the feed's order", () => {
    expect(
      newestRelease(feed("zingo-pc-3.1.1-210", "zingo-pc-3.1.2-212", "zingo-pc-3.1.2-211", "zingo-pc-2.9.9-300")),
    ).toEqual({
      version: "3.1.2",
      build: 212,
      url: "https://github.com/zingolabs/zingo-pc/releases/tag/zingo-pc-3.1.2-212",
    });
  });

  it("Tests that links of any other shape or host are ignored", () => {
    const text =
      '<link href="https://github.com/evil/zingo-pc/releases/tag/zingo-pc-9.0.0-999"/>' +
      '<link href="https://github.com/zingolabs/zingo-pc/releases/tag/v9.0.0"/>' +
      '<link href="https://github.com/zingolabs/zingo-pc/releases/tag/zingo-pc-9.0.0-beta"/>';
    expect(newestRelease(text)).toBeNull();
  });

  it("Tests that the feed is read at most once a day, kept between launches", async () => {
    const stored = {};
    const store = { get: (k) => stored[k], set: (k, v) => (stored[k] = v) };
    const fetchText = jest.fn(async () => feed("zingo-pc-3.1.2-212"));
    let at = 1000;
    const check = createReleaseCheck({ fetchText, store, now: () => at });
    expect((await check.latest()).fresh).toBe(true);
    at += 23 * 60 * 60 * 1000;
    const again = createReleaseCheck({ fetchText, store, now: () => at });
    expect(await again.latest()).toMatchObject({ release: { build: 212 }, fresh: false });
    expect(fetchText).toHaveBeenCalledTimes(1);
    at += 2 * 60 * 60 * 1000;
    await again.latest();
    expect(fetchText).toHaveBeenCalledTimes(2);
  });

  it("Tests that a failed request is not remembered, so the next ask tries again", async () => {
    const stored = {};
    const store = { get: (k) => stored[k], set: (k, v) => (stored[k] = v) };
    const fetchText = jest
      .fn()
      .mockRejectedValueOnce(new Error("nym down"))
      .mockResolvedValue(feed("zingo-pc-3.1.2-212"));
    const check = createReleaseCheck({ fetchText, store });
    await expect(check.latest()).rejects.toThrow("nym down");
    expect(stored["updates.lastCheck"]).toBeUndefined();
    expect((await check.latest()).release.build).toBe(212);
  });
});
