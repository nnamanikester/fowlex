// @vitest-environment jsdom
import * as React from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { InstallBanner, ReportHomeScreen } from "./install-banner";
import { KEYS, resetOffer } from "@/lib/install/client";
import type { Role } from "@/lib/auth/permissions";
import { WorkspaceProvider } from "@/lib/workspace";
import { browseAs, browseAsComputer, UA } from "@/test/user-agents";

HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true;
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.open = false;
};

const nav = vi.hoisted(() => ({ path: "/", refresh: vi.fn() }));
vi.mock("next/navigation", () => ({
  usePathname: () => nav.path,
  useRouter: () => ({ refresh: nav.refresh, push: vi.fn(), replace: vi.fn() }),
}));

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 15, 9);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  nav.path = "/";
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  browseAsComputer();
  resetOffer();
  localStorage.clear();
  sessionStorage.clear();
  vi.unstubAllGlobals();
  nav.refresh.mockReset();
});

function Shell({
  role = "owner",
  onHomeScreen = false,
  placement,
}: {
  role?: Role;
  onHomeScreen?: boolean;
  placement?: "page" | "after-log";
}) {
  return (
    <WorkspaceProvider me={{ id: "u1", name: "Musa", email: "musa@farm.ng", role, onHomeScreen }} batches={[]}>
      <InstallBanner placement={placement} />
    </WorkspaceProvider>
  );
}

/** A phone, in its browser (a first visit or a later one: it's the same now). */
const onPhone = (ua = UA.iphone26) => browseAs(ua);

const banner = () => screen.queryByRole("region", { name: "Add Fowlex to your home screen" });

/** Opens a page in the shell (the shell stays; the path changes). */
function go(view: ReturnType<typeof render>, path: string, props: React.ComponentProps<typeof Shell> = {}) {
  nav.path = path;
  view.rerender(<Shell {...props} />);
}

