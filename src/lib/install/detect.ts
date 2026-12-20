// Safe for the browser and the server: pure, no imports.

/**
 * Putting Fowlex on the home screen (an app icon that opens it full screen). Android's Chromium
 * browsers offer it themselves (`beforeinstallprompt`); iOS never does, so we show the way:
 * Share, then Add to Home Screen. Where Share sits depends on the browser and the iOS version, and
 * the browsers inside other apps (WhatsApp, Instagram, Facebook) can't add to the home screen at
 * all. This works all of that out from what the browser says about itself.
 *
 * - Safari 26 freezes the OS version in its user agent (iPhone OS 18_6, 18_7…) while `Version/26`
 *   is the real one, so Safari's own version is read first. Other iOS browsers carry the frozen OS
 *   version too; it only matters there to know they're on 16.4 or later (when they got Add to Home
 *   Screen), which a frozen 18.x still says.
 * - iPads since iPadOS 13 say they're a Mac; a Mac with a touch screen is an iPad.
 * - A home-screen app on iOS has no "Safari/" in its user agent, like an app's own browser: being
 *   installed is checked first.
 */

export type Platform =
  /** Safari on an iPhone or iPad: Share, then Add to Home Screen. */
  | "ios-safari"
  /** Chrome, Edge, Firefox and others on iOS: their own Share menu (iOS 16.4 and later). */
  | "ios-other-browser"
  /** A browser inside another app (WhatsApp, Instagram, Facebook): open the page in Safari first. */
  | "ios-in-app-browser"
  /** Chrome, Samsung Internet, Edge and Opera on Android: they offer to install it themselves. */
  | "android-chromium"
  /** Firefox and others on Android: from the browser's menu. */
  | "android-other"
  /** A browser inside another app on Android: open the page in Chrome first. */
  | "android-in-app-browser"
  /** A computer, or anything else: nothing to offer. */
  | "other";

export type Device = "phone" | "tablet" | "desktop";

/** The iOS browsers we name in the steps. */
export type IosBrowser = "safari" | "chrome" | "edge" | "firefox" | "other";

export type InstallEnv = {
  platform: Platform;
  device: Device;
  /** iOS's major version (17, 18, 26), or null off iOS or when it can't be told. */
  iosMajor: number | null;
  iosMinor: number | null;
  /** Which iOS browser it is (null off iOS). */
  browser: IosBrowser | null;
  /** Running from the home screen already. */
  installed: boolean;
};

export type Signals = {
  userAgent: string;
  /** navigator.maxTouchPoints: an iPad that says it's a Mac has more than one. */
  maxTouchPoints?: number;
  /** navigator.standalone: true in a home-screen app on iOS. */
  standalone?: boolean;
  /** matchMedia("(display-mode: standalone)") (or fullscreen): a home-screen app anywhere. */
  displayStandalone?: boolean;
};

/** Apps whose own browser can't add to the home screen, by what they put in the user agent. */
const IN_APP =
  /\b(WhatsApp|Instagram|FBAN|FBAV|FB_IAB|FBIOS|FB4A|MessengerForiOS|Line\/|Snapchat|TikTok|musical_ly|BytedanceWebview|Twitter|LinkedInApp|Pinterest|GSA\/|MicroMessenger|Telegram)/i;

/** Whether it's running from the home screen. */
export const isInstalled = (s: Pick<Signals, "standalone" | "displayStandalone">) =>
  s.standalone === true || s.displayStandalone === true;

/** The version a user agent's OS token says ("OS 17_5" → [17, 5]), or null. */
function osVersion(ua: string): [number, number] | null {
  const m = /\bOS (\d+)[_.](\d+)/.exec(ua);
  return m ? [Number(m[1]), Number(m[2])] : null;
}

/** Safari's own version ("Version/26.0" → [26, 0]); only asked of a user agent that has one. */
function safariVersion(ua: string): [number, number] {
  const m = /\bVersion\/(\d+)(?:\.(\d+))?/.exec(ua)!;
  return [Number(m[1]), Number(m[2] ?? 0)];
}

