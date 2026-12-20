// @vitest-environment jsdom
import * as React from "react";
import { renderToString } from "react-dom/server";
import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  installedHere,
  KEYS,
  listenForOffer,
  promptInstall,
  readEnv,
  readKey,
  rememberInstalledHere,
  resetOffer,
  runningInstalled,
  snoozedUntil,
  useInstall,
  writeKey,
} from "./client";
import { browseAs, browseAsComputer, UA } from "@/test/user-agents";

afterEach(() => {
  browseAsComputer();
  resetOffer();
  localStorage.clear();
  sessionStorage.clear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** Chrome's offer to install, as it fires it. */
function offer(outcome: "accepted" | "dismissed" = "accepted") {
  const event = new Event("beforeinstallprompt", { cancelable: true }) as Event & {
    prompt: ReturnType<typeof vi.fn>;
    userChoice: Promise<{ outcome: string }>;
  };
  event.prompt = vi.fn(async () => undefined);
  event.userChoice = Promise.resolve({ outcome });
  return event;
}

describe("this browser", () => {
  it("reads the phone, and whether it runs from the home screen", () => {
    browseAs(UA.iphone26);
    expect(readEnv()).toMatchObject({ platform: "ios-safari", iosMajor: 26, installed: false });
    expect(runningInstalled()).toBe(false);
    browseAs(UA.iphone26, { standalone: true });
    expect(runningInstalled()).toBe(true);
  });

  it("knows an installed Android app by its display mode", () => {
    browseAs(UA.androidChrome);
    vi.stubGlobal("matchMedia", (q: string) => ({ matches: q === "(display-mode: standalone)", media: q }));
    expect(readEnv()).toMatchObject({ platform: "android-chromium", installed: true });
  });

  it("keeps Android's offer and shows its install box when asked", async () => {
    browseAs(UA.androidChrome);
    listenForOffer(); // Listening already: a second call adds nothing.
    const { result } = renderHook(() => useInstall());
    expect(result.current).toMatchObject({ canPrompt: false, env: { platform: "android-chromium" } });

    const event = offer();
    act(() => void window.dispatchEvent(event));
    // The browser's own mini-bar is held back: it's ours to show.
    expect(event.defaultPrevented).toBe(true);
    expect(result.current?.canPrompt).toBe(true);

    await act(async () => expect(await promptInstall()).toBe(true));
    expect(event.prompt).toHaveBeenCalledOnce();
    // Used up, and installed.
    expect(result.current).toMatchObject({ canPrompt: false, env: { installed: true } });
    expect(await promptInstall()).toBe(false);
  });

  it("can be turned down, and the offer is used up", async () => {
    browseAs(UA.androidChrome);
    const event = offer("dismissed");
    window.dispatchEvent(event);
    expect(await promptInstall()).toBe(false);
    expect(event.prompt).toHaveBeenCalledOnce();
    expect(readEnv().installed).toBe(false);
  });

  it("knows when it was installed from the browser's own menu", () => {
    browseAs(UA.androidChrome);
    const { result } = renderHook(() => useInstall());
    act(() => void window.dispatchEvent(new Event("appinstalled")));
    expect(result.current?.env.installed).toBe(true);
  });

  it("answers the same object while nothing changes, and stops listening when gone", () => {
    const { result, rerender, unmount } = renderHook(() => useInstall());
    const first = result.current;
    rerender();
    expect(result.current).toBe(first);
    unmount();
    // Nobody listening: an offer arriving changes nothing on screen, and breaks nothing.
    expect(() => window.dispatchEvent(offer())).not.toThrow();
  });
});

describe("on the server", () => {
  it("knows nothing about the browser, so the page hydrates the same", () => {
    browseAs(UA.iphone26);
    const Probe = () => React.createElement("span", null, useInstall() ? "known" : "unknown");
    expect(renderToString(React.createElement(Probe))).toContain("unknown");
  });
});

describe("what the phone remembers", () => {
  it("remembers, for this browser only, that Fowlex runs from its home screen", () => {
    expect(installedHere()).toBe(false);
    rememberInstalledHere();
    expect(installedHere()).toBe(true);
    expect(localStorage.getItem(KEYS.installedHere)).toBe("1");
  });

  it("remembers it when Android says it was installed", () => {
    expect(installedHere()).toBe(false);
    window.dispatchEvent(new Event("appinstalled"));
    expect(installedHere()).toBe(true);
  });

  it("knows Not now's date", () => {
    expect(snoozedUntil()).toBeNull();
    writeKey("localStorage", KEYS.snooze, "1800000000000");
    expect(snoozedUntil()).toBe(1_800_000_000_000);
  });

  it("carries on when storage is blocked", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    expect(readKey("localStorage", KEYS.installedHere)).toBeNull();
    expect(() => writeKey("sessionStorage", KEYS.shownOn, "/")).not.toThrow();
    expect(installedHere()).toBe(false);
    expect(() => rememberInstalledHere()).not.toThrow();
    expect(snoozedUntil()).toBeNull();
  });
});
