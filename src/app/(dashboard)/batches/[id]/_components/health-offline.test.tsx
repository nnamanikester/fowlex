// @vitest-environment jsdom
import * as React from "react";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { HealthOnPhone } from "./health-on-phone";
import { HealthSheet } from "./health-sheet";
import type { StockChoice } from "./health-tab";
import type { BatchView } from "@/lib/batches/service";
import { addDays, today as lagosToday } from "@/lib/dates";
import type { HealthView } from "@/lib/health/service";
import { flushOutbox, setOutboxOwner } from "@/lib/offline/outbox";
import { keepSnapshot } from "@/lib/offline/snapshots";
import { keptFor, newPhone } from "@/test/outbox";

/*
 * Health with no signal (18.5): the batch's health tab opens from what this phone last saw, the
 * programme says what's due today, a dose due is recorded in two taps and shows on the batch as
 * "On this phone", and a drug waiting to send says when birds can go for meat.
 */
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), message: vi.fn() } }));
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true;
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.open = false;
};

const ADA = { accountId: "acc-ada", businessId: "biz-1", farmId: "farm-1" };
const TODAY = lagosToday();
const IBD = "i".repeat(24);
// Day 14 today: Gumboro is due.
const batch = {
  id: "b".repeat(24),
  code: "B-2026-05",
  houseName: "House 1",
  breed: "Ross 308",
  placedOn: addDays(TODAY, -14),
  ageAtPlacementDays: 0,
  status: "active",
  phase: "active",
} as BatchView;
const stock: StockChoice[] = [
  { id: IBD, name: "IBD vaccine", unit: "vial", category: "vaccine", onHand: 3, withdrawalDays: null },
];
const newcastle = {
  id: "e".repeat(24),
  version: 0,
  batchId: batch.id,
  date: addDays(TODAY, -7),
  kind: "vaccination",
  product: "Newcastle",
  scheduleKey: "nd-1",
  route: "Eye drop",
  dose: "",
  givenBy: "Musa",
  costKobo: 0,
  withdrawalDays: 0,
  notes: "",
} as HealthView;
const setOnline = (on: boolean) => {
  Object.defineProperty(navigator, "onLine", { configurable: true, get: () => on });
  window.dispatchEvent(new Event(on ? "online" : "offline"));
};
const tap = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));

let sent: { url: string; body: Record<string, unknown> }[] = [];
beforeEach(() => {
  newPhone();
  sent = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      if (navigator.onLine === false) throw new TypeError("Failed to fetch");
      if (url.startsWith("/api/help")) return new Response("{}", { status: 200 });
      sent.push({ url, body: JSON.parse(String(init?.body ?? "{}")) });
      return new Response(JSON.stringify({ id: "h".repeat(24) }), { status: 201 });
    }),
  );
  setOnline(true);
  setOutboxOwner(ADA);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const showTab = () =>
  render(
    <HealthOnPhone
      farm="farm-1"
      at={`${addDays(TODAY, -1)}T18:00:00.000Z`}
      batch={batch}
      events={[newcastle]}
      stock={stock}
      today={addDays(TODAY, -1)}
      canLog
      canWrite
    />,
  );

describe("the health tab with no signal", () => {
  it("opens from what this phone last saw, with today's doses due", async () => {
    await keepSnapshot(
      { farm: "farm-1", part: "batch.health", args: { batch: batch.id } },
      { batch, events: [newcastle], stock, today: addDays(TODAY, -1) },
      { takenAt: new Date().toISOString() },
    );
    setOnline(false);
    showTab();
    // Worked out for today on the phone, not the day the snapshot was taken (Gumboro is due today).
    expect(await screen.findByRole("button", { name: "Record Gumboro (IBD)" })).toBeTruthy();
    expect(screen.getByText(/^As of /)).toBeTruthy();
  });

  it("records a dose due today in two taps, shows it on the batch as On this phone, and sends it once", async () => {
    setOnline(false);
    showTab();
    tap("Record Gumboro (IBD)");
    expect(screen.getByRole("heading", { name: /Gumboro \(IBD\) vaccine for .* is due today\. Given\?/ })).toBeTruthy();
    tap(/^Yes, today/); // 1
    tap(/^Save/); // 2
    expect(await screen.findByRole("heading", { name: "Saved on this phone" })).toBeTruthy();
    expect(screen.getByText("It sends by itself when you're online.")).toBeTruthy();
    tap("Done");

    // On the batch: the dose is given, on this phone, and the record shows waiting.
    await waitFor(() => expect(screen.queryByRole("button", { name: "Record Gumboro (IBD)" })).toBeNull());
    expect(screen.getAllByText("On this phone")).toHaveLength(2);
    const [kept] = (await keptFor(ADA)).queued;
    expect(kept.body).toMatchObject({ scheduleKey: "ibd-1", itemId: IBD, quantity: 1, date: TODAY });

    // Back online: sent once.
    act(() => setOnline(true));
    await act(() => flushOutbox());
    expect(sent.filter((s) => s.url === "/api/health")).toHaveLength(1);
    expect((await keptFor(ADA)).queued).toEqual([]);
  });

  it("says a record's withdrawal on the batch while it waits", async () => {
    setOnline(false);
    const { enqueue } = await import("@/lib/offline/outbox");
    act(() =>
      enqueue({
        requestId: "med-0001-abcd",
        url: "/api/health",
        body: {
          batchId: batch.id,
          date: TODAY,
          kind: "medication",
          product: "Enrofloxacin",
          route: "Drinking water",
          withdrawalDays: 5,
        },
        label: "Enrofloxacin for B-2026-05",
        savedAt: new Date().toISOString(),
      }),
    );
    showTab();
    const record = screen.getByText("Enrofloxacin").closest("li")!;
    expect(within(record).getByText(/^No sale until after /)).toBeTruthy();
    expect(within(record).getByText("On this phone")).toBeTruthy();
  });
});

describe("fixing a record with no signal", () => {
  const sheet = (onClose = vi.fn()) =>
    render(
      <HealthSheet
        batch={batch}
        plan={[]}
        event={{ ...newcastle, version: 3 }}
        initial={{ ...newcastle }}
        stock={stock}
        today={TODAY}
        canDelete
        onClose={onClose}
      />,
    );

  it("keeps a change on the phone, from the version it was opened at", async () => {
    setOnline(false);
    const onClose = vi.fn();
    sheet(onClose);
    fireEvent.change(screen.getByLabelText("Notes"), { target: { value: "Given late in the day" } });
    tap("Save changes");
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect((await keptFor(ADA)).queued).toMatchObject([
      {
        url: `/api/health/${newcastle.id}`,
        method: "PATCH",
        version: 3,
        body: { notes: "Given late in the day" },
      },
    ]);
  });

  it("keeps a deletion on the phone too", async () => {
    setOnline(false);
    const onClose = vi.fn();
    sheet(onClose);
    tap(/Delete record/);
    const confirm = await screen.findByRole("heading", { name: "Delete this health record?" });
    fireEvent.click(within(confirm.closest("dialog")!).getByRole("button", { name: /Delete record/ }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect((await keptFor(ADA)).queued).toMatchObject([{ url: `/api/health/${newcastle.id}`, method: "DELETE" }]);
  });
});
