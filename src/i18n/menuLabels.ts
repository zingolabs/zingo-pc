import type { Translate } from "./i18n";

/**
 * Every label of the macOS application menu and of the right-click menus, under `menu.` in the translations.
 * The main process draws the menu but has no translations of its own, so the
 * renderer sends these in the chosen language and main keeps its English
 * copy of the same keys as the fallback.
 */
export const MENU_KEYS = [
  "quit",
  "wallet",
  "add-wallet",
  "seed",
  "wallet-settings",
  "rescan",
  "migration",
  "delete-wallet",
  "pay-uri",
  "shield",
  "sync-all",
  "insight",
  "settings",
  "open-settings",
  "currency",
  "language",
  "nym",
  "wallets-folder",
  "explorers",
  "security",
  "background-sync",
  "import-data",
  "help",
  "about",
  "check-updates",
  "report-bug",
  "services",
  "hide",
  "hide-others",
  "show-all",
  "edit",
  "undo",
  "redo",
  "cut",
  "copy",
  "paste",
  "select-all",
  "window",
  "minimize",
  "close",
  "bring-all-front",
] as const;

export type MenuKey = (typeof MENU_KEYS)[number];

/** The menu's labels in the language `t` speaks. */
export const menuLabelsFor = (t: Translate): Record<MenuKey, string> =>
  Object.fromEntries(MENU_KEYS.map((key) => [key, t(`menu.${key}`)])) as Record<MenuKey, string>;
