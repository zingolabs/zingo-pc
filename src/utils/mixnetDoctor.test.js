/**
 * @jest-environment node
 */
// The main-process journal. It never runs in the renderer, so this reaches
// into public/ directly.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { createJournal } = require("../../public/mixnetDoctor");

describe("the journal", () => {
  it("keeps the newest entries and drops the oldest past its limit", () => {
    const journal = createJournal({ limit: 2, now: () => 7 });

    journal.note("info", "nym", "one");
    journal.note("warn", "nym", "two");
    journal.note("error", "nym", "three");

    expect(journal.list()).toEqual([
      { at: 7, level: "warn", source: "nym", text: "two" },
      { at: 7, level: "error", source: "nym", text: "three" },
    ]);
  });
});
