// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { enqueue, flushOutbox, setOutboxOwner } from "./outbox";
import { keepSnapshot, readSnapshot, SNAPSHOT_CAP } from "./snapshots";
import { NEARLY_FULL, installedApp, keepStorage, nearlyFull } from "./storage";
import { backend, storeName } from "./store";
import { keptFor, newPhone } from "@/test/outbox";

/*
 * Real phones (18.14): the browser asked to keep what's on the phone once installed, a nearly full
 * phone told so, a long queue sent in order, a week offline sent without a conflict it shouldn't
 * have, and the snapshots' cap never touching what's waiting to send.
 */
const ADA = { accountId: "acc-ada", businessId: "biz-1", farmId: "farm-1" };
const setOnline = (on: boolean) => Object.defineProperty(navigator, "onLine", { configurable: true, get: () => on });
const standalone = (on: boolean) =>
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    value: (q: string) => ({ matches: on && q === "(display-mode: standalone)" }),
  });
function storage(fields: Partial<StorageManager>) {
  Object.defineProperty(navigator, "storage", { configurable: true, value: fields });
}

beforeEach(() => {
  newPhone();
  setOnline(false);
  setOutboxOwner(ADA);
  standalone(false);
});
afterEach(() => {
  vi.unstubAllGlobals();
  storage(undefined as unknown as StorageManager);
});

describe("keeping what's on the phone", () => {
  it("asks the browser to keep it for good once installed, once", async () => {
    const persist = vi.fn(async () => true);
    storage({ persist, persisted: async () => false });
    expect(await keepStorage()).toBe(false);
    expect(persist).not.toHaveBeenCalled();
    standalone(true);
    expect(installedApp()).toBe(true);
    expect(await keepStorage()).toBe(true);
    expect(await keepStorage()).toBe(false);
    expect(persist).toHaveBeenCalledOnce();
  });

  it("does nothing more once kept, or where the browser can't", async () => {
    standalone(true);
    const persist = vi.fn(async () => true);
    storage({ persist, persisted: async () => true });
    expect(await keepStorage()).toBe(true);
    expect(persist).not.toHaveBeenCalled();
    storage({});
    expect(await keepStorage()).toBe(false);
    storage({ persist: async () => Promise.reject(new Error("no")), persisted: async () => false });
    expect(await keepStorage()).toBe(false);
  });

  it("tells a nearly full phone before a save can't be kept", async () => {
    storage({ estimate: async () => ({ usage: 95, quota: 100 }) });
    expect(await nearlyFull()).toBe(true);
    storage({ estimate: async () => ({ usage: 10 * 1024 * 1024, quota: 25 * 1024 * 1024 }) });
    expect(await nearlyFull()).toBe(true);
    storage({ estimate: async () => ({ usage: 10, quota: 1024 * 1024 * 1024 }) });
    expect(await nearlyFull()).toBe(false);
    storage({ estimate: async () => ({}) });
    expect(await nearlyFull()).toBe(false);
    storage({ estimate: async () => Promise.reject(new Error("no")) });
    expect(await nearlyFull()).toBe(false);
    storage({});
    expect(await nearlyFull()).toBe(false);
    expect(NEARLY_FULL).toBe("Free some space so Fowlex can keep saving what you record with no signal.");
  });
});

describe("a long time offline", () => {
  const log = (day: number) => ({
    requestId: `log-${String(day).padStart(4, "0")}-abcd`,
    url: "/api/logs",
    body: { batchId: "b1", date: `2026-12-${String(day).padStart(2, "0")}`, deaths: day },
    label: `B-2026-07, ${day} Dec`,
    savedAt: `2026-12-${String(day).padStart(2, "0")}T18:00:00Z`,
  });

  it("sends 200 waiting saves in order, each once, quickly", async () => {
    for (let i = 0; i < 200; i++)
      enqueue({
        requestId: `req-${String(i).padStart(4, "0")}-abcd`,
        url: "/api/expenses",
        body: { n: i },
        label: `Spent ${i}`,
        savedAt: "2026-12-27T09:00:00Z",
      });
    const seen: number[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: RequestInit) => {
        seen.push((JSON.parse(String(init.body)) as { n: number }).n);
        return new Response("{}", { status: 201 });
      }),
    );
    setOnline(true);
    const started = performance.now();
    await flushOutbox();
    expect(performance.now() - started).toBeLessThan(15_000);
    expect(seen).toEqual(Array.from({ length: 200 }, (_, i) => i));
    expect((await keptFor(ADA)).queued).toEqual([]);
  });

  it("sends a week of logs without a conflict it shouldn't have", async () => {
    for (let day = 20; day <= 26; day++) enqueue(log(day));
    const logged = new Map<string, string>();
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: RequestInit) => {
        const body = JSON.parse(String(init.body)) as { date: string; requestId: string };
        // The server's rule: one log per batch per day, the same request answered as before.
        const had = logged.get(body.date);
        if (had && had !== body.requestId)
          return new Response(JSON.stringify({ error: { code: "already_logged", message: "Logged." } }), {
            status: 409,
          });
        logged.set(body.date, body.requestId);
        return new Response("{}", { status: had ? 200 : 201 });
      }),
    );
    setOnline(true);
    await flushOutbox();
    expect([...logged.keys()]).toEqual([
      "2026-12-20",
      "2026-12-21",
      "2026-12-22",
      "2026-12-23",
      "2026-12-24",
      "2026-12-25",
      "2026-12-26",
    ]);
    expect(await keptFor(ADA)).toEqual({ queued: [], failed: [] });
  });

  it("fills the snapshots to their cap and leaves what's waiting to send untouched", async () => {
    for (let day = 20; day <= 26; day++) enqueue(log(day));
    await keptFor(ADA);
    for (let i = 0; i < SNAPSHOT_CAP + 20; i++)
      await keepSnapshot({ part: `p${i}` }, { i }, { takenAt: new Date(Date.UTC(2026, 0, 1, 0, 0, i)).toISOString() });
    expect((await backend().all(storeName(ADA), "snapshots")).length).toBe(SNAPSHOT_CAP);
    expect(await readSnapshot({ part: "p0" })).toBeNull();
    expect((await keptFor(ADA)).queued).toHaveLength(7);
  });
});
