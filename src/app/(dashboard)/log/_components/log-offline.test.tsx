// @vitest-environment jsdom
import * as React from "react";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SimpleLog } from "./simple-log";
import { OutboxIndicator } from "@/components/shell/outbox-indicator";
import type { BatchView } from "@/lib/batches/service";
import { addDays } from "@/lib/dates";
import { scheduleFor } from "@/lib/health/rules";
import type { HealthView } from "@/lib/health/service";
import { enqueue, flushOutbox, sendOrKeep, setOutboxOwner } from "@/lib/offline/outbox";
import { keepSnapshot } from "@/lib/offline/snapshots";
import { WorkspaceProvider } from "@/lib/workspace";
import { keptFor, newPhone } from "@/test/outbox";

/*
 * The daily log on the foundation (18.3): kept on the phone with no signal, one log per batch per
 * day on this phone, and a day logged on another phone too shown side by side when it sends.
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

const batch = {
  id: B,
  version: 0,
  code: "B-2026-07",
  status: "active",
  phase: "active",
  closedOn: null,
  houseName: "House by the gate",
  placed: 500,
  paid: 500,
  chickCostKobo: 0,
  hatchedFrom: null,
  bookedChicks: null,
  shortfall: 0,
  pricePerChickKobo: 85_000,
  supplierName: "",
  ageAtPlacementDays: 0,
  pointOfLayAgeDays: 0,
  layWeeks: 0,
  liveBirds: 500,
  liveCocks: 0,
  ageDays: 40,
  pickedUp: true,
  type: "broiler",
  houseId: "h".repeat(24),
  placedOn: addDays(TODAY, -40),
  breed: "Ross 308",
  delivered: 500,
  deadOnArrival: 0,
  freeExtras: 0,
  targetSellAgeDays: 42,
  targetWeightGrams: 2200,
  totals: {
    deaths: 0,
    sick: 0,
    culls: 0,
    sold: 0,
    cockDeaths: 0,
    feedKg: 0,
    days: 0,
    lastWeight: null,
    eggs: { collected: 0, cracked: 0 },
  },
  breeder: false,
  cocks: 0,
} as unknown as BatchView;

const setOnline = (on: boolean) => {
  Object.defineProperty(navigator, "onLine", { configurable: true, get: () => on });
  window.dispatchEvent(new Event(on ? "online" : "offline"));
};
const tap = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));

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

function renderLog() {
  return render(
    <WorkspaceProvider me={{ id: "u", name: "Tunde", email: "t@f.com", role: "staff" }} batches={[]}>
      <OutboxIndicator />
      <SimpleLog
        batches={[batch]}
        logged={[{ batchId: B, date: addDays(TODAY, -1), endDate: null } as never]}
        marks={[]}
        feeds={[]}
        health={scheduleFor(batch.breed).map(
          (d) => ({ batchId: B, scheduleKey: d.key, date: batch.placedOn }) as HealthView,
        )}
        stock={[]}
        today={TODAY}
      />
    </WorkspaceProvider>,
  );
}

/** On to the check: the bag as it was, no medicine, no weight, no note. */
function toTheCheck() {
  for (let i = 0; i < 10 && !screen.queryByRole("heading", { name: "Is this right?" }); i++) {
    const start = screen.queryByRole("slider", { name: "How full was the open bag when you started?" });
    if (start) fireEvent.keyDown(start, { key: "End" });
    const now = screen.queryByRole("slider", { name: "How much is left in the open bag now?" });
    if (now) fireEvent.keyDown(now, { key: "End" });
    const no = screen.queryByRole("button", { name: /^No$/ });
    if (no) fireEvent.click(no);
    else tap(/^Next/);
  }
}

/** Today, all fine, the bag as it was: the check, then Save. */
function allFine() {
  tap(/^Today/);
  tap(/^Yes, all fine/);
  toTheCheck();
  tap(/Save/);
}

