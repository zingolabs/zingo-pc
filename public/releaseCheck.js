// The newest zingo-pc release, read from GitHub's releases feed over Nym. Only
// links of the exact release-tag shape count, so a notice can only ever point
// at our own releases page.

const FEED_URL = "https://github.com/zingolabs/zingo-pc/releases.atom";
const TAG_LINK = /href="(https:\/\/github\.com\/zingolabs\/zingo-pc\/releases\/tag\/zingo-pc-(\d+)\.(\d+)\.(\d+)-(\d+))"/g;
const CHECK_EVERY_MS = 24 * 60 * 60 * 1000;

/** @returns {{ version: string, build: number, url: string } | null} */
function newestRelease(feed) {
  let newest = null;
  let newestKey = null;
  for (const m of String(feed).matchAll(TAG_LINK)) {
    const key = [Number(m[2]), Number(m[3]), Number(m[4]), Number(m[5])];
    if (!newestKey || compareKeys(key, newestKey) > 0) {
      newestKey = key;
      newest = { version: `${m[2]}.${m[3]}.${m[4]}`, build: Number(m[5]), url: m[1] };
    }
  }
  return newest;
}

function compareKeys(a, b) {
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return a[i] - b[i];
  }
  return 0;
}

/**
 * At most one feed request a day, the answer kept between launches; `fresh`
 * says the feed was read this time, `checkedAt` when it last was. A failed request is not remembered, so
 * the next launch tries again.
 */
function createReleaseCheck({ fetchText, store, now = () => Date.now() }) {
  let inFlight = null;
  return {
    latest: async () => {
      const cached = store.get("updates.lastCheck");
      if (cached && now() - cached.at < CHECK_EVERY_MS) return { release: cached.release, fresh: false, checkedAt: cached.at };
      inFlight ??= (async () => {
        try {
          const release = newestRelease(await fetchText(FEED_URL));
          const at = now();
          store.set("updates.lastCheck", { at, release });
          return { release, fresh: true, checkedAt: at };
        } finally {
          inFlight = null;
        }
      })();
      return inFlight;
    },
  };
}

module.exports = { FEED_URL, newestRelease, createReleaseCheck };
