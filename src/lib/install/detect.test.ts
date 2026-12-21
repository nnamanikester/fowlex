import { describe, expect, it } from "vitest";

import {
  AFTER_LOG,
  afterLogShows,
  bannerShows,
  type BannerState,
  canAddHere,
  detect,
  guideFor,
  type InstallEnv,
  isInstalled,
  isMobile,
  SNOOZE_DAYS,
  snoozeUntil,
} from "./detect";
import { STEP_WORDS } from "./steps";
import { UA } from "@/test/user-agents";

const at = (userAgent: string, more: Partial<Parameters<typeof detect>[0]> = {}) => detect({ userAgent, ...more });

describe("which browser it is", () => {
  it("knows Safari on an iPhone and its iOS version, even with Safari 26's frozen OS version", () => {
    expect(at(UA.iphone17)).toEqual({
      platform: "ios-safari",
      device: "phone",
      iosMajor: 17,
      iosMinor: 5,
      browser: "safari",
      installed: false,
    });
    expect(at(UA.iphone18)).toMatchObject({ platform: "ios-safari", iosMajor: 18, iosMinor: 3 });
    expect(at(UA.iphone26)).toMatchObject({ platform: "ios-safari", iosMajor: 26, iosMinor: 0 });
    expect(at(UA.iphone26_2)).toMatchObject({ platform: "ios-safari", iosMajor: 26, iosMinor: 2 });
  });

  it("knows an iPad, even one that says it's a Mac", () => {
    expect(at(UA.ipad, { maxTouchPoints: 5 })).toMatchObject({
      platform: "ios-safari",
      device: "tablet",
      iosMajor: 18,
    });
    expect(at(UA.ipadOld)).toMatchObject({ platform: "ios-safari", device: "tablet", iosMajor: 12 });
    // A real Mac has no touch screen.
    expect(at(UA.ipad, { maxTouchPoints: 0 })).toMatchObject({ platform: "other", device: "desktop" });
  });

  it("reads a Safari version without its minor number", () => {
    expect(at(UA.iphone26.replace("Version/26.0", "Version/26"))).toMatchObject({ iosMajor: 26, iosMinor: 0 });
  });

  it("can't tell the iOS version of another browser on an iPad that says it's a Mac", () => {
    const firefoxIpad = UA.ipad.replace("Version/18.1 Safari/605.1.15", "FxiOS/127.0 Safari/605.1.15");
    const env = at(firefoxIpad, { maxTouchPoints: 5 });
    expect(env).toMatchObject({ platform: "ios-other-browser", browser: "firefox", device: "tablet", iosMajor: null });
    expect(guideFor(env)).toEqual({ kind: "steps", steps: ["share-firefox", "add-to-home", "add"] });
  });

  it("knows Chrome, Firefox and Edge on iOS", () => {
    expect(at(UA.chromeIos)).toMatchObject({ platform: "ios-other-browser", browser: "chrome", iosMajor: 17 });
    expect(at(UA.firefoxIos)).toMatchObject({ platform: "ios-other-browser", browser: "firefox" });
    expect(at(UA.edgeIos)).toMatchObject({ platform: "ios-other-browser", browser: "edge" });
  });

  it("knows the browsers inside WhatsApp, Instagram and Facebook", () => {
    for (const ua of [UA.whatsappIos, UA.instagramIos, UA.facebookIos])
      expect(at(ua)).toMatchObject({ platform: "ios-in-app-browser", device: "phone" });
    for (const ua of [UA.androidInstagram, UA.androidFacebook, UA.androidWebView])
      expect(at(ua)).toMatchObject({ platform: "android-in-app-browser", device: "phone" });
  });

  it("knows Android's browsers: Chromium ones offer to install, others use their menu", () => {
    expect(at(UA.androidChrome)).toMatchObject({ platform: "android-chromium", device: "phone", iosMajor: null });
    expect(at(UA.androidSamsung)).toMatchObject({ platform: "android-chromium" });
    expect(at(UA.androidOpera)).toMatchObject({ platform: "android-chromium" });
    expect(at(UA.androidTablet)).toMatchObject({ platform: "android-chromium", device: "tablet" });
    expect(at(UA.androidFirefox)).toMatchObject({ platform: "android-other" });
    expect(at(UA.androidOddBrowser)).toMatchObject({ platform: "android-other" });
  });

  it("offers nothing on a computer", () => {
    for (const ua of [UA.desktopChrome, UA.desktopWindows, ""]) {
      const env = at(ua);
      expect(env).toMatchObject({ platform: "other", device: "desktop" });
      expect(isMobile(env)).toBe(false);
      expect(guideFor(env)).toEqual({ kind: "none" });
    }
  });

  it("knows when it's running from the home screen", () => {
    expect(isInstalled({ standalone: true })).toBe(true);
    expect(isInstalled({ displayStandalone: true })).toBe(true);
    expect(isInstalled({})).toBe(false);
    // A home-screen app on iOS looks like an app's browser, but it's installed.
    const home = at(UA.homeScreenIos, { standalone: true });
    expect(home).toMatchObject({ platform: "ios-other-browser", installed: true });
    expect(guideFor(home)).toEqual({ kind: "none" });
    expect(at(UA.androidChrome, { displayStandalone: true })).toMatchObject({ installed: true });
    expect(at(UA.homeScreenIos)).toMatchObject({ platform: "ios-in-app-browser" });
  });
});

