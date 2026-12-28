"use client";

import * as React from "react";

function subscribe(on: () => void) {
  window.addEventListener("online", on);
  window.addEventListener("offline", on);
  return () => {
    window.removeEventListener("online", on);
    window.removeEventListener("offline", on);
  };
}

/** The browser's word on the signal; a browser that can't tell counts as having one. */
function onlineNow() {
  try {
    return navigator.onLine !== false;
  } catch {
    return true;
  }
}

/** Whether the phone has a signal, as the browser sees it (true while rendering on the server). */
export function useOnline() {
  return React.useSyncExternalStore(subscribe, onlineNow, () => true);
}

/** The phone says it has no signal (false on the server, and when the browser can't tell). */
export const isOffline = () => typeof navigator !== "undefined" && navigator.onLine === false;
