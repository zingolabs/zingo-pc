import { AddressBookEntryClass, ValueTransferClass, ValueTransferKindEnum, ValueTransferStatusEnum } from "../appstate";
import { addressName } from "../addressBook/AddressbookImpl";
import { contactTone } from "../addressBook/contactKind";
import type { AvatarTone } from "../ui/Avatar";

export const TOP = 5;
export const MIN_WEEKS = 4;
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const TONES = [1, 2, 3, 4, 5] as const;

export type CategoryTone = (typeof TONES)[number];

export type Cell = { amount: number; sends: number; bytes: number };

export type Group =
  | { kind: "recipient"; address: string; name: string; contact: boolean; tone: CategoryTone | "neutral" }
  | { kind: "others"; count: number; tone: "neutral" };

export type Insight = {
  weeks: number;
  /** End of the last week, local midnight after today. */
  end: number;
  groups: Group[];
  /** cells[group][week], oldest week first. */
  cells: Cell[][];
  /** The fees of the transactions behind the sends, and how many there were, per week. */
  fees: number[];
  txs: number[];
};

export type Metric = "amount" | "sends";

const encoder = new TextEncoder();

const empty = (): Cell => ({ amount: 0, sends: 0, bytes: 0 });

/** A group's colour as a CSS value: its category, or muted. */
export const colorOf = (tone: AvatarTone): string =>
  typeof tone === "number" ? `var(--fg-category-${tone})` : "var(--fg-muted)";

/** Payments the wallet sent to an address, each recipient line on its own; failed ones paid nothing. */
const sendsOf = (transfers: ValueTransferClass[]): ValueTransferClass[] =>
  transfers.filter(
    (vt) => vt.type === ValueTransferKindEnum.sent && !!vt.address && vt.status !== ValueTransferStatusEnum.failed,
  );

/** Weekly sends per recipient: the five largest by amount, then the rest together. */
export const buildInsight = (transfers: ValueTransferClass[], book: AddressBookEntryClass[], now: Date): Insight => {
  const sends = sendsOf(transfers);
  const endDate = new Date(now);
  endDate.setHours(24, 0, 0, 0);
  const end = endDate.getTime();
  const first = sends.reduce((min, vt) => Math.min(min, vt.time * 1000), end - WEEK_MS);
  const weeks = Math.max(MIN_WEEKS, Math.floor((end - first) / WEEK_MS) + 1);
  const weekOf = (vt: ValueTransferClass): number => weeks - 1 - Math.floor((end - vt.time * 1000) / WEEK_MS);

  const totals = new Map<string, number>();
  sends.forEach((vt) => totals.set(vt.address ?? "", (totals.get(vt.address ?? "") ?? 0) + vt.amount));
  const ranked = [...totals.entries()].sort((a, b) => b[1] - a[1]).map(([address]) => address);
  const top = ranked.slice(0, TOP);
  const rest = ranked.length - top.length;

  /** The contact's own label picks its colour, as in the Address Book; a wallet tag stands in. */
  const toneLabel = (address: string): string | undefined =>
    (book.find((e) => !e.own && e.address === address) ?? book.find((e) => e.address === address))?.label;
  const contactTones = top.map(toneLabel).flatMap((label) => (label ? [contactTone(label)] : []));
  const free: CategoryTone[] = TONES.filter((tone) => !contactTones.includes(tone));
  const groups: Group[] = top.map((address) => {
    const label = toneLabel(address);
    return {
      kind: "recipient",
      address,
      name: label ? addressName(book, address) : "",
      contact: !!label,
      tone: label ? (contactTone(label) as CategoryTone) : (free.shift() ?? "neutral"),
    };
  });
  if (rest > 0) groups.push({ kind: "others", count: rest, tone: "neutral" });

  const cells = groups.map(() => Array.from({ length: weeks }, empty));
  const fees: number[] = Array.from({ length: weeks }, () => 0);
  const txs: number[] = Array.from({ length: weeks }, () => 0);
  const counted = new Set<string>();
  const paid = new Set<string>();
  sends.forEach((vt) => {
    const address = vt.address ?? "";
    const at = top.indexOf(address);
    const g = at >= 0 ? at : groups.length - 1;
    const w = weekOf(vt);
    if (w < 0 || w >= weeks) return;
    const cell = cells[g][w];
    cell.amount += vt.amount;
    cell.bytes += encoder.encode((vt.memos ?? []).join("")).length;
    const key = `${vt.txid}:${address}`;
    if (!counted.has(key)) {
      counted.add(key);
      cell.sends += 1;
    }
    // Each recipient line repeats its transaction's fee: count it once.
    if (!paid.has(vt.txid)) {
      paid.add(vt.txid);
      fees[w] += vt.fee ?? 0;
      txs[w] += 1;
    }
  });

  return { weeks, end, groups, cells, fees, txs };
};

/** One group's sum over weeks a..b inclusive. */
export const groupTotal = (insight: Insight, g: number, a: number, b: number): Cell =>
  insight.cells[g]
    .slice(a, b + 1)
    .reduce(
      (sum, c) => ({ amount: sum.amount + c.amount, sends: sum.sends + c.sends, bytes: sum.bytes + c.bytes }),
      empty(),
    );

/** The fees paid over weeks a..b inclusive, and over how many transactions. */
export const feeTotal = (insight: Insight, a: number, b: number): { amount: number; txs: number } => ({
  amount: insight.fees.slice(a, b + 1).reduce((s, f) => s + f, 0),
  txs: insight.txs.slice(a, b + 1).reduce((s, n) => s + n, 0),
});

export const metricOf = (cell: Cell, metric: Metric): number => (metric === "amount" ? cell.amount : cell.sends);

const HALF_DAY_MS = 12 * 60 * 60 * 1000;

/** The last day of week w, at noon: a day for labels, safe across a clock change. */
export const weekEnd = (insight: Insight, w: number): Date =>
  new Date(insight.end - (insight.weeks - 1 - w) * WEEK_MS - HALF_DAY_MS);

/** The first day of week w, at noon. */
export const weekStart = (insight: Insight, w: number): Date =>
  new Date(insight.end - (insight.weeks - w) * WEEK_MS + HALF_DAY_MS);

/** A round axis top a little above the largest bar. */
export const niceTop = (max: number, metric: Metric): number => {
  if (metric === "sends") return Math.max(2, Math.ceil(max * 1.15));
  if (max <= 0) return 1;
  const v = max * 1.08;
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  const m = v / p;
  return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 2.5 ? 2.5 : m <= 5 ? 5 : 10) * p;
};
