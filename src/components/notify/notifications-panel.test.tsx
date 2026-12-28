// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { type NotifyChoices, NotificationsPanel } from "./notifications-panel";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
const installFlow = vi.hoisted(() => ({
  value: { guide: { kind: "none" }, available: false, start: vi.fn(), sheet: null },
}));
vi.mock("@/components/install/install", () => ({ useInstallFlow: () => installFlow.value }));

const CHOICES: NotifyChoices = {
  log: true,
  weekly: true,
  quietFrom: "21:00",
  quietTo: "06:00",
  devices: 0,
  publicKey: "BAAA",
};

let calls: { url: string; method: string; body: unknown }[] = [];
let subscription: { endpoint: string; toJSON: () => unknown; unsubscribe: () => Promise<boolean> } | null = null;
const pushManager = {
  getSubscription: vi.fn(async () => subscription),
  subscribe: vi.fn(async () => {
    subscription = {
      endpoint: "https://push.example.com/1",
      toJSON: () => ({ endpoint: "https://push.example.com/1" }),
      unsubscribe: async () => true,
    };
    return subscription;
  }),
};

function phone({ permission = "default" as NotificationPermission, grant = "granted" as NotificationPermission } = {}) {
  vi.stubGlobal("PushManager", class {});
  vi.stubGlobal("Notification", Object.assign(class {}, { permission, requestPermission: vi.fn(async () => grant) }));
  Object.defineProperty(navigator, "serviceWorker", {
    configurable: true,
    value: {
      getRegistration: async () => ({ pushManager }),
      register: async () => ({ pushManager }),
      ready: Promise.resolve(),
    },
  });
}

beforeEach(() => {
  calls = [];
  subscription = null;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      calls.push({ url, method: init?.method ?? "GET", body });
      if (url === "/api/account/notifications") return Response.json({ ...CHOICES, ...body });
      return new Response(null, { status: 204 });
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  // @ts-expect-error: removed between tests
  delete navigator.serviceWorker;
});

describe("phone notifications in My account", () => {
  it("turns on for this phone, sends a test, and turns off again", async () => {
    phone();
    render(<NotificationsPanel choices={CHOICES} />);
    fireEvent.click(await screen.findByRole("button", { name: "Turn on for this phone" }));
    await screen.findByText("On for this phone.");
    expect(pushManager.subscribe).toHaveBeenCalledWith(expect.objectContaining({ userVisibleOnly: true }));
    expect(calls).toContainEqual({
      url: "/api/account/notifications/devices",
      method: "POST",
      body: { subscription: { endpoint: "https://push.example.com/1" } },
    });
    expect(screen.getByText("1 phone or browser gets your notifications.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Send a test" }));
    await waitFor(() => expect(calls.some((c) => c.url === "/api/account/notifications/test")).toBe(true));
    fireEvent.click(screen.getByRole("button", { name: "Turn off here" }));
    await screen.findByRole("button", { name: "Turn on for this phone" });
    expect(calls.at(-1)).toMatchObject({ method: "DELETE", body: { endpoint: "https://push.example.com/1" } });
  });

  it("turns daily log reminders off, and changes the quiet hours", async () => {
    phone();
    render(<NotificationsPanel choices={CHOICES} />);
    fireEvent.click(screen.getByRole("switch", { name: "Daily log reminders" }));
    await waitFor(() =>
      expect(calls).toContainEqual({
        url: "/api/account/notifications",
        method: "PATCH",
        body: { log: false, requestId: expect.any(String) },
      }),
    );
    expect(screen.getByRole("switch", { name: "Daily log reminders" }).getAttribute("aria-checked")).toBe("false");
  });

  it("turns the Monday email off", async () => {
    phone();
    render(<NotificationsPanel choices={CHOICES} />);
    fireEvent.click(screen.getByRole("switch", { name: "The week by email" }));
    await waitFor(() =>
      expect(calls).toContainEqual({
        url: "/api/account/notifications",
        method: "PATCH",
        body: { weekly: false, requestId: expect.any(String) },
      }),
    );
  });

  it("says what to do when the phone has blocked them, or said no when asked", async () => {
    phone({ permission: "denied" });
    render(<NotificationsPanel choices={CHOICES} />);
    expect(await screen.findByText(/blocked for Fowlex on this phone/)).toBeTruthy();
    cleanup();
    phone({ grant: "denied" });
    render(<NotificationsPanel choices={CHOICES} />);
    fireEvent.click(await screen.findByRole("button", { name: "Turn on for this phone" }));
    expect(await screen.findByText(/blocked for Fowlex on this phone/)).toBeTruthy();
  });

  it("says in plain words when the phone itself can't be set up", async () => {
    const { toast } = await import("sonner");
    phone();
    pushManager.subscribe.mockRejectedValueOnce(
      Object.assign(new Error("Registration failed - permission denied"), { name: "AbortError" }),
    );
    render(<NotificationsPanel choices={CHOICES} />);
    fireEvent.click(await screen.findByRole("button", { name: "Turn on for this phone" }));
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(expect.stringMatching(/^This phone couldn't be set up/)),
    );
    expect(screen.getByRole("button", { name: "Turn on for this phone" })).toBeTruthy();
  });

  it("asks an iPhone to add Fowlex to the Home Screen first, and says when Fowlex isn't set up", async () => {
    installFlow.value = { guide: { kind: "ios" }, available: true, start: vi.fn(), sheet: null };
    vi.spyOn(navigator, "userAgent", "get").mockReturnValue("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)");
    render(<NotificationsPanel choices={CHOICES} />);
    fireEvent.click(await screen.findByRole("button", { name: "Add to Home Screen" }));
    expect(installFlow.value.start).toHaveBeenCalled();
    cleanup();
    installFlow.value = { guide: { kind: "none" }, available: false, start: vi.fn(), sheet: null };
    render(<NotificationsPanel choices={{ ...CHOICES, publicKey: null }} />);
    expect(screen.getByText("Notifications aren't set up on Fowlex yet.")).toBeTruthy();
    await act(async () => {});
  });
});
