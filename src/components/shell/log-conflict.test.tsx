// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { OutboxIndicator } from "./outbox-indicator";
import { flushOutbox, sendOrKeep, setOutboxOwner } from "@/lib/offline/outbox";
import { keptFor, newPhone } from "@/test/outbox";

/*
 * A batch's log from before the farm's day (Phase 20), still waiting on a phone, that was logged on
 * another phone too: the header shows both side by side, to keep one or add the birds and eggs.
 */
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => "/log",
}));
vi.mock("@/lib/logs/service", () => ({ NO_TOTALS: {} }));
const toast = vi.hoisted(() => ({ success: vi.fn(), warning: vi.fn(), error: vi.fn(), message: vi.fn() }));
vi.mock("sonner", () => ({ toast }));
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true;
};

const TODAY = "2026-12-07";
const ADA = { accountId: "acc-ada", businessId: "biz-1", farmId: "farm-1" };
const B = "b".repeat(24);
const SAVED = "s".repeat(24);

const setOnline = (on: boolean) => {
  Object.defineProperty(navigator, "onLine", { configurable: true, get: () => on });
  window.dispatchEvent(new Event(on ? "online" : "offline"));
};

type Call = { url: string; method: string; body: Record<string, unknown> | null };
let calls: Call[] = [];
let respond: (call: Call) => Response;
beforeEach(() => {
  newPhone();
  calls = [];
  respond = () => new Response(JSON.stringify({ id: "l".repeat(24), version: 0, sold: 0 }), { status: 201 });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit = {}) => {
      if (navigator.onLine === false) throw new TypeError("Failed to fetch");
      const call = { url, method: init.method ?? "GET", body: init.body ? JSON.parse(String(init.body)) : null };
      calls.push(call);
      return respond(call);
    }),
  );
  setOnline(true);
  setOutboxOwner(ADA);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("a day logged on another phone too", () => {
  const saved = {
    id: SAVED,
    version: 2,
    date: TODAY,
    endDate: null,
    deaths: 1,
    sick: 0,
    culls: 2,
    cockDeaths: 0,
    feedKg: 50,
    eggs: null,
  };
  const alreadyLogged = () =>
    new Response(
      JSON.stringify({
        error: {
          code: "already_logged",
          message: "This batch already has a log for 2026-12-07. Open it to make changes.",
          field: "date",
          details: { id: SAVED, saved },
        },
      }),
      { status: 409 },
    );

  async function conflict() {
    setOnline(false);
    await sendOrKeep(
      "/api/logs",
      {
        batchId: B,
        date: TODAY,
        endDate: null,
        deaths: 3,
        sick: 0,
        culls: 0,
        cockDeaths: 0,
        feedKg: 40,
        eggs: null,
        notes: "Mine",
      },
      { requestId: "log-0001-abcd", label: "B-2026-07, 7 Dec" },
    );
    respond = (call) =>
      call.url === "/api/logs" && call.method === "POST" ? alreadyLogged() : new Response("{}", { status: 200 });
    render(<OutboxIndicator />);
    Object.defineProperty(navigator, "onLine", { configurable: true, get: () => true });
    await act(() => flushOutbox());
    fireEvent.click(await screen.findByRole("button", { name: "1 not sent" }));
    return within(screen.getByRole("list", { name: "Not sent" }));
  }

  it("shows both side by side, and keeping what's saved throws this phone's away", async () => {
    const list = await conflict();
    expect(list.getByText("B-2026-07, 7 Dec was logged on another phone too")).toBeTruthy();
    expect(list.getByText("1 dead, 2 culled, 50 kg of feed")).toBeTruthy();
    expect(list.getByText("3 dead, 40 kg of feed")).toBeTruthy();
    fireEvent.click(list.getByRole("button", { name: "Keep what's saved" }));
    await waitFor(async () => expect(await keptFor(ADA)).toEqual({ queued: [], failed: [] }));
  });

  it("keeps this phone's as a change to the saved log, from its version", async () => {
    const list = await conflict();
    fireEvent.click(list.getByRole("button", { name: "Keep this phone's" }));
    await waitFor(() => expect(calls.some((c) => c.method === "PATCH")).toBe(true));
    const patch = calls.find((c) => c.method === "PATCH")!;
    expect(patch).toMatchObject({
      url: `/api/logs/${SAVED}`,
      body: { deaths: 3, feedKg: 40, notes: "Mine", version: 2 },
    });
    await waitFor(async () => expect(await keptFor(ADA)).toEqual({ queued: [], failed: [] }));
  });

  it("adds this phone's birds to the saved log, keeping its feed and notes", async () => {
    const list = await conflict();
    respond = (call) =>
      call.method === "GET"
        ? new Response(
            JSON.stringify({
              rows: [{ ...saved, batchId: B, feedSource: "kg", notes: "Theirs", supplies: [], vaccines: [], sold: 0 }],
              total: 1,
            }),
            { status: 200 },
          )
        : new Response("{}", { status: 200 });
    fireEvent.click(list.getByRole("button", { name: "Add them together" }));
    await waitFor(() => expect(calls.some((c) => c.method === "PATCH")).toBe(true));
    const patch = calls.find((c) => c.method === "PATCH")!;
    expect(patch.url).toBe(`/api/logs/${SAVED}`);
    expect(patch.body).toMatchObject({ deaths: 4, culls: 2, feedKg: 50, notes: "Theirs", version: 2 });
    expect(patch.body).not.toHaveProperty("sold");
  });

  it("says so when the saved log can't be read to add to", async () => {
    const list = await conflict();
    respond = (call) =>
      call.method === "GET"
        ? new Response(JSON.stringify({ rows: [], total: 0 }), { status: 200 })
        : new Response("{}");
    fireEvent.click(list.getByRole("button", { name: "Add them together" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("The saved log isn't there any more."));
    expect((await keptFor(ADA)).failed).toHaveLength(1);
  });
});
