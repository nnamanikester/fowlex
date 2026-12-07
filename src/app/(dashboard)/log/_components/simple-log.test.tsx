// @vitest-environment jsdom
import * as React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { LogScreens } from "./log-screens";
import { SimpleLog } from "./simple-log";
import type { BatchView } from "@/lib/batches/service";
import { addDays } from "@/lib/dates";
import { WorkspaceProvider } from "@/lib/workspace";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => "/log",
}));
vi.mock("@/lib/logs/service", () => ({ NO_TOTALS: {} }));

const TODAY = "2026-12-07"; // A Monday.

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
    ageDays: 40,
    bookedChicks: null,
    pickedUp: true,
    shortfall: 0,
    type: "broiler",
    houseId: "h".repeat(24),
    placedOn: addDays(TODAY, -40),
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
    ...over,
  } as BatchView;
}

const wrap = (node: React.ReactNode, role: "staff" | "owner" = "staff") =>
  render(
    <WorkspaceProvider me={{ id: "u", name: "Tunde", email: "t@f.com", role }} batches={[]}>
      {node}
    </WorkspaceProvider>,
  );
function renderSimple(props: Partial<React.ComponentProps<typeof SimpleLog>> = {}) {
  return wrap(<SimpleLog batches={[batch()]} logged={[]} marks={[]} feeds={[]} today={TODAY} {...props} />);
}