describe("the way to the home screen", () => {
  const steps = (env: InstallEnv, canPrompt = false) => {
    const guide = guideFor(env, canPrompt);
    return guide.kind === "steps" ? guide.steps : guide;
  };

  it("on iOS 26: ••• then Share, Add to Home Screen, Add with Open as Web App on", () => {
    expect(steps(at(UA.iphone26))).toEqual(["more-share", "add-to-home", "add-web-app"]);
  });

  it("before iOS 26: Share at the bottom, Add to Home Screen, Add", () => {
    expect(steps(at(UA.iphone17))).toEqual(["share-bottom", "add-to-home", "add"]);
    expect(steps(at(UA.iphone18))).toEqual(["share-bottom", "add-to-home", "add"]);
  });

  it("on an iPad: Share at the top right", () => {
    expect(steps(at(UA.ipad, { maxTouchPoints: 5 }))).toEqual(["share-top", "add-to-home", "add"]);
    expect(steps(at(UA.ipad.replace("Version/18.1", "Version/26.0"), { maxTouchPoints: 5 }))).toEqual([
      "share-top",
      "add-to-home",
      "add-web-app",
    ]);
  });

  it("in Chrome, Firefox and Edge on iOS: their own Share; before 16.4, Safari first", () => {
    expect(steps(at(UA.chromeIos))).toEqual(["share-chrome", "add-to-home", "add"]);
    expect(steps(at(UA.firefoxIos))).toEqual(["share-firefox", "add-to-home", "add"]);
    expect(steps(at(UA.edgeIos))).toEqual(["share-edge", "add-to-home", "add"]);
    expect(steps(at(UA.chromeIosOld))).toEqual({ kind: "open-in", browser: "Safari" });
    // An iOS browser we can't name: its Share.
    const unnamed = { ...at(UA.chromeIos), browser: "safari" as const };
    expect(steps(unnamed)).toEqual(["share-other", "add-to-home", "add"]);
  });

  it("in an app's browser: open it in Safari (or Chrome) first", () => {
    expect(guideFor(at(UA.whatsappIos))).toEqual({ kind: "open-in", browser: "Safari" });
    expect(guideFor(at(UA.instagramIos))).toEqual({ kind: "open-in", browser: "Safari" });
    expect(guideFor(at(UA.androidFacebook))).toEqual({ kind: "open-in", browser: "Chrome" });
  });

  it("on Android: the browser's own install box when it offered one, else its menu", () => {
    expect(guideFor(at(UA.androidChrome), true)).toEqual({ kind: "prompt" });
    expect(steps(at(UA.androidChrome))).toEqual(["android-menu", "android-install", "android-confirm"]);
    expect(steps(at(UA.androidFirefox), true)).toEqual(["android-menu", "android-install", "android-confirm"]);
  });

  it("knows which iOS browsers can add to the home screen", () => {
    expect(canAddHere(at(UA.iphone17))).toBe(true);
    expect(canAddHere(at(UA.chromeIos))).toBe(true);
    expect(canAddHere(at(UA.chromeIosOld))).toBe(false);
    expect(canAddHere({ ...at(UA.chromeIos), iosMajor: 16, iosMinor: 4 })).toBe(true);
    expect(canAddHere({ ...at(UA.chromeIos), iosMajor: 16, iosMinor: null })).toBe(false);
    expect(canAddHere({ ...at(UA.chromeIos), iosMajor: null })).toBe(true);
    expect(canAddHere(at(UA.whatsappIos))).toBe(false);
  });

  it("has words for every step", () => {
    expect(STEP_WORDS["add-to-home"].title).toBe("Tap Add to Home Screen");
    expect(STEP_WORDS["add-web-app"].detail).toBe("Keep Open as Web App switched on.");
    for (const words of Object.values(STEP_WORDS)) expect(words.title).toMatch(/^Tap /);
  });
});

