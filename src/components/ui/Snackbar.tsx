import React, { useEffect, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import styles from "./Snackbar.module.css";
import { useI18n } from "../../i18n/i18n";

/** How long a snackbar stays. */
export const SNACKBAR_MS = 2500;

/** Without text, it is a copy: "Copied". */
type Note = { id: number; text?: string; ms: number };

let current: Note | null = null;
let nextId = 1;
const listeners = new Set<() => void>();

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

const set = (note: Note | null) => {
  current = note;
  listeners.forEach((listener) => listener());
};

/** Says something happened, bottom right, for a moment; a new one replaces the last. */
export function showSnackbar(text?: string, ms: number = SNACKBAR_MS): void {
  set({ id: nextId++, text, ms });
}

/** Where the snackbars appear, on the body over everything; mounted once, at the root. */
export const SnackbarHost = () => {
  const { t } = useI18n();
  const note = useSyncExternalStore(subscribe, () => current);

  useEffect(() => {
    if (!note) return;
    const timer = window.setTimeout(() => {
      if (current?.id === note.id) set(null);
    }, note.ms);
    return () => window.clearTimeout(timer);
  }, [note]);

  return createPortal(
    <div className={styles.host} role="status" aria-live="polite">
      {note && (
        <div key={note.id} className={styles.snackbar}>
          {note.text || t("sendscreen.copied")}
        </div>
      )}
    </div>,
    document.body,
  );
};