function iosBrowser(ua: string): IosBrowser {
  if (/\bCriOS\//.test(ua)) return "chrome";
  if (/\bEdgiOS\//.test(ua)) return "edge";
  if (/\bFxiOS\//.test(ua)) return "firefox";
  if (/\bVersion\/\d/.test(ua) && /\bSafari\//.test(ua)) return "safari";
  return "other";
}

/** Everything the install prompt needs to know about this browser. */
export function detect(s: Signals): InstallEnv {
  const ua = s.userAgent;
  const installed = isInstalled(s);
  const touchMac = /\bMacintosh\b/.test(ua) && (s.maxTouchPoints ?? 0) > 1;
  const ios = /\b(iPhone|iPad|iPod)\b/.test(ua) || touchMac;

  if (ios) {
    const device: Device = /\biPad\b/.test(ua) || touchMac ? "tablet" : "phone";
    const browser = iosBrowser(ua);
    // Safari's version is iOS's (frozen OS token or not); a Mac-looking iPad only has that one.
    const version = browser === "safari" ? safariVersion(ua) : osVersion(ua);
    const base = { device, iosMajor: version?.[0] ?? null, iosMinor: version?.[1] ?? null, installed };
    // An app's own browser: named in the user agent, or a page with no browser around it at all.
    const inApp = !installed && (IN_APP.test(ua) || (browser === "other" && !/\bSafari\//.test(ua)));
    if (inApp) return { ...base, platform: "ios-in-app-browser", browser: "other" };
    if (browser === "safari") return { ...base, platform: "ios-safari", browser };
    return { ...base, platform: "ios-other-browser", browser };
  }

  if (/\bAndroid\b/i.test(ua)) {
    const device: Device = /\bMobile\b/.test(ua) ? "phone" : "tablet";
    const base = { device, iosMajor: null, iosMinor: null, browser: null, installed };
    if (!installed && (IN_APP.test(ua) || /;\s?wv\)/.test(ua))) return { ...base, platform: "android-in-app-browser" };
    if (/\b(Firefox|FxiOS)\//.test(ua)) return { ...base, platform: "android-other" };
    if (/\b(Chrome|SamsungBrowser|EdgA|OPR)\//.test(ua)) return { ...base, platform: "android-chromium" };
    return { ...base, platform: "android-other" };
  }

  return { platform: "other", device: "desktop", iosMajor: null, iosMinor: null, browser: null, installed };
}

/** A phone or tablet: the only places we offer it. */
export const isMobile = (env: InstallEnv) => env.platform !== "other";

/** iOS 26 and later: Safari's Share sits behind "•••", and added sites open as web apps. */
export const isIos26 = (env: InstallEnv) => (env.iosMajor ?? 0) >= 26;

/** Whether this iOS browser can add to the home screen itself (Safari always; others from 16.4). */
export function canAddHere(env: InstallEnv) {
  if (env.platform === "ios-safari") return true;
  if (env.platform !== "ios-other-browser") return false;
  // Can't tell: let them try; the steps still work in Safari.
  if (env.iosMajor === null) return true;
  return env.iosMajor > 16 || (env.iosMajor === 16 && (env.iosMinor ?? 0) >= 4);
}

/**
 * The way to the home screen for this browser:
 * - `prompt`: Android offered it; our button asks the browser to show its own install box.
 * - `steps`: a list of steps to follow here.
 * - `open-in`: a browser that can't do it; open the page in Safari (or Chrome) first.
 */
export type Guide =
  | { kind: "prompt" }
  | { kind: "open-in"; browser: "Safari" | "Chrome" }
  | { kind: "steps"; steps: [StepKey, StepKey, StepKey] }
  | { kind: "none" };

/**
 * The three steps, each a picture of the real control:
 * - `more-share`: tap "•••" by the address bar, then Share (Safari on iOS 26 and later).
 * - `share-bottom`: tap Share in the bar at the bottom (Safari on iPhone before 26).
 * - `share-top`: tap Share at the top right (Safari on iPad).
 * - `share-chrome` / `share-edge` / `share-firefox` / `share-other`: the browser's own Share.
 * - `add-to-home`: tap Add to Home Screen in the list.
 * - `add-web-app`: keep Open as Web App on, then tap Add (iOS 26 and later).
 * - `add`: tap Add at the top right.
 * - `android-menu`, `android-install`, `android-confirm`: the browser menu's Install, on Android.
 */
export type StepKey =
  | "more-share"
  | "share-bottom"
  | "share-top"
  | "share-chrome"
  | "share-edge"
  | "share-firefox"
  | "share-other"
  | "add-to-home"
  | "add-web-app"
  | "add"
  | "android-menu"
  | "android-install"
  | "android-confirm";

/** Where each iOS browser keeps Share (Safari here is one we couldn't name). */
const SHARE_STEP: Record<IosBrowser, StepKey> = {
  chrome: "share-chrome",
  edge: "share-edge",
  firefox: "share-firefox",
  safari: "share-other",
  other: "share-other",
};

export function guideFor(env: InstallEnv, canPrompt = false): Guide {
  if (env.installed || !isMobile(env)) return { kind: "none" };
  switch (env.platform) {
    case "ios-in-app-browser":
      return { kind: "open-in", browser: "Safari" };
    case "android-in-app-browser":
      return { kind: "open-in", browser: "Chrome" };
    case "ios-safari": {
      const finish: StepKey = isIos26(env) ? "add-web-app" : "add";
      const first: StepKey = env.device === "tablet" ? "share-top" : isIos26(env) ? "more-share" : "share-bottom";
      return { kind: "steps", steps: [first, "add-to-home", finish] };
    }
    case "ios-other-browser": {
      if (!canAddHere(env)) return { kind: "open-in", browser: "Safari" };
      // Their OS version is frozen on iOS 26 (it says 18), so the last step is the plain Add.
      return { kind: "steps", steps: [SHARE_STEP[env.browser!], "add-to-home", "add"] };
    }
    default:
      // Android: the browser's own install box when it offered one, else its menu.
      return canPrompt && env.platform === "android-chromium"
        ? { kind: "prompt" }
        : { kind: "steps", steps: ["android-menu", "android-install", "android-confirm"] };
  }
}

/* The nudges: when the banner may show. */

/** "Not now" hides the banner for this long. */
export const SNOOZE_DAYS = 14;
export const snoozeUntil = (now: number) => now + SNOOZE_DAYS * 86_400_000;

/** Pages that are one flow from start to end (the daily log, the store count): never interrupted. */
export const FLOW_PATHS = ["/log", "/inventory/count"];
const inFlow = (path: string) => FLOW_PATHS.some((p) => path === p || path.startsWith(`${p}/`));

export type BannerState = {
  env: InstallEnv | null;
  /**
   * This browser has run Fowlex from the home screen (src/lib/install/client.ts installedHere): a
   * fact about this phone, never the person's other phones.
   */
  installedHere: boolean;
  now: number;
  /** Until when "Not now" hides it (ms), or null. */
  snoozedUntil: number | null;
  /** Pages opened in this sitting (since the app was drawn), this one included. */
  pages: number;
  /** The page it already showed on this visit, or null. */
  shownOn: string | null;
  path: string;
};

/**
 * Whether the banner shows: on a phone or tablet that hasn't added Fowlex here, from the second
 * page opened (never the first thing they see), never in the middle of a flow, at most once a
 * visit (on the page it first showed on), and not while snoozed.
 *
 * It used to wait for a second visit, counted in browser storage: Safari keeps one tab (and its
 * session) open for days and wipes storage after a week unused, so a second visit was rarely
 * counted, and someone who installed on one phone never saw it on another.
 */
export function bannerShows(s: BannerState) {
  if (!s.env || !isMobile(s.env) || s.env.installed || s.installedHere) return false;
  if (s.snoozedUntil !== null && s.now < s.snoozedUntil) return false;
  if (inFlow(s.path)) return false;
  if (s.shownOn !== null) return s.shownOn === s.path;
  return s.pages >= 2;
}

/** Where the card after a saved log counts as shown (in place of a page's path). */
export const AFTER_LOG = "#after-log";

/**
 * Whether the card after a saved log shows (for the farm hands, who live on the log): the same,
 * except that it's the end of a flow, not a page, so the page count and the flow don't matter.
 */
export function afterLogShows(s: Omit<BannerState, "pages" | "path">) {
  return bannerShows({ ...s, pages: 2, path: AFTER_LOG });
}
