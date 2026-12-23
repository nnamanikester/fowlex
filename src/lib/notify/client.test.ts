// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";

import { canNotify, currentSubscription, keyBytes, turnOff, turnOn } from "./client";

const calls: { url: string; method: string; body: unknown }[] = [];
let sub: { endpoint: string; toJSON: () => unknown; unsubscribe: ReturnType<typeof vi.fn> } | null = null;
const pushManager = {
  getSubscription: vi.fn(async () => sub),
  subscribe: vi.fn(
    async () =>
      (sub = {
        endpoint: "https://push.example.com/9",
        toJSON: () => ({ endpoint: "https://push.example.com/9" }),
        unsubscribe: vi.fn(async () => true),
      }),
  ),
};
function phone(grant: NotificationPermission = "granted", registered = true) {
  vi.stubGlobal("PushManager", class {});
  vi.stubGlobal("Notification", { permission: "default", requestPermission: async () => grant });
  Object.defineProperty(navigator, "serviceWorker", {
    configurable: true,
    value: {
      getRegistration: async () => (registered ? { pushManager } : undefined),
      register: async () => ({ pushManager }),
      ready: Promise.resolve(),
    },
  });
  vi.stubGlobal(
    "fetch",
    vi.fn(
      async (url: string, init?: RequestInit) => (
        calls.push({
          url,
          method: init?.method ?? "GET",
          body: init?.body ? JSON.parse(String(init.body)) : undefined,
        }),
        new Response(null, { status: 204 })
      ),
    ),
  );
}
afterEach(() => {
  vi.unstubAllGlobals();
  // @ts-expect-error: removed between tests
  delete navigator.serviceWorker;
  calls.length = 0;
  sub = null;
});

describe("this phone's notifications", () => {
  it("turn the server's key into bytes", () => {
    expect([...keyBytes("AQID")]).toEqual([1, 2, 3]);
    expect([...keyBytes("_-8")]).toEqual([255, 239]);
  });

  it("know when the browser can't have them", async () => {
    expect(canNotify()).toBe(false);
    expect(await currentSubscription()).toBeNull();
    expect(await turnOn("AQID")).toBe("unsupported");
  });

  it("subscribe this phone and tell the server, registering the worker if needed, then turn off", async () => {
    phone("granted", false);
    expect(await turnOn("AQID")).toBe("on");
    expect(calls).toEqual([
      {
        url: "/api/account/notifications/devices",
        method: "POST",
        body: { subscription: { endpoint: "https://push.example.com/9" } },
      },
    ]);
    phone();
    expect(await currentSubscription()).toBe(sub);
    await turnOff();
    expect(calls.at(-1)).toMatchObject({ method: "DELETE", body: { endpoint: "https://push.example.com/9" } });
    expect(sub!.unsubscribe).toHaveBeenCalled();
  });

  it("stop when the person says no, and turning off with nothing on does nothing", async () => {
    phone("denied");
    expect(await turnOn("AQID")).toBe("denied");
    await turnOff();
    expect(calls).toEqual([]);
  });
});
