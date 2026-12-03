import { rangesPending } from "./scanPending";
import { SyncStatusScanRangePriorityEnum } from "../components/appstate/enums/SyncStatusScanRangePriorityEnum";

jest.mock("../electronBridge");

const range = (priority: SyncStatusScanRangePriorityEnum) => ({ priority, start_block: 1, end_block: 2 });

describe("scan pending", () => {
  it("has blocks to scan when any range is not scanned yet", () => {
    expect(
      rangesPending({
        scan_ranges: [range(SyncStatusScanRangePriorityEnum.Scanned), range(SyncStatusScanRangePriorityEnum.ChainTip)],
      }),
    ).toBe(true);
  });

  it("has nothing to scan when every range is scanned or no range is known", () => {
    expect(rangesPending({ scan_ranges: [range(SyncStatusScanRangePriorityEnum.Scanned)] })).toBe(false);
    expect(rangesPending({})).toBe(false);
  });
});
