import { SyncStatusScanRangePriorityEnum, SyncStatusScanRangeType } from "../appstate";

/** What a scan range shows on the map. The same six states as zingo-mobile. */
export type ScanStateType = "scanned" | "pending" | "scanning" | "refetching" | "high" | "low";

/** The state of a range. Anything unrecognised is still to scan, so low. */
export function scanRangeState(priority: SyncStatusScanRangePriorityEnum): ScanStateType {
  switch (priority) {
    case SyncStatusScanRangePriorityEnum.Scanned:
      return "scanned";
    // Scanned, its nullifiers not mapped: only its spends are refetched later.
    case SyncStatusScanRangePriorityEnum.ScannedWithoutMapping:
      return "pending";
    case SyncStatusScanRangePriorityEnum.Scanning:
      return "scanning";
    // Refetching those nullifiers now.
    case SyncStatusScanRangePriorityEnum.RefetchingNullifiers:
      return "refetching";
    case SyncStatusScanRangePriorityEnum.Verify:
    case SyncStatusScanRangePriorityEnum.ChainTip:
    case SyncStatusScanRangePriorityEnum.FoundNote:
    case SyncStatusScanRangePriorityEnum.OpenAdjacent:
      return "high";
    default:
      return "low";
  }
}

export const SCAN_STATE_COLOR: Record<ScanStateType, string> = {
  scanned: "var(--fg-accent)",
  pending: "var(--fg-scan-pending)",
  scanning: "var(--fg-warning)",
  refetching: "var(--fg-syncing)",
  high: "var(--fg-view-only)",
  low: "var(--border-muted)",
};

/** Legend order and zingo-mobile's translation keys. */
export const SCAN_LEGEND: { state: ScanStateType; key: string }[] = [
  { state: "scanned", key: "sync.legend-scanned" },
  { state: "pending", key: "sync.legend-scanned-pending" },
  { state: "scanning", key: "sync.legend-scanning" },
  { state: "refetching", key: "sync.legend-refetching" },
  { state: "high", key: "sync.legend-high" },
  { state: "low", key: "sync.legend-low" },
];

export const MAP_COLS = 52;
export const MAP_ROWS = 2;

export type ScanCell = { state: ScanStateType; from: number; to: number };

/**
 * One state per map cell, read at the cell's midpoint as zingo-mobile's map
 * does, filled row by row from the oldest block.
 *
 * Scaled to the span the ranges themselves cover, not the server's tip minus
 * the birthday: offline the tip reads 0 and the map would vanish while its
 * legend and percentage, read from the wallet, stayed on screen.
 */
export function scanCells(ranges: SyncStatusScanRangeType[], count: number = MAP_COLS * MAP_ROWS): ScanCell[] {
  if (ranges.length === 0) return [];
  const start: number = ranges.reduce((low, range) => Math.min(low, range.start_block), Infinity);
  const end: number = ranges.reduce((high, range) => Math.max(high, range.end_block), -Infinity);
  const span: number = Math.max(1, end - start);
  return Array.from({ length: count }, (_, i) => {
    const from: number = Math.floor(start + (i * span) / count);
    const to: number = Math.floor(start + ((i + 1) * span) / count);
    const mid: number = start + ((i + 0.5) * span) / count;
    const hit = ranges.find((r) => mid >= r.start_block && mid < r.end_block);
    return { state: hit ? scanRangeState(hit.priority) : "low", from, to };
  });
}
