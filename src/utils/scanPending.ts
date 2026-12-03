import { native } from "../electronBridge";
import { SyncStatusType } from "../components/appstate/types/SyncStatusType";
import { SyncStatusScanRangePriorityEnum } from "../components/appstate/enums/SyncStatusScanRangePriorityEnum";

/** Whether a sync status still holds blocks to scan, which leave the notes below them possibly spent. */
export const rangesPending = (status: SyncStatusType): boolean =>
  !!status.scan_ranges?.some((range) => range.priority !== SyncStatusScanRangePriorityEnum.Scanned);

/** Asks zingolib whether its sync has blocks left to scan; a status it cannot give reads as none. */
export async function scanPending(): Promise<boolean> {
  try {
    return rangesPending(JSON.parse(await native.status_sync()) as SyncStatusType);
  } catch {
    return false;
  }
}
