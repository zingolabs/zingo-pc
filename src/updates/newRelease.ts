import { useEffect, useState } from "react";
import { ipcRenderer, isFlatpak, isSandboxed } from "../electronBridge";
import APP_VERSION from "../version";

export type Release = { version: string; build: number; url: string };

/** "3.1.2 (212)" as numbers, to compare with a release. */
export const parseAppVersion = (text: string): number[] | null => {
  const m = /^(\d+)\.(\d+)\.(\d+) \((\d+)\)$/.exec(text.trim());
  return m ? m.slice(1).map(Number) : null;
};

/** A later version, or a later build of the same version. */
export const isNewer = (release: Release, current: string = APP_VERSION): boolean => {
  const mine = parseAppVersion(current);
  const theirs = [...release.version.split(".").map(Number), release.build];
  if (!mine || theirs.length !== 4 || theirs.some((n) => !Number.isInteger(n))) return false;
  const differs = theirs.findIndex((n, i) => n !== mine[i]);
  return differs !== -1 && theirs[differs] > mine[differs];
};

/** Stores update these builds themselves. */
export const storeUpdated = (): boolean => isSandboxed || isFlatpak;

export const UPDATES_NOTIFY_KEY = "updates_notify";
export const UPDATES_DISMISSED_KEY = "updates_dismissed";

/**
 * `checkedAt` is when main last read the feed, null until it answered this
 * session; `revealed` counts the asks to bring the notice back into view.
 */
type State = {
  loaded: boolean;
  notify: boolean;
  dismissed: string;
  release: Release | null;
  checkedAt: number | null;
  revealed: number;
};

const INITIAL: State = { loaded: false, notify: true, dismissed: "", release: null, checkedAt: null, revealed: 0 };
let shared: State = INITIAL;
const listeners = new Set<(state: State) => void>();
const publish = (next: Partial<State>) => {
  shared = { ...shared, ...next };
  listeners.forEach((listener) => listener(shared));
};
const save = (key: string, value: unknown) =>
  Promise.resolve()
    .then(() => ipcRenderer.invoke("saveSettings", { key, value }))
    .catch((error: unknown) => console.log(`Saving ${key} failed: ${error}`));

/** Main's answer: `fresh` when it read the feed now rather than its copy of the day. */
export type Check = { release: Release | null; fresh: boolean; checkedAt: number };

/** Asks main for the newest release; main keeps the answer a day. Null when it could not tell. */
export const checkForRelease = async (): Promise<Check | null> => {
  const answer: Check | null = await Promise.resolve()
    .then(() => ipcRenderer.invoke("updates:latest"))
    .catch(() => null);
  publish(answer ? { release: answer.release, checkedAt: answer.checkedAt } : { release: null });
  return answer ?? null;
};

/** A check that read the feed now and found nothing newer than this build. */
export const confirmsLatest = (answer: Check | null, current: string = APP_VERSION): boolean =>
  !!answer?.fresh && !!answer.release && !isNewer(answer.release, current);

/** The last ask to reveal the notice already acted on, so a remount does not act on it again. */
let revealHandled = 0;
export const takeReveal = (revealed: number): boolean => {
  if (revealed <= revealHandled) return false;
  revealHandled = revealed;
  return true;
};

/** For tests: forget what this session learned. */
export const resetNewRelease = () => {
  shared = INITIAL;
  revealHandled = 0;
};

/** The release to tell the user about, if any, and the notice's preference. */
export function useNewRelease() {
  const [state, setState] = useState<State>(shared);

  useEffect(() => {
    listeners.add(setState);
    setState(shared);
    if (!shared.loaded) {
      Promise.resolve()
        .then(() => ipcRenderer.invoke("loadSettings"))
        .then((settings: Record<string, unknown> | undefined) =>
          publish({
            loaded: true,
            notify: settings?.[UPDATES_NOTIFY_KEY] !== false,
            dismissed: typeof settings?.[UPDATES_DISMISSED_KEY] === "string" ? settings[UPDATES_DISMISSED_KEY] : "",
          }),
        )
        .catch(() => publish({ loaded: true }));
    }
    return () => {
      listeners.delete(setState);
    };
  }, []);

  const { release } = state;
  const shown: Release | null =
    !storeUpdated() && state.loaded && state.notify && release && isNewer(release) && release.url !== state.dismissed
      ? release
      : null;

  /** What this session learned, for About: a newer release, or the latest as of `checkedAt`. */
  const known: { release: Release; newer: boolean; checkedAt: number } | null =
    !storeUpdated() && state.notify && release && state.checkedAt !== null
      ? { release, newer: isNewer(release), checkedAt: state.checkedAt }
      : null;

  return {
    known,
    loaded: state.loaded,
    notify: state.notify,
    shown,
    revealed: state.revealed,
    setNotify: (notify: boolean) => {
      publish({ notify });
      save(UPDATES_NOTIFY_KEY, notify);
    },
    dismiss: () => {
      if (!release) return;
      publish({ dismissed: release.url });
      save(UPDATES_DISMISSED_KEY, release.url);
    },
    /** Brings a hidden notice back and into view. */
    reveal: () => {
      publish({ dismissed: "", revealed: shared.revealed + 1 });
      save(UPDATES_DISMISSED_KEY, "");
    },
  };
}
