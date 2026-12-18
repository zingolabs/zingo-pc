// The main-process journal for the Nym doctor: what main saw happen to the
// mixnet. It lives here rather than in electron.js so a test can drive it
// without Electron, the way serverRegistry.js does.

// A long enough tail to hold a night of reconnects.
const JOURNAL_LIMIT = 1000;

// Held in memory only and gone with the session. It is a record of when this
// wallet was active, so it reaches disk only if the user copies the report
// somewhere themselves.
function createJournal({ limit = JOURNAL_LIMIT, now = Date.now } = {}) {
  const entries = [];
  return {
    note(level, source, text) {
      entries.push({ at: now(), level, source, text });
      if (entries.length > limit) entries.shift();
    },
    list: () => entries.slice(),
  };
}

module.exports = { createJournal };
