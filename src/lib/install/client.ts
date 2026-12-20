"use client";

import * as React from "react";

import { detect, type InstallEnv } from "./detect";

/**
 * The browser's side of putting Fowlex on the home screen: what this browser is (detect.ts),
 * Android's own install box (`beforeinstallprompt`, kept from the moment the browser offers it),
 * and the little this phone remembers (a visit count, "Not now"), all in try/catch: a browser that
 * blocks storage just sees the nudges a little more often.
 */

/** Chromium's install offer: `prompt()` shows its own box once; `userChoice` says what they chose. */
export type InstallOffer = Event & {
  prompt: () => Promise<unknown>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

const state: { offer: InstallOffer | null; installedNow: boolean } = { offer: null, installedNow: false };
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((l) => l());

/** Starts listening for the browser's offer (once): it can come before anything asks for it. */
let listening = false;
export function listenForOffer() {
  if (typeof window === "undefined" || listening) return;
  listening = true;
  window.addEventListener("beforeinstallprompt", (e) => {
    // Ours to show when they ask, not the browser's mini-bar on a first visit.
    e.preventDefault();
    state.offer = e as InstallOffer;
    changed();
  });
  window.addEventListener("appinstalled", () => {
    state.offer = null;
    state.installedNow = true;
    rememberInstalledHere();
    changed();
  });
}
listenForOffer();

/** For tests: forget the offer and the install. */
export function resetOffer() {
  state.offer = null;
  state.installedNow = false;
  changed();
}

/** Shows Android's own install box; true when they installed. The offer is used up either way. */
export async function promptInstall() {
  const offer = state.offer;
  if (!offer) return false;
  state.offer = null;
  changed();
  await offer.prompt();
  const { outcome } = await offer.userChoice;
  if (outcome === "accepted") {
    state.installedNow = true;
    changed();
  }
  return outcome === "accepted";
}

const STANDALONE = "(display-mode: standalone)";
const FULLSCREEN = "(display-mode: fullscreen)";

function subscribe(onChange: () => void) {
  listeners.add(onChange);
  const queries = [STANDALONE, FULLSCREEN].map((q) => window.matchMedia?.(q));
  queries.forEach((q) => q?.addEventListener?.("change", onChange));
  return () => {
    listeners.delete(onChange);
    queries.forEach((q) => q?.removeEventListener?.("change", onChange));
  };
}

/** What this browser is now, read from the browser. */
export function readEnv(): InstallEnv {
  const nav = navigator as Navigator & { standalone?: boolean };
  const displayStandalone = !!(window.matchMedia?.(STANDALONE)?.matches || window.matchMedia?.(FULLSCREEN)?.matches);
  const env = detect({
    userAgent: nav.userAgent,
    maxTouchPoints: nav.maxTouchPoints,
    standalone: nav.standalone,
    displayStandalone,
  });
  return state.installedNow ? { ...env, installed: true } : env;
}

export type Install = { env: InstallEnv; canPrompt: boolean };

let last: { key: string; value: Install } | null = null;
function snapshot(): Install {
  const value = { env: readEnv(), canPrompt: !!state.offer };
  const key = JSON.stringify(value);
  // The same answer is the same object, so React doesn't render again for nothing.
  if (last?.key !== key) last = { key, value };
  return last.value;
}

/**
 * This browser, kept up to date (an offer arriving, the app installed); null on the server and in
 * the first render, so the page hydrates the same and the nudges arrive just after.
 */
export function useInstall(): Install | null {
  return React.useSyncExternalStore(subscribe, snapshot, () => null);
}

/** Whether this page is running from the home screen now. */
export const runningInstalled = () => readEnv().installed;

/* What this phone remembers. */

export const KEYS = {
  snooze: "fowlex_install_snooze",
  /**
   * This browser has run Fowlex from the home screen. Per phone, never per person: installing on
   * one phone doesn't hide the nudge on another. (Android's installed app shares the browser's
   * storage, so Chrome knows; on iOS the home-screen app keeps its own, so Safari keeps offering it.)
   */
  installedHere: "fowlex_installed_here",
  /** sessionStorage: the page the nudge showed on this visit. */
  shownOn: "fowlex_install_shown",
  /** sessionStorage: the home-screen opening is recorded for this visit. */
  reported: "fowlex_home_screen_reported",
};

type Store = "localStorage" | "sessionStorage";

export function readKey(store: Store, key: string): string | null {
  try {
    return window[store].getItem(key);
  } catch {
    return null;
  }
}

export function writeKey(store: Store, key: string, value: string) {
  try {
    window[store].setItem(key, value);
  } catch {
    // Blocked (private browsing): the nudge just doesn't remember.
  }
}

/** Whether this browser has run Fowlex from the home screen (KEYS.installedHere). */
export const installedHere = () => readKey("localStorage", KEYS.installedHere) === "1";

/** Remembers, for this browser, that Fowlex runs from its home screen. */
export const rememberInstalledHere = () => writeKey("localStorage", KEYS.installedHere, "1");

/** Until when "Not now" hides the nudges (ms), or null. */
export function snoozedUntil(): number | null {
  const at = Number(readKey("localStorage", KEYS.snooze));
  return at > 0 ? at : null;
}
