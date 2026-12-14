import type { Translate } from "../i18n/i18n";

/**
 * Dates in the user's language.
 *
 * Through `Intl.DateTimeFormat`, never `Date.prototype.toLocale*String`: the
 * SES lockdown the renderer runs under tames those down to `toDateString` and
 * `toTimeString`, so they read in English with the time zone spelled out
 * whatever the language. SES leaves `Intl` alone.
 */

const DAY_MS = 86_400_000;

const startOfDay = (d: Date): number => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

/** A transfer's time in a list: "Today · 14:05", "Yesterday · 09:30", "8 Dec". */
export function formatWhen(seconds: number, language: string, t: Translate, now: Date = new Date()): string {
  const date = new Date(seconds * 1000);
  const days = Math.round((startOfDay(now) - startOfDay(date)) / DAY_MS);
  const time = new Intl.DateTimeFormat(language, { hour: "2-digit", minute: "2-digit" }).format(date);
  if (days === 0) return t("dashboard.today", { time });
  if (days === 1) return t("dashboard.yesterday", { time });
  return new Intl.DateTimeFormat(language, { day: "numeric", month: "short" }).format(date);
}

/** The month a transfer falls in, heading its rows: "December 2026". */
export function formatMonth(seconds: number, language: string): string {
  return new Intl.DateTimeFormat(language, { month: "long", year: "numeric" }).format(new Date(seconds * 1000));
}

/** A transfer's full time, in its detail: "Dec 8, 2026, 02:05 PM". */
export function formatDateTime(seconds: number, language: string): string {
  return new Intl.DateTimeFormat(language, {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(seconds * 1000));
}

/** A time of day, from milliseconds: "14:05", or "02:05 PM" where the language says it so. */
export function formatClock(ms: number, language: string): string {
  return new Intl.DateTimeFormat(language, { hour: "2-digit", minute: "2-digit" }).format(new Date(ms));
}