describe("when the banner shows", () => {
  const NOW = Date.UTC(2026, 11, 15);
  const phone: BannerState = {
    env: at(UA.iphone26),
    installedHere: false,
    now: NOW,
    snoozedUntil: null,
    pages: 2,
    shownOn: null,
    path: "/batches",
  };

  it("from the second page of the first visit, on a phone that hasn't added it", () => {
    expect(bannerShows(phone)).toBe(true);
    // Never the first thing they see.
    expect(bannerShows({ ...phone, pages: 1 })).toBe(false);
    expect(bannerShows({ ...phone, pages: 7 })).toBe(true);
    expect(bannerShows({ ...phone, env: null })).toBe(false);
    expect(bannerShows({ ...phone, env: at(UA.desktopChrome) })).toBe(false);
    // Running from the home screen now.
    expect(bannerShows({ ...phone, env: at(UA.iphone26, { standalone: true }) })).toBe(false);
  });

  it("on every Safari and iOS browser that can add it: Safari 26, older Safari, iPad, Chrome", () => {
    for (const ua of [UA.iphone26, UA.iphone26_2, UA.iphone18, UA.ipad, UA.chromeIos])
      expect(bannerShows({ ...phone, env: at(ua, { maxTouchPoints: 5 }) })).toBe(true);
  });

  it("per phone: hidden where Fowlex already runs from the home screen, shown on another phone", () => {
    // This phone has run it from its home screen.
    expect(bannerShows({ ...phone, installedHere: true })).toBe(false);
    // The person installed it on another phone: this one has no icon yet, so it still shows.
    expect(bannerShows({ ...phone, installedHere: false })).toBe(true);
  });

  it("not for 14 days after Not now", () => {
    const until = snoozeUntil(NOW);
    expect(until - NOW).toBe(SNOOZE_DAYS * 86_400_000);
    expect(SNOOZE_DAYS).toBe(14);
    expect(bannerShows({ ...phone, snoozedUntil: until })).toBe(false);
    expect(bannerShows({ ...phone, snoozedUntil: until, now: until - 1 })).toBe(false);
    expect(bannerShows({ ...phone, snoozedUntil: until, now: until })).toBe(true);
  });

  it("once a visit: on the page it first showed on, nowhere else", () => {
    expect(bannerShows({ ...phone, shownOn: "/batches" })).toBe(true);
    expect(bannerShows({ ...phone, shownOn: "/inventory" })).toBe(false);
  });

  it("never in a flow: the daily log or the store count", () => {
    expect(bannerShows({ ...phone, path: "/log" })).toBe(false);
    expect(bannerShows({ ...phone, path: "/inventory/count" })).toBe(false);
    expect(bannerShows({ ...phone, path: "/logbook" })).toBe(true);
  });

  it("after a saved log: once, not where it's installed, and not while snoozed", () => {
    const rest = { env: phone.env, installedHere: false, now: NOW, snoozedUntil: null, shownOn: null };
    expect(afterLogShows(rest)).toBe(true);
    expect(afterLogShows({ ...rest, installedHere: true })).toBe(false);
    expect(afterLogShows({ ...rest, shownOn: "/batches" })).toBe(false);
    expect(afterLogShows({ ...rest, shownOn: AFTER_LOG })).toBe(true);
    expect(afterLogShows({ ...rest, snoozedUntil: snoozeUntil(NOW) })).toBe(false);
  });
});