let sent: Record<string, unknown>[] = [];
let answer: () => Promise<Response>;
beforeEach(() => {
  sent = [];
  window.localStorage.clear();
  answer = async () =>
    new Response(JSON.stringify({ ...sent.at(-1), id: "l".repeat(24), version: 0, sold: 0 }), { status: 201 });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method !== "POST") return new Response("[]", { status: 200 });
      sent.push(JSON.parse(String(init.body)) as Record<string, unknown>);
      return answer();
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const tap = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const next = () => tap(/^Next/);
const heading = (name: string | RegExp) => screen.getByRole("heading", { name });
const slider = (name: string) => screen.getByRole("slider", { name });

/** Answers the feed step: `opened` new bags, the open bag full at the start and `now` left. */
function feed(opened: number, now: "End" | "Home" = "Home") {
  for (let i = 0; i < opened; i++) tap("One more bag");
  const start = screen.queryByRole("slider", { name: "How full was the open bag when you started?" });
  if (start) fireEvent.keyDown(start, { key: "End" });
  fireEvent.keyDown(slider("How much is left in the open bag now?"), { key: now });
}

describe("the simple log", () => {
  it("logs a normal day in a few taps, says it back in plain words, then saves", async () => {
    renderSimple();
    // One batch: no house to choose.
    expect(heading("Which days are you logging?")).toBeTruthy();
    tap(/^Today/);
    expect(heading("Was everything normal today?")).toBeTruthy();
    tap(/^Yes, all fine/);
    expect(heading("Feed")).toBeTruthy();
    feed(2);
    expect(screen.getByText("Eaten: 3 bags")).toBeTruthy();
    next();
    expect(heading("Anything else to say?")).toBeTruthy();
    next();
    expect(heading("Is this right?")).toBeTruthy();
    expect(screen.getByText("House by the gate (B-2026-07), today")).toBeTruthy();
    expect(screen.getByText("All fine: nobody sick, nobody died.")).toBeTruthy();
    expect(screen.getByText("3 bags of feed (75 kg).")).toBeTruthy();

    tap(/Save/);
    expect(await screen.findByRole("heading", { name: "Saved" })).toBeTruthy();
    expect(sent[0]).toMatchObject({
      date: TODAY,
      endDate: null,
      deaths: 0,
      sick: 0,
      culls: 0,
      feedSource: "bags",
      feedBags: 2,
      bagLeftBefore: 1,
      bagLeft: 0,
      entry: "simple",
      eggs: null,
    });
    expect(typeof sent[0].requestId).toBe("string");
    // Logged: today can't be chosen again.
    tap("Log again");
    expect(screen.getByText("Today is already logged.")).toBeTruthy();
  });

  it("counts the sick and the dead when something happened, and won't go on without what it needs", async () => {
    renderSimple({ batches: [batch({ liveBirds: 3 })] });
    tap(/^Today/);
    tap(/^No, something happened/);
    expect(heading("What happened?")).toBeTruthy();
    tap("One more sick bird");
    tap("One more sick bird");
    tap("One more death");
    tap("One more death");
    // Two dead leaves one alive: two can't be sick.
    next();
    expect(screen.getByRole("alert").textContent).toBe("Only 1 birds are left to fall sick.");
    tap("One less sick bird");
    next();
    // The feed step asks for the bag before going on.
    next();
    expect(screen.getByRole("alert").textContent).toBe("Show how full the bag was at the start first.");
    fireEvent.keyDown(slider("How full was the open bag when you started?"), { key: "End" });
    next();
    expect(screen.getByRole("alert").textContent).toBe("Show how full the bag is now first.");
    // More now than at the start, with no bag opened: can't be.
    fireEvent.keyDown(slider("How full was the open bag when you started?"), { key: "Home" });
    fireEvent.keyDown(slider("How much is left in the open bag now?"), { key: "End" });
    next();
    expect(screen.getByRole("alert").textContent).toMatch(/^That's more than was in the bag before/);
    fireEvent.keyDown(slider("How much is left in the open bag now?"), { key: "Home" });
    next();
    next();
    expect(screen.getByText("1 fell sick, 2 died.")).toBeTruthy();
    tap(/Save/);
    await screen.findByRole("heading", { name: "Saved" });
    expect(sent[0]).toMatchObject({ sick: 1, deaths: 2, feedBags: 0, bagLeftBefore: 0, bagLeft: 0 });
  });

  it("goes back a step, keeping the answers", () => {
    renderSimple();
    tap(/^Today/);
    tap(/^No, something happened/);
    tap("One more death");
    tap("Back");
    expect(heading("Was everything normal today?")).toBeTruthy();
    tap(/^No, something happened/);
    expect((screen.getByLabelText("How many died?") as HTMLInputElement).value).toBe("1");
  });

  it("offers last week and last month when they're finished and not logged, and says why when not", async () => {
    const b = batch();
    renderSimple({
      batches: [b],
      // Last month's 3 Nov is logged already.
      logged: [{ batchId: b.id, date: "2026-11-03", endDate: null }],
    });
    expect(screen.getByRole("button", { name: /^Last week/ }).textContent).toContain("30 Nov to 6 Dec");
    const month = screen.getByRole("button", { name: /^Last month/ });
    expect(month.getAttribute("aria-disabled")).toBe("true");
    expect(month.textContent).toContain("Some of last month is already logged.");
    // Tapping it does nothing.
    fireEvent.click(month);
    expect(heading("Which days are you logging?")).toBeTruthy();

    tap(/^Last week/);
    expect(heading("Was everything normal last week?")).toBeTruthy();
    tap(/^Yes, all fine/);
    expect(screen.getByLabelText("New bags opened last week")).toBeTruthy();
    feed(5);
    next();
    next();
    expect(screen.getByText("House by the gate (B-2026-07), last week, 30 Nov to 6 Dec")).toBeTruthy();
    tap(/Save/);
    await screen.findByRole("heading", { name: "Saved" });
    expect(sent[0]).toMatchObject({ date: "2026-11-30", endDate: "2026-12-06" });
  });

  it("says when a batch is too young for a full week or month", () => {
    renderSimple({ batches: [batch({ placedOn: TODAY })] });
    expect(screen.getByRole("button", { name: /^Last week/ }).textContent).toContain(
      "B-2026-07 hasn't had a full week yet.",
    );
    expect(screen.getByRole("button", { name: /^Last month/ }).getAttribute("aria-disabled")).toBe("true");
  });

  it("asks which house when there are several, and counts a layer flock's eggs in trays", async () => {
    const layers = batch({ id: "c".repeat(24), code: "L-2026-01", houseName: "Layer house", type: "layer" });
    renderSimple({ batches: [batch(), layers] });
    expect(heading("Which house?")).toBeTruthy();
    tap(/^Layer house/);
    tap(/^Today/);
    tap(/^Yes, all fine/);
    expect(heading("How many eggs were collected?")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Full trays"), { target: { value: "12" } });
    fireEvent.change(screen.getByLabelText("Loose eggs"), { target: { value: "10" } });
    tap("One more cracked egg");
    expect(screen.getByText("12 trays and 10 eggs collected")).toBeTruthy();
    next();
    feed(0);
    next();
    next();
    expect(screen.getByText("12 trays and 10 eggs collected, 1 cracked.")).toBeTruthy();
    tap(/Save/);
    await screen.findByRole("heading", { name: "Saved" });
    expect(sent[0]).toMatchObject({ batchId: layers.id, eggs: { collected: 370, cracked: 1, sizes: null } });
  });

  it("starts the feed from where the last bag log left the bag", () => {
    const b = batch();
    renderSimple({ marks: [{ batchId: b.id, date: addDays(TODAY, -1), endDate: null, bagLeft: 0.5 }] });
    tap(/^Today/);
    tap(/^Yes, all fine/);
    // Not asked again: yesterday's log left it half full.
    expect(screen.queryByRole("slider", { name: "How full was the open bag when you started?" })).toBeNull();
    fireEvent.keyDown(slider("How much is left in the open bag now?"), { key: "Home" });
    expect(screen.getByText("Eaten: ½ bag")).toBeTruthy();
  });

  it("keeps the log on the phone when there's no signal", async () => {
    answer = () => Promise.reject(new TypeError("Failed to fetch"));
    renderSimple();
    tap(/^Today/);
    tap(/^Yes, all fine/);
    feed(1);
    next();
    next();
    tap(/Save/);
    expect(await screen.findByRole("heading", { name: "Saved on this phone" })).toBeTruthy();
    expect(screen.getByText("There's no signal. It sends by itself when there is.")).toBeTruthy();
    expect(window.localStorage.getItem("fowlex_outbox") ?? JSON.stringify(window.localStorage)).toContain(
      '"entry":"simple"',
    );
  });

  it("takes a refusal back to the step it's about, in the server's words", async () => {
    answer = async () =>
      new Response(
        JSON.stringify({
          error: { code: "already_logged", message: "This batch already has a log for today.", field: "date" },
        }),
        { status: 409 },
      );
    renderSimple();
    tap(/^Today/);
    tap(/^Yes, all fine/);
    feed(1);
    next();
    next();
    tap(/Save/);
    expect(await screen.findByText("This batch already has a log for today.")).toBeTruthy();
    expect(heading("Which days are you logging?")).toBeTruthy();
  });

  it("has nothing to ask with no batches growing", () => {
    renderSimple({ batches: [] });
    expect(screen.getByText("No birds to log")).toBeTruthy();
  });
});

describe("the two log screens", () => {
  const props = { batches: [batch()], recent: [], logged: [], today: TODAY };

  it("opens staff on the simple log and remembers a switch to the detailed one", () => {
    wrap(<LogScreens simpleFirst {...props} />);
    expect(heading("Which days are you logging?")).toBeTruthy();
    tap(/Use the detailed log/);
    expect(screen.getByRole("radio", { name: "A day" })).toBeTruthy();
    cleanup();
    wrap(<LogScreens simpleFirst {...props} />);
    expect(screen.getByRole("button", { name: /Use the simple log/ })).toBeTruthy();
  });

  it("opens everyone else on the detailed log", () => {
    wrap(<LogScreens simpleFirst={false} {...props} />, "owner");
    expect(screen.getByRole("button", { name: /Use the simple log/ })).toBeTruthy();
  });
});