describe("the home-screen banner", () => {
  it("on the very first visit, from its second page: never the first thing they see", () => {
    browseAs(UA.iphone26);
    const view = render(<Shell />);
    expect(banner()).toBeNull();
    go(view, "/batches");
    expect(banner()).not.toBeNull();
    expect(screen.getByText("Put Fowlex on your home screen")).toBeTruthy();
    expect(
      screen.getByText("Opens like an app, one tap from your home screen, and keeps working with no signal."),
    ).toBeTruthy();
    // Safari clears what's kept after a week unused unless it's on the home screen: an iPhone is told.
    expect(
      screen.getByText("On an iPhone, what you save with no signal is kept safely only from the home screen."),
    ).toBeTruthy();
  });

  it("shows the steps when asked", () => {
    onPhone();
    const view = render(<Shell />);
    go(view, "/batches");
    fireEvent.click(screen.getByRole("button", { name: "Show me how" }));
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(screen.getByText((_, el) => el?.textContent === "Tap ••• then Share")).toBeTruthy();
  });

  it("Not now hides it for 14 days", () => {
    onPhone();
    const view = render(<Shell />);
    go(view, "/batches");
    fireEvent.click(screen.getByRole("button", { name: "Not now" }));
    expect(banner()).toBeNull();
    expect(Number(localStorage.getItem(KEYS.snooze))).toBe(NOW + 14 * DAY);
    cleanup();

    // A visit 13 days on: still hidden.
    sessionStorage.clear();
    vi.setSystemTime(NOW + 13 * DAY);
    nav.path = "/";
    const later = render(<Shell />);
    go(later, "/batches");
    expect(banner()).toBeNull();
    cleanup();

    // 14 days on: back.
    sessionStorage.clear();
    vi.setSystemTime(NOW + 14 * DAY);
    nav.path = "/";
    const back = render(<Shell />);
    go(back, "/batches");
    expect(banner()).not.toBeNull();
  });

  it("at most once a visit: gone on the next page, and not back this visit", () => {
    onPhone();
    const view = render(<Shell />);
    go(view, "/batches");
    expect(banner()).not.toBeNull();
    go(view, "/inventory");
    expect(banner()).toBeNull();
    cleanup();
    // A reload in the same visit.
    nav.path = "/customers";
    const reload = render(<Shell />);
    go(reload, "/sales");
    expect(banner()).toBeNull();
  });

  it("never over the daily log or the store count", () => {
    onPhone();
    const view = render(<Shell role="staff" />);
    go(view, "/log", { role: "staff" });
    expect(banner()).toBeNull();
    go(view, "/inventory/count", { role: "staff" });
    expect(banner()).toBeNull();
  });

  it("is for staff too, after a saved log", () => {
    onPhone();
    render(<Shell role="staff" placement="after-log" />);
    expect(banner()).not.toBeNull();
  });

  it("never on a computer, from the home screen, or on a phone that has run it from its home screen", () => {
    const desk = render(<Shell />);
    go(desk, "/batches");
    expect(banner()).toBeNull();
    cleanup();

    sessionStorage.clear();
    browseAs(UA.iphone26, { standalone: true });
    nav.path = "/";
    const installed = render(<Shell />);
    go(installed, "/batches");
    expect(banner()).toBeNull();
    cleanup();

    sessionStorage.clear();
    browseAs(UA.iphone26);
    localStorage.setItem(KEYS.installedHere, "1");
    nav.path = "/";
    const here = render(<Shell />);
    go(here, "/batches");
    expect(banner()).toBeNull();
  });

  it("still shows on this phone for someone who installed it on another", () => {
    browseAs(UA.iphone26);
    // Their account knows they have it on a home screen: another phone's.
    const view = render(<Shell onHomeScreen />);
    go(view, "/batches", { onHomeScreen: true });
    expect(banner()).not.toBeNull();
  });

  it("on Android with Chrome's offer: Install Fowlex shows Chrome's own box", async () => {
    onPhone(UA.androidChrome);
    const prompt = vi.fn(async () => undefined);
    window.dispatchEvent(
      Object.assign(new Event("beforeinstallprompt", { cancelable: true }), {
        prompt,
        userChoice: Promise.resolve({ outcome: "dismissed" }),
      }),
    );
    const view = render(<Shell />);
    go(view, "/batches");
    expect(screen.getByText("Install Fowlex on this phone")).toBeTruthy();
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Install Fowlex" })));
    expect(prompt).toHaveBeenCalledOnce();
  });
});

describe("reporting the home screen", () => {
  function serve(status = 200) {
    const calls: { url: string; method?: string }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        calls.push({ url, method: init?.method });
        return new Response(JSON.stringify({ first: true }), { status });
      }),
    );
    return calls;
  }

  it("says so once a visit when Fowlex is open from the home screen, then draws the page again", async () => {
    const calls = serve();
    browseAs(UA.homeScreenIos, { standalone: true });
    render(<ReportHomeScreen known={false} />);
    await waitFor(() => expect(nav.refresh).toHaveBeenCalled());
    expect(calls).toEqual([{ url: "/api/home-screen", method: "POST" }]);
    cleanup();
    render(<ReportHomeScreen known={false} />);
    expect(calls).toHaveLength(1);
  });

  it("says nothing in a browser, or when it's already known", () => {
    const calls = serve();
    browseAs(UA.iphone26);
    render(<ReportHomeScreen known={false} />);
    expect(localStorage.getItem(KEYS.installedHere)).toBeNull();
    cleanup();
    browseAs(UA.homeScreenIos, { standalone: true });
    render(<ReportHomeScreen known />);
    expect(calls).toEqual([]);
    // This phone remembers it all the same: the nudge stops here.
    expect(localStorage.getItem(KEYS.installedHere)).toBe("1");
  });

  it("tries again next time when it couldn't say so (no signal)", async () => {
    const calls = serve(500);
    browseAs(UA.homeScreenIos, { standalone: true });
    render(<ReportHomeScreen known={false} />);
    await waitFor(() => expect(sessionStorage.getItem(KEYS.reported)).toBe(""));
    cleanup();
    render(<ReportHomeScreen known={false} />);
    await waitFor(() => expect(calls).toHaveLength(2));
  });
});
