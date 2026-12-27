"use client";

import * as React from "react";

import { toast } from "sonner";

import { forgetSnapshots, refreshChoices } from "@/lib/offline/snapshots";
import { NEARLY_FULL, NEARLY_FULL_TITLE, keepStorage, nearlyFull } from "@/lib/offline/storage";

/** Starts the service worker (production only: in development it would keep stale pages). */
export function useServiceWorker() {
  React.useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("/sw.js").catch(() => undefined);
  }, []);
}

const WARMED = "fowlex_pages_kept";

/**
 * Installed, the browser is asked to keep what's on the phone for good; a nearly full phone is
 * told so, once a visit, before a save can't be kept (docs/offline.md, "Real phones").
 */
export function usePhoneRoom(check: unknown = null) {
  React.useEffect(() => {
    void keepStorage();
  }, []);
  React.useEffect(() => {
    let gone = false;
    void nearlyFull().then((full) => {
      if (!full || gone) return;
      toast.warning(NEARLY_FULL_TITLE, { id: "phone-room", description: NEARLY_FULL, duration: 10_000 });
    });
    return () => {
      gone = true;
    };
  }, [check]);
}

/**
 * Keeps the pages someone works in on the phone, so they open with no signal: once a day, when
 * the service worker is running and there's signal. What forms choose from is kept afresh on every
 * visit with a signal (and after every save), so a flow can pick with none.
 */
export function OfflineReady({ paths }: { paths: string[] }) {
  useServiceWorker();
  usePhoneRoom();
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
