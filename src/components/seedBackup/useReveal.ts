import { useCallback, useEffect, useRef, useState } from "react";
import { ipcRenderer } from "../../electronBridge";

type RevealAnswer = { revealed: boolean; seed?: string; ufvk?: string };

export type Secrets = { seed: string; ufvk: string };

/**
 * The seed and the viewing key, read only when the person asks (the main
 * process asks them first, always). They live in the calling component's
 * state alone: unmounting it drops them.
 */
export const useReveal = (withSeed: boolean) => {
  const [secrets, setSecrets] = useState<Secrets | null>(null);
  const [busy, setBusy] = useState<boolean>(false);
  const [error, setError] = useState<string>("");
  // How the system asks: its own prompt, or a dialog of the app when it has none.
  const [osAuth, setOsAuth] = useState<boolean>(false);
  const mounted = useRef<boolean>(true);

  useEffect(() => {
    mounted.current = true;
    Promise.resolve(ipcRenderer.invoke("auth:check"))
      .then((availability: string) => mounted.current && setOsAuth(availability === "available"))
      .catch(() => {});
    return () => {
      mounted.current = false;
    };
  }, []);

  /** Resolves to whether the secrets were revealed. */
  const reveal = useCallback(async (): Promise<boolean> => {
    setBusy(true);
    setError("");
    try {
      const answer: RevealAnswer = await ipcRenderer.invoke("secrets:reveal", withSeed);
      if (!mounted.current || !answer?.revealed) return false;
      setSecrets({ seed: answer.seed ?? "", ufvk: answer.ufvk ?? "" });
      return true;
    } catch (e) {
      if (mounted.current) setError(`${e}`);
      return false;
    } finally {
      if (mounted.current) setBusy(false);
    }
  }, [withSeed]);

  return { secrets, busy, error, osAuth, reveal };
};

/** The recovery words, in order. */
export const seedWords = (seed: string): string[] => seed.trim().split(/\s+/).filter(Boolean);
