import { useEffect, useState } from "react";
import { ipcRenderer } from "../electronBridge";

/**
 * Off until the user turns it on: asking zcash.me for a profile, or the ZNS
 * indexer for an address's name, tells that server whom the user pays.
 */
export const NAME_PROFILES_KEY = "name_profiles_enabled";

let shared = { loaded: false, enabled: false };
const listeners = new Set<(state: typeof shared) => void>();
const publish = (next: typeof shared) => {
  shared = next;
  listeners.forEach((listener) => listener(next));
};

export function useNameProfiles(): { enabled: boolean; setEnabled: (enabled: boolean) => void } {
  const [state, setState] = useState(shared);

  useEffect(() => {
    listeners.add(setState);
    if (!shared.loaded) {
      ipcRenderer
        .invoke("loadSettings")
        .then((settings: Record<string, unknown> | undefined) =>
          publish({ loaded: true, enabled: settings?.[NAME_PROFILES_KEY] === true }),
        )
        .catch(() => publish({ loaded: true, enabled: false }));
    }
    return () => {
      listeners.delete(setState);
    };
  }, []);

  const setEnabled = (enabled: boolean) => {
    publish({ loaded: true, enabled });
    ipcRenderer
      .invoke("saveSettings", { key: NAME_PROFILES_KEY, value: enabled })
      .catch((error: unknown) => console.log(`Saving the name profiles setting failed: ${error}`));
  };

  return { enabled: state.enabled, setEnabled };
}
