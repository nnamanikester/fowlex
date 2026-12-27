// Safe for the browser: pure words.

import type { StepKey } from "./detect";

/** What each install step says: the tap in a few words, and where to find it. */
export const STEP_WORDS: Record<StepKey, { title: string; detail: string }> = {
  "more-share": { title: "Tap ••• then Share", detail: "Next to the address bar, at the bottom of the screen." },
  "share-bottom": { title: "Tap Share", detail: "In the bar at the bottom of the screen." },
  "share-top": { title: "Tap Share", detail: "At the top right of the screen." },
  "share-chrome": { title: "Tap Share", detail: "In the address bar." },
  "share-edge": { title: "Tap ••• then Share", detail: "The menu is in the bar at the bottom." },
  "share-firefox": { title: "Tap ☰ then Share", detail: "The menu is in the bar at the bottom." },
  "share-other": { title: "Tap Share", detail: "Your browser's Share button." },
  "add-to-home": { title: "Tap Add to Home Screen", detail: "Scroll down the list if you don't see it." },
  "add-web-app": { title: "Tap Add", detail: "Keep Open as Web App switched on." },
  add: { title: "Tap Add", detail: "At the top right. That's it." },
  "android-menu": { title: "Tap the menu ⋮", detail: "At the top right of your browser." },
  "android-install": { title: "Tap Install app", detail: "It may say Add to Home screen." },
  "android-confirm": { title: "Tap Install", detail: "That's it." },
};

/** The one line on why it's worth it. */
export const WHY = "Opens like an app, one tap from your home screen, and keeps working with no signal.";

/**
 * Safari clears a site's storage after 7 days unused unless it's on the home screen: on an iPhone,
 * what's saved with no signal is kept safely only from there.
 */
export const OFFLINE_NEEDS_IT = "On an iPhone, what you save with no signal is kept safely only from the home screen.";
