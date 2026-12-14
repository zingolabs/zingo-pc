import { createLucideIcon } from "lucide-react";

/** A migration to Ironwood: an arrow up over two layers, as in zingo-mobile. */
export const TxMigrationIcon = createLucideIcon("TxMigration", [
  ["path", { d: "M12 2.5v8.5", key: "arrow" }],
  ["path", { d: "m8.5 6 3.5-3.5 3.5 3.5", key: "head" }],
  ["path", { d: "m3 13 9 4.5 9-4.5", key: "upper" }],
  ["path", { d: "m3 17.5 9 4.5 9-4.5", key: "lower" }],
]);
