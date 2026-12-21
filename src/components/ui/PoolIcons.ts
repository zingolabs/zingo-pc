import { createLucideIcon } from "lucide-react";

/** Mobile's LogIcon, the Ironwood pool's mark: a cut log. */
export const LogIcon = createLucideIcon("Log", [
  ["ellipse", { cx: "12", cy: "5.5", rx: "6", ry: "2.5", key: "top" }],
  ["path", { d: "M6 5.5v12c0 1.4 2.7 2.5 6 2.5s6-1.1 6-2.5v-12", key: "trunk" }],
  ["path", { d: "M10 10.5v3", key: "grain-1" }],
  ["path", { d: "M14.5 13v3", key: "grain-2" }],
]);

/** Mobile's SaplingIcon, the Sapling pool's mark: a sprout, no pot. */
export const SaplingIcon = createLucideIcon("Sapling", [
  [
    "path",
    {
      d: "M12 20v-9M12 12c0-4.2-2.8-6.8-8.6-6.8 0 4.1 2.6 6.8 8.6 6.8zM12 10.6c0-4.2 2.8-7 8.6-7 0 4.2-2.6 7-8.6 7z",
      key: "sprout",
    },
  ],
]);
