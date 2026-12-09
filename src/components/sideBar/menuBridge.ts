/** The application-menu actions the Sidebar answers, which other screens can start too. */
export type MenuAction = "about" | "payuri" | "seed" | "mixnet-settings" | "insight" | "syncallwallets";

const MENU_EVENT = "zingo:menu";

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
