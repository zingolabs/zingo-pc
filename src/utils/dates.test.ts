import { formatDateTime, formatMonth, formatWhen } from "./dates";
import type { Translate } from "../i18n/i18n";

const t: Translate = (key, options) => `${key}:${(options as { time?: string } | undefined)?.time ?? ""}`;
const at = (y: number, m: number, d: number, h = 14, min = 5) => new Date(y, m, d, h, min).getTime() / 1000;
const now = new Date(2026, 11, 8, 18, 0);

describe("formatWhen", () => {
  it("says today and yesterday with the time", () => {
    expect(formatWhen(at(2026, 11, 8), "en", t, now)).toBe("dashboard.today:02:05 PM");
    expect(formatWhen(at(2026, 11, 7), "en", t, now)).toBe("dashboard.yesterday:02:05 PM");
  });

  it("gives the day and month further back, in the user's language", () => {
    expect(formatWhen(at(2026, 10, 3), "en", t, now)).toBe("Nov 3");
    expect(formatWhen(at(2026, 10, 3), "es", t, now)).toBe("3 nov");
  });
});

describe("formatMonth", () => {
  it("names the month and the year", () => {
    expect(formatMonth(at(2026, 11, 8), "en")).toBe("December 2026");
    expect(formatMonth(at(2026, 11, 8), "es")).toBe("diciembre de 2026");
  });
});

describe("formatDateTime", () => {
  it("gives the date and the time", () => {
    expect(formatDateTime(at(2026, 11, 8), "en")).toBe("Dec 8, 2026, 02:05 PM");
  });
});
