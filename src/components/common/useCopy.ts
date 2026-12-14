import { useCallback, useEffect, useRef, useState } from "react";
import { clipboard } from "../../electronBridge";
import { showSnackbar } from "../ui/Snackbar";

/**
 * Copies to the clipboard and says so in a snackbar (`note`, or "Copied").
 * `copied` is true for `timeoutMs`, for a check mark in place of the copy icon;
 * the value and the label on screen stay as they are.
 */
export function useCopy(timeoutMs: number = 1500): {
  copied: boolean;
  copy: (text: string, note?: string) => void;
} {
  const [copied, setCopied] = useState<boolean>(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const copy = useCallback(
    (text: string, note?: string) => {
      if (!text) return;
      clipboard.writeText(text);
      showSnackbar(note);
      setCopied(true);
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => setCopied(false), timeoutMs);
    },
    [timeoutMs],
  );

  return { copied, copy };
}