describe("the daily log on the phone", () => {
  it("keeps an all-fine day on the phone with no signal, says so, and sends it once when the signal is back", async () => {
    setOnline(false);
    renderLog();
    allFine();
    expect(await screen.findByRole("heading", { name: "Saved on this phone" })).toBeTruthy();
    expect(screen.getByText("It sends by itself when you're online.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "No signal: 1 waiting to send" })).toBeTruthy();
    const [kept] = (await keptFor(ADA)).queued;
    expect(kept).toMatchObject({ url: "/api/logs", label: "B-2026-07, 7 Dec 2026", body: { batchId: B, date: TODAY } });

    act(() => setOnline(true));
    await waitFor(() => expect(calls.filter((c) => c.url === "/api/logs")).toHaveLength(1));
    expect(calls[0].body).toMatchObject({ batchId: B, date: TODAY, requestId: kept.requestId });
    await waitFor(async () => expect((await keptFor(ADA)).queued).toEqual([]));
    // Sent: the done screen no longer says it's on the phone.
    expect(await screen.findByRole("heading", { name: "Sent" })).toBeTruthy();
    expect(screen.queryByText("It sends by itself when you're online.")).toBeNull();
  });

  it("says when the server didn't take it, never that it's waiting", async () => {
    setOnline(false);
    respond = () =>
      new Response(
        JSON.stringify({ error: { code: "closed", message: "B-2026-07 is closed, so its logs can't change." } }),
        {
          status: 409,
        },
      );
    renderLog();
    allFine();
    await screen.findByRole("heading", { name: "Saved on this phone" });
    act(() => setOnline(true));
    expect(await screen.findByRole("heading", { name: "Not sent" })).toBeTruthy();
    expect(
      screen.getByText("Fowlex couldn't take it. It's kept on this phone under Not sent, at the top, to put right."),
    ).toBeTruthy();
    expect((await keptFor(ADA)).failed).toHaveLength(1);
  });

  it("opens the day already waiting on this phone to change it, never a second log", async () => {
    setOnline(false);
    renderLog();
    tap(/^Today/);
    tap(/^No, something happened/);
    tap("One more death");
    tap("One more death");
    tap(/^Next/);
    toTheCheck();
    tap(/Save/);
    await screen.findByRole("heading", { name: "Saved on this phone" });
    const [first] = (await keptFor(ADA)).queued;
    expect(first.body).toMatchObject({ deaths: 2 });

    // Again, the same day: it opens with the two dead, and says saving changes it.
    tap("Log again");
    tap(/^Today/);
    expect(screen.getByRole("status").textContent).toBe(
      "This is already logged on this phone, waiting to send. Saving changes it.",
    );
    tap(/^No, something happened/);
    tap("One more death");
    tap(/^Next/);
    toTheCheck();
    // The two dead it opened with, and the one more; nobody sick isn't said.
    expect(screen.getByText("3 died.")).toBeTruthy();
    expect(screen.getByText("No feed used.")).toBeTruthy();
    tap(/Save/);
    await screen.findByRole("heading", { name: "Saved on this phone" });
    const kept = (await keptFor(ADA)).queued;
    expect(kept).toHaveLength(1);
    // The two dead it opened with, and the one more: still one log, the first's.
    expect(kept[0]).toMatchObject({ requestId: first.requestId, body: { deaths: 3 } });
  });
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

describe("a batch placed on this phone", () => {
  it("can be logged at once, the log waiting behind it", async () => {
    setOnline(false);
    const id = "9".repeat(24);
    await keepSnapshot({ farm: ADA.farmId, part: "choices" }, { houses: [{ id: "h2", name: "Pen B" }] });
    enqueue({
      requestId: "bat-0001-abcd",
      url: "/api/batches",
      body: {
        id,
        type: "broiler",
        houseId: "h2",
        placedOn: TODAY,
        breed: "Ross 308",
        delivered: 300,
        deadOnArrival: 0,
        freeExtras: 0,
        ageAtPlacementDays: 0,
      },
      label: "300 chicks in Pen B",
      savedAt: new Date().toISOString(),
    });
    renderLog();
    // Two batches now: the one on the server, and the new one on this phone.
    fireEvent.click(await screen.findByRole("button", { name: /^New batch/ }));
    allFine();
    await screen.findByRole("heading", { name: "Saved on this phone" });
    const [, log] = (await keptFor(ADA)).queued;
    expect(log).toMatchObject({
      url: "/api/logs",
      body: { batchId: id },
      after: [{ requestId: "bat-0001-abcd", field: "batchId" }],
    });
  });
});
