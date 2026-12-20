/** The application-menu actions the Sidebar answers, which other screens can start too. */
export type MenuAction =
  | "about"
  | "payuri"
  | "seed"
  | "mixnet-settings"
  | "insight"
  | "syncallwallets"
  | "rescan"
  | "settingswallet"
  | "deletewallet"
  | "backupseed"
  | "migration";

/** The actions on one wallet that the wallet list offers for any wallet, run once it is the open one. */
export type WalletAction = "seed" | "rescan" | "settingswallet" | "deletewallet";

const MENU_EVENT = "zingo:menu";
const PAY_URI_EVENT = "zingo:payuri";
const AFTER_SWITCH = "zingo.afterSwitch";

/** Runs a menu action as if it had been picked from the application menu. */
export const runMenuAction = (action: MenuAction): void => {
  window.dispatchEvent(new CustomEvent<MenuAction>(MENU_EVENT, { detail: action }));
};

/** Calls `handle` for every action started with `runMenuAction`; returns the unsubscribe. */
export const onMenuAction = (handle: (action: MenuAction) => void): (() => void) => {
  const listener = (e: Event) => handle((e as CustomEvent<MenuAction>).detail);
  window.addEventListener(MENU_EVENT, listener);
  return () => window.removeEventListener(MENU_EVENT, listener);
};

/** Opens the Pay URI dialog with `uri` already in it, for the user to send on to Send. */
export const openPayURI = (uri: string): void => {
  window.dispatchEvent(new CustomEvent<string>(PAY_URI_EVENT, { detail: uri }));
};

/** Calls `handle` for every URI given to `openPayURI`; returns the unsubscribe. */
export const onOpenPayURI = (handle: (uri: string) => void): (() => void) => {
  const listener = (e: Event) => handle((e as CustomEvent<string>).detail);
  window.addEventListener(PAY_URI_EVENT, listener);
  return () => window.removeEventListener(PAY_URI_EVENT, listener);
};

/** Keeps `action` to run once `walletId` is the open wallet; the switch reloads the screens. */
export const runAfterSwitch = (walletId: number, action: WalletAction): void => {
  sessionStorage.setItem(AFTER_SWITCH, JSON.stringify({ walletId, action }));
};

/**
 * The action kept for `walletId`, taken once. Any open wallet takes it out of
 * the store, so a switch that landed elsewhere leaves nothing behind.
 */
export const takeAfterSwitch = (walletId: number): WalletAction | null => {
  const raw = sessionStorage.getItem(AFTER_SWITCH);
  if (!raw) return null;
  sessionStorage.removeItem(AFTER_SWITCH);
  try {
    const kept = JSON.parse(raw) as { walletId: number; action: WalletAction };
    return kept.walletId === walletId ? kept.action : null;
  } catch {
    return null;
  }
};
