"use client";

/*
 * The phone's room (docs/offline.md, "Real phones"): what's kept for no signal stays only while the
 * browser keeps the site's storage. Installed, Fowlex asks it to keep it for good
 * (`navigator.storage.persist()`); Safari clears a site's storage after 7 days unused unless it's on
 * the home screen. A nearly full phone is said before a save can't be kept.
 */

/** Opened from the home screen (an installed app). */
export const installedApp = () =>
  typeof window !== "undefined" &&
  (window.matchMedia?.("(display-mode: standalone)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true);

const ASKED = "fowlex_storage_kept";

/**
 * Asks the browser to keep what's on the phone for good, once it's installed (once per phone; the
 * browser may say no, and it's asked again only after an update clears the note). True when kept.
 */
export async function keepStorage(): Promise<boolean> {
  const storage = typeof navigator !== "undefined" ? navigator.storage : undefined;
  if (!storage?.persist || !installedApp()) return false;
  try {
    if (await storage.persisted?.()) return true;
    if (window.localStorage.getItem(ASKED)) return false;
    window.localStorage.setItem(ASKED, new Date().toISOString());
  } catch {
    // No note to keep: asked anyway.
  }
  return storage.persist().catch(() => false);
}

/** Nearly full: less than this left, or over this share used. */
const LEAST_FREE = 20 * 1024 * 1024;
const MOST_USED = 0.9;

/** Whether the phone's room for Fowlex is nearly gone (false when the browser won't say). */
export async function nearlyFull(): Promise<boolean> {
  const estimate = typeof navigator !== "undefined" ? navigator.storage?.estimate : undefined;
  if (!estimate) return false;
  try {
    const { usage = 0, quota = 0 } = await navigator.storage.estimate();
    if (!quota) return false;
    return usage / quota > MOST_USED || quota - usage < LEAST_FREE;
  } catch {
    return false;
  }
}

/** What a nearly full phone is told, before a save can't be kept: the title, then what to do. */
export const NEARLY_FULL_TITLE = "This phone is nearly full";
export const NEARLY_FULL = "Free some space so Fowlex can keep saving what you record with no signal.";
