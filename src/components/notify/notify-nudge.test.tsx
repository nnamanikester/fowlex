// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ASKED_KEY, NotifyNudge } from "./notify-nudge";

const turnOn = vi.hoisted(() => vi.fn(async () => "on" as const));
const notify = vi.hoisted(() => ({ supported: true, subscribed: false }));
vi.mock("@/lib/notify/client", () => ({
  canNotify: () => notify.supported,
  currentSubscription: async () => (notify.subscribed ? {} : null),
  turnOn,
}));

let publicKey: string | null = "BAAA";
beforeEach(() => {
  localStorage.clear();
  notify.supported = true;
  notify.subscribed = false;
  publicKey = "BAAA";
  vi.stubGlobal("Notification", { permission: "default" });
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Response.json({ publicKey })),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const shown = async () => {
  render(<NotifyNudge />);
  await act(async () => {});
  return screen.queryByText(/A reminder on this phone/);
};

describe("the reminder offer after a saved log", () => {
  it("asks once, and turns reminders on when they say yes", async () => {
    expect(await shown()).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Yes, remind me" }));
    await act(async () => {});
    expect(turnOn).toHaveBeenCalledWith("BAAA");
    expect(screen.getByRole("status").textContent).toMatch(/will remind you/);
    expect(localStorage.getItem(ASKED_KEY)).toBe("1");
    cleanup();
    expect(await shown()).toBeNull();
  });

  it("goes away on Not now, and stays away", async () => {
    await shown();
    fireEvent.click(screen.getByRole("button", { name: "Not now" }));
    expect(screen.queryByText(/A reminder on this phone/)).toBeNull();
    cleanup();
    expect(await shown()).toBeNull();
  });

  it("stays quiet where it can't work or isn't needed", async () => {
    notify.supported = false;
    expect(await shown()).toBeNull();
    cleanup();
    notify.supported = true;
    notify.subscribed = true;
    expect(await shown()).toBeNull();
    cleanup();
    notify.subscribed = false;
    vi.stubGlobal("Notification", { permission: "denied" });
    expect(await shown()).toBeNull();
    cleanup();
    vi.stubGlobal("Notification", { permission: "default" });
    publicKey = null;
    expect(await shown()).toBeNull();
  });
});
