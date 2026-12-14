import { scanCells, scanRangeState } from "./scanMap";
import { SyncStatusScanRangePriorityEnum, SyncStatusScanRangeType } from "../appstate";

const ranged = (start: number, end: number, priority: SyncStatusScanRangePriorityEnum): SyncStatusScanRangeType => ({
  start_block: start,
  end_block: end,
  priority,
});

describe("scanCells", () => {
  it("reads each cell at its midpoint", () => {
    const cells = scanCells(
      [
        ranged(100, 175, SyncStatusScanRangePriorityEnum.Scanned),
        ranged(175, 200, SyncStatusScanRangePriorityEnum.Scanning),
      ],
      4,
    );

    expect(cells.map((c) => c.state)).toEqual(["scanned", "scanned", "scanned", "scanning"]);
    expect(cells[0]).toMatchObject({ from: 100, to: 125 });
    expect(cells[3]).toMatchObject({ from: 175, to: 200 });
  });

  // The scale is the ranges' own span, so a wallet with no server tip — no
  // connection — still draws its map.
  it("does not depend on anything a server has to tell us", () => {
    const cells = scanCells(
      [
        ranged(2_000_000, 2_400_000, SyncStatusScanRangePriorityEnum.Scanned),
        ranged(2_400_000, 2_500_000, SyncStatusScanRangePriorityEnum.Historic),
      ],
      5,
    );

    expect(cells.map((c) => c.state)).toEqual(["scanned", "scanned", "scanned", "scanned", "low"]);
  });

  it("has nothing to draw for no ranges", () => {
    expect(scanCells([])).toEqual([]);
  });

  it("draws the full grid by default", () => {
    expect(scanCells([ranged(0, 10, SyncStatusScanRangePriorityEnum.Scanned)])).toHaveLength(104);
  });

  it("does not divide by zero on an empty span", () => {
    expect(scanCells([ranged(500, 500, SyncStatusScanRangePriorityEnum.Scanned)], 2)).toHaveLength(2);
  });
});

describe("scanRangeState", () => {
  it.each([
    [SyncStatusScanRangePriorityEnum.Scanned, "scanned"],
    [SyncStatusScanRangePriorityEnum.ScannedWithoutMapping, "pending"],
    [SyncStatusScanRangePriorityEnum.Scanning, "scanning"],
    [SyncStatusScanRangePriorityEnum.RefetchingNullifiers, "refetching"],
    [SyncStatusScanRangePriorityEnum.Verify, "high"],
    [SyncStatusScanRangePriorityEnum.ChainTip, "high"],
    [SyncStatusScanRangePriorityEnum.FoundNote, "high"],
    [SyncStatusScanRangePriorityEnum.OpenAdjacent, "high"],
    [SyncStatusScanRangePriorityEnum.Historic, "low"],
  ])("shows %s as %s", (priority, state) => {
    expect(scanRangeState(priority)).toBe(state);
  });

  it("shows a priority it does not know as still to scan", () => {
    expect(scanRangeState("Unknown" as SyncStatusScanRangePriorityEnum)).toBe("low");
  });
});
