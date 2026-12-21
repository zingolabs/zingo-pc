import React, { useLayoutEffect, useState } from "react";
import { createPortal } from "react-dom";
import LockScreen from "./LockScreen";

/**
 * The lock asked for from the sidebar. The app stays mounted behind it, so a
 * sync, a send or a swap under way goes on, but nothing of it is on screen or
 * within reach of the keyboard: index.css hides the rest of the body.
 */
const AppLock = ({ onUnlock }: { onUnlock: () => void }) => {
  const [host] = useState(() => {
    const el = document.createElement("div");
    el.dataset.lockRoot = "";
    return el;
  });

  useLayoutEffect(() => {
    document.body.appendChild(host);
    document.body.dataset.locked = "";
    host.querySelector("button")?.focus();
    return () => {
      host.remove();
      delete document.body.dataset.locked;
    };
  }, [host]);

  return createPortal(<LockScreen onUnlock={onUnlock} syncing />, host);
};

export default AppLock;
