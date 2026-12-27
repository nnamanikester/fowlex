"use client";

import * as React from "react";

import { forgetSnapshots, refreshChoices } from "@/lib/offline/snapshots";

/** Starts the service worker (production only: in development it would keep stale pages). */
export function useServiceWorker() {
  React.useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("/sw.js").catch(() => undefined);
  }, []);
}

const WARMED = "fowlex_pages_kept";

/**
 * Keeps the pages someone works in on the phone, so they open with no signal: once a day, when
 * the service worker is running and there's signal. What forms choose from is kept afresh on every
 * visit with a signal (and after every save), so a flow can pick with none.
 */
export function OfflineReady({ paths }: { paths: string[] }) {
  useServiceWorker();
  React.useEffect(() => {
    if (navigator.onLine) void refreshChoices();
    if (!("serviceWorker" in navigator) || !navigator.onLine) return;
    const today = new Date().toDateString();
    try {
      if (window.localStorage.getItem(WARMED) === today) return;
    } catch {
      // No storage: keep them anyway.
    }
    let done = false;
    navigator.serviceWorker.ready
      .then((reg) => {
        if (done) return;
        reg.active?.postMessage({ type: "warm", paths });
        try {
          window.localStorage.setItem(WARMED, today);
        } catch {
          // Kept again next visit.
        }
      })
      .catch(() => undefined);
    return () => {
      done = true;
    };
  }, [paths]);
  return null;
}

/**
 * Signed out: the pages and what was last seen on this phone go (everyone's), and they're kept
 * afresh for whoever signs in next. Saves waiting to send stay, each in its own person's store.
 */
export async function forgetOfflinePages() {
  await forgetSnapshots();
  try {
    window.localStorage.removeItem(WARMED);
  } catch {
    // Nothing kept.
  }
  if (!("serviceWorker" in navigator)) return;
  const reg = await navigator.serviceWorker.getRegistration().catch(() => undefined);
  reg?.active?.postMessage({ type: "clear" });
}
