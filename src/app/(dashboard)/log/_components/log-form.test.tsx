// @vitest-environment jsdom
import * as React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { LogForm } from "./log-form";
import type { BatchView } from "@/lib/batches/service";
import { addDays } from "@/lib/dates";
import { NO_TOTALS } from "@/lib/logs/service";
import { WorkspaceProvider } from "@/lib/workspace";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => "/log",
}));
vi.mock("@/lib/logs/service", () => ({
  NO_TOTALS: {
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
}));

const TODAY = "2026-12-07"; // A Monday.
Element.prototype.scrollIntoView ??= () => undefined;

function batch(over: Partial<BatchView> = {}): BatchView {
  return {
    id: "b".repeat(24),
    version: 0,
    code: "B-2026-07",
    status: "active",
    phase: "active",
    closedOn: null,
    houseName: "House by the gate",
    placed: 500,
    paid: 500,
    chickCostKobo: 0,
    liveBirds: 500,
    liveCocks: 0,
    hatchedFrom: null,
    ageDays: 10,
    totals: NO_TOTALS,
    bookedChicks: null,
    pickedUp: true,
    shortfall: 0,
    type: "broiler",
    houseId: "h".repeat(24),
    placedOn: addDays(TODAY, -10),
    breed: "Ross 308",
    delivered: 500,
    deadOnArrival: 0,
    freeExtras: 0,
    pricePerChickKobo: 85_000,
    supplierName: "",
    ageAtPlacementDays: 0,
    targetSellAgeDays: 42,
    targetWeightGrams: 2200,
    pointOfLayAgeDays: 0,
    layWeeks: 0,
    breeder: false,
    cocks: 0,
    ...over,
  } as BatchView;
}

function renderLog(props: Partial<React.ComponentProps<typeof LogForm>> = {}) {
  return render(
    <WorkspaceProvider me={{ id: "u", name: "Tunde", email: "t@f.com", role: "staff" }} batches={[]}>
      <LogForm batches={[batch()]} recent={[]} today={TODAY} {...props} />
    </WorkspaceProvider>,
  );
}

let sent: Record<string, unknown>[] = [];
let asked: string[] = [];
/** Logs the server has, found by the day asked for. */
let onServer: Record<string, unknown>[] = [];
beforeEach(() => {
  sent = [];
  asked = [];
  onServer = [];
  window.localStorage.clear();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === "POST") {
        const body = JSON.parse(String(init.body)) as Record<string, unknown>;
        sent.push(body);
        return new Response(JSON.stringify({ ...body, id: "l".repeat(24), version: 0, sold: 0 }), { status: 201 });
      }
      asked.push(url);
      const rows = url.startsWith("/api/logs?") ? onServer.filter((l) => url.includes(`date=${l.date}`)) : [];
      return new Response(JSON.stringify({ rows, total: rows.length, page: 1, size: 50 }), { status: 200 });
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const more = (name: string, times = 1) => {
  for (let i = 0; i < times; i++) fireEvent.click(screen.getByRole("button", { name }));
};
const level = (name: string) => screen.getByRole("slider", { name });

describe("the detailed log", () => {
  it("counts feed in bags and sick birds, and sends the bags for the server to weigh", async () => {
    renderLog();
    // Birds sold come from Sales: the log doesn't ask.
    expect(screen.queryByText("Birds taken for sale")).toBeNull();
    more("One more sick bird", 2);
    fireEvent.click(screen.getByRole("radio", { name: "In bags" }));
    expect(screen.queryByLabelText("Feed used (kg)")).toBeNull();
    more("One more bag", 2);
    // The first bag log asks how full the open bag was to start with, then now.
    const start = level("How full was the open bag at the start?");
    const now = level("How full is the open bag now?");
    fireEvent.keyDown(start, { key: "End" });
    fireEvent.keyDown(now, { key: "End" });
    // Down a sixteenth at a time to half.
    for (let i = 0; i < 8; i++) fireEvent.keyDown(now, { key: "ArrowDown" });
    expect(now.getAttribute("aria-valuetext")).toBe("Half left");
    expect(screen.getByText("Used: 2½ bags, 62.5 kg")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Save log for today" }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toMatchObject({
      date: TODAY,
      sick: 2,
      deaths: 0,
      feedSource: "bags",
      feedBags: 2,
      bagLeftBefore: 1,
      bagLeft: 0.5,
      entry: "detailed",
    });
    expect(sent[0]).not.toHaveProperty("sold");
  });

  it("goes on from where the last bag log left the bag, and won't save more in the bag than before", async () => {
    renderLog({
      marks: [{ batchId: batch().id, date: addDays(TODAY, -1), endDate: null, bagLeft: 0.5 }],
    });
    expect(screen.getByRole("radio", { name: "In bags" }).getAttribute("aria-checked")).toBe("true");
    expect(level("How full was the open bag at the start?").getAttribute("aria-valuetext")).toBe("Half left");
    expect(screen.getByText("Where the last log left it")).toBeTruthy();
    // Full now, with nothing opened: someone added feed.
    fireEvent.keyDown(level("How full is the open bag now?"), { key: "End" });
    fireEvent.click(screen.getByRole("button", { name: "Save log for today" }));
    expect(await screen.findByText(/^That's more than was in the bag before/)).toBeTruthy();
    expect(sent).toHaveLength(0);
    fireEvent.keyDown(level("How full is the open bag now?"), { key: "Home" });
    expect(screen.getByText("Used: half a bag, 12.5 kg")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Save log for today" }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toMatchObject({ feedBags: 0, bagLeftBefore: 0.5, bagLeft: 0 });
  });

  it("goes back to kg when asked, and sends the kg typed", async () => {
    renderLog();
    fireEvent.click(screen.getByRole("radio", { name: "In bags" }));
    fireEvent.click(screen.getByRole("radio", { name: "In kg" }));
    // Typed with a comma for the point (a European keyboard): the same 87.5.
    fireEvent.change(screen.getByLabelText("Feed used (kg)"), { target: { value: "87," } });
    expect((screen.getByLabelText("Feed used (kg)") as HTMLInputElement).value).toBe("87.");
    fireEvent.change(screen.getByLabelText("Feed used (kg)"), { target: { value: "87,5" } });
    expect(screen.getByText("= 3.5 bags")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Save log for today" }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toMatchObject({ feedSource: "kg", feedKg: 87.5, feedBags: null, bagLeft: null });
  });

  it("asks the server for a past day's log, a page of one, and opens it to edit", async () => {
    const past = addDays(TODAY, -5);
    onServer = [
      {
        id: "l".repeat(24),
        version: 2,
        batchId: "b".repeat(24),
        date: past,
        endDate: null,
        deaths: 6,
        sick: 0,
        culls: 0,
        sold: 0,
        cockDeaths: 0,
        feedKg: 70,
        feedSource: "kg",
        feedBags: null,
        bagLeftBefore: null,
        bagLeft: null,
        feedType: "",
        feedItemId: null,
        waterLitres: null,
        avgWeightGrams: null,
        notes: "",
        supplies: [],
        eggs: null,
      },
    ];
    renderLog();
    fireEvent.change(screen.getByLabelText("Date"), { target: { value: past } });
    await waitFor(() => expect(screen.getByText(/is already logged for/)).toBeTruthy());
    expect(asked).toContain(`/api/logs?batchId=${"b".repeat(24)}&date=${past}`);
    expect(screen.getByRole("button", { name: "Save changes" })).toBeTruthy();

    // Changed with no signal: kept on the phone as a change from the version it opened at.
    Object.defineProperty(navigator, "onLine", { configurable: true, get: () => false });
    more("One more death");
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(window.localStorage.getItem("fowlex_outbox")).not.toBeNull());
    expect(JSON.parse(window.localStorage.getItem("fowlex_outbox")!)).toMatchObject([
      { url: `/api/logs/${"l".repeat(24)}`, method: "PATCH", version: 2, body: { deaths: 7 } },
    ]);
    Object.defineProperty(navigator, "onLine", { configurable: true, get: () => true });
  });

  it("leaves out feed and supplies counted in the store, and offers only what the farm logs every day", async () => {
    const feed = (id: string, name: string, logDaily: boolean) => ({
      id: id.repeat(24),
      name,
      unit: "bag",
      unitKg: 25,
      onHand: 20,
      logDaily,
    });
    const stock = [
      { id: "3".repeat(24), name: "Wood shavings", unit: "bag", category: "litter", onHand: 4 },
      { id: "4".repeat(24), name: "Diesel", unit: "litre", category: "fuel", onHand: 40, logDaily: true },
      { id: "5".repeat(24), name: "Amprolium", unit: "sachet", category: "medication", onHand: 9 },
    ];
    renderLog({ feeds: [feed("1", "Starter feed", false)], stock });
    // Every feed counted: no feed to fill in, and the day saves without it.
    expect(screen.queryByLabelText("Feed used (kg)")).toBeNull();
    expect(screen.getByText(/Feed is counted in the store/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Add something used" }));
    fireEvent.click(screen.getByRole("combobox", { name: "Thing used 1" }));
    expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual(["Choose from stock", "Diesel"]);
    fireEvent.keyDown(screen.getByRole("combobox", { name: "Thing used 1" }), { key: "Escape" });
    fireEvent.click(screen.getByRole("button", { name: "Remove thing used 1" }));
    fireEvent.click(screen.getByRole("button", { name: "Save log for today" }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toMatchObject({ feedKg: 0, feedItemId: null, supplies: [] });
    cleanup();

    // One feed logged every day: it's the only one offered.
    renderLog({ feeds: [feed("1", "Starter feed", false), feed("2", "Finisher feed", true)], stock: [] });
    fireEvent.click(screen.getByRole("combobox", { name: "Feed" }));
    expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual([expect.stringContaining("Finisher feed")]);
    // Nothing else logged: it says where those things are counted.
    expect(screen.getByText(/counted in the store, so they aren't logged here/)).toBeTruthy();
  });

  it("offers only finished weeks, from last week", () => {
    renderLog();
    fireEvent.click(screen.getByRole("radio", { name: "A week" }));
    expect(screen.getByRole("radio", { name: /^Last week/ })).toBeTruthy();
    expect(screen.queryByRole("radio", { name: /^This week/ })).toBeNull();
  });

  it("says when a batch has no finished week yet", () => {
    renderLog({ batches: [batch({ placedOn: TODAY })] });
    fireEvent.click(screen.getByRole("radio", { name: "A week" }));
    expect(
      screen.getByText("B-2026-07 has no finished week yet. Log it day by day until the week is over."),
    ).toBeTruthy();
  });
});
