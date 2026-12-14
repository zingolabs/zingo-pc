import type { InfoClass } from "../appstate";

/**
 * Whether the migration is offered: a wallet that can spend, with legacy
 * Orchard to move or a migration running or just finished (its status lasts
 * until dismissed).
 */
export const migrationOffered = (info: InfoClass, readOnly: boolean): boolean =>
  !readOnly && (info.orchardMigratable > 0 || info.migrationInProgress);
