// @vitest-environment jsdom
import * as React from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { LogScreens } from "./log-screens";
import { SimpleLog } from "./simple-log";
import type { BatchView } from "@/lib/batches/service";
import { addDays } from "@/lib/dates";
import { scheduleFor } from "@/lib/health/rules";
import type { HealthView } from "@/lib/health/service";
import { WorkspaceProvider } from "@/lib/workspace";
import { browseAs, browseAsComputer, UA } from "@/test/user-agents";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => "/log",
}));
vi.mock("@/lib/logs/service", () => ({ NO_TOTALS: {} }));

HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true;
};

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
/** Every scheduled vaccine already on the batch's record, so none are asked about. */
const allGiven = (b: BatchView) =>
  scheduleFor(b.breed).map((d) => ({ batchId: b.id, scheduleKey: d.key, date: b.placedOn }) as HealthView);
/** Logged up to yesterday, so no days are missing. */
const upToYesterday = (b: BatchView) => [{ batchId: b.id, date: addDays(TODAY, -1), endDate: null }];

/** Something the farm logs every day, so the log asks what else was used. */
const LOGGED = {
  id: "9".repeat(24),
  name: "Virkon S",
  unit: "sachet",
  category: "disinfectant",
  onHand: 10,
  logDaily: true,
};

function renderSimple(props: Partial<React.ComponentProps<typeof SimpleLog>> = {}) {
  const batches = props.batches ?? [batch()];
  return wrap(
    <SimpleLog
      batches={batches}
      logged={batches.flatMap(upToYesterday)}
      marks={[]}
      feeds={[]}
      health={batches.flatMap(allGiven)}
      stock={[LOGGED]}
      today={TODAY}
      {...props}
    />,
  );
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
  browseAsComputer();
  window.sessionStorage.clear();
});

const tap = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const next = () => tap(/^Next/);
const heading = (name: string | RegExp) => screen.getByRole("heading", { name });
const slider = (name: string) => screen.getByRole("slider", { name });

/** Which batch, when more than one is growing; with one, it's chosen and not asked. */
function pick(code = "B-2026-07") {
  if (!screen.queryByRole("heading", { name: "Which batch?" })) return;
  tap(new RegExp(`^${code}`));
}

/** No medicine, nothing else used from the store, and no birds weighed. */
function noExtras() {
  // Asked only when something happened (or more was asked for): no medicine, nothing else used,
  // nobody weighed, no note.
  if (!screen.queryByRole("heading", { name: "Did the birds get any medicine?" })) return;
  tap("No");
  tap("No");
  tap("No");
  next();
}

/** All fine, on the check: adds medicine, something used, a weight or a note to the log. */
function addMore() {
  if (!screen.queryByRole("heading", { name: "Is this right?" })) return;
  tap(/Medicine, something used, a weight or a note/);
  tap("Add more to this log");
}

/** Answers the feed step: `opened` new bags, the open bag full at the start and `now` left. */
function feed(opened: number, now: "End" | "Home" = "Home") {
  for (let i = 0; i < opened; i++) tap("One more bag");
  const start = screen.queryByRole("slider", { name: "How full was the open bag when you started?" });
  if (start) fireEvent.keyDown(start, { key: "End" });
  fireEvent.keyDown(slider("How much is left in the open bag now?"), { key: now });
}

describe("the simple log", () => {
  it("suggests the home screen to a farm hand on a phone once the day is saved, never before", async () => {
    browseAs(UA.androidFirefox);
    renderSimple();
    const card = () => screen.queryByRole("region", { name: "Add Fowlex to your home screen" });
    pick();
    expect(card()).toBeNull();
    tap(/^Today/);
    tap(/^Yes, all fine/);
    feed(0);
    next();
    noExtras();
    expect(card()).toBeNull();
    tap(/Save/);
    expect(await screen.findByRole("heading", { name: "Saved" })).toBeTruthy();
    expect(card()).not.toBeNull();
    tap("Show me how");
    expect(screen.getByText("Tap Install app")).toBeTruthy();
  });

  it("logs a normal day in a few taps, says it back in plain words, then saves", async () => {
    renderSimple();
    // One batch growing: it's the one, not asked.
    expect(screen.queryByRole("heading", { name: "Which batch?" })).toBeNull();
    expect(heading("Which days are you logging?")).toBeTruthy();
    // No total promised before "Was everything normal?" decides the path.
    expect(screen.getByText("Step 1")).toBeTruthy();
    expect(screen.queryByRole("progressbar")).toBeNull();
    tap(/^Today/);
    expect(heading("Was everything normal today?")).toBeTruthy();
    tap(/^Yes, all fine/);
    expect(heading("Feed")).toBeTruthy();
    feed(2);
    expect(screen.getByText("Eaten: 3 bags")).toBeTruthy();
    next();
    // All fine and nothing else due: no questions about medicine, store, weight or notes.
    expect(heading("Is this right?")).toBeTruthy();
    expect(screen.getByText("Step 4 of 4")).toBeTruthy();
    expect(screen.getByText("B-2026-07 (House by the gate), today")).toBeTruthy();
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
    pick();
    expect(screen.getByText("Today is already logged.")).toBeTruthy();
  });

  it("saves an all-fine day in two taps once the feed is in, and asks more only when asked", async () => {
    renderSimple();
    tap(/^Today/);
    tap(/^Yes, all fine/);
    feed(0);
    next();
    // The check, then Save: two taps after the feed.
    tap(/Medicine, something used, a weight or a note/);
    tap("Add more to this log");
    expect(heading("Did the birds get any medicine?")).toBeTruthy();
    tap("Back");
    expect(heading("Feed")).toBeTruthy();
    next();
    expect(heading("Did the birds get any medicine?")).toBeTruthy();
    noExtras();
    expect(heading("Is this right?")).toBeTruthy();
    // Already asked: nothing more to add.
    expect(screen.queryByRole("button", { name: /Medicine, something used/ })).toBeNull();
    tap(/Save/);
    expect(await screen.findByRole("heading", { name: "Saved" })).toBeTruthy();
    expect(sent[0]).toMatchObject({ deaths: 0, sick: 0, supplies: [], notes: "", avgWeightGrams: null });
    // Again: the extras aren't asked unless asked for.
    tap("Log again");
    expect(heading("Which days are you logging?")).toBeTruthy();
  });

  it("says the feed in quarters, the way people say it, and still sends it exactly", async () => {
    renderSimple();
    tap(/^Today/);
    tap(/^Yes, all fine/);
    for (let i = 0; i < 13; i++) tap("One more bag");
    fireEvent.keyDown(slider("How full was the open bag when you started?"), { key: "End" });
    const now = slider("How much is left in the open bag now?");
    fireEvent.keyDown(now, { key: "Home" });
    for (let i = 0; i < 3; i++) fireEvent.keyDown(now, { key: "ArrowUp" });
    expect(now.getAttribute("aria-valuetext")).toBe("About ¼ left");
    expect(screen.getByText("Eaten: about 13¾ bags")).toBeTruthy();
    next();
    expect(screen.getByText("About 13¾ bags of feed (345.3 kg).")).toBeTruthy();
    tap(/Save/);
    await screen.findByRole("heading", { name: "Saved" });
    expect(sent[0]).toMatchObject({ feedBags: 13, bagLeftBefore: 1, bagLeft: 3 / 16 });
  });

  it("doesn't ask for feed that's counted in the store, and asks for one the farm logs every day", async () => {
    const feedItem = (id: string, name: string, logDaily: boolean) => ({
      id: id.repeat(24),
      name,
      unit: "bag",
      unitKg: 25,
      onHand: 20,
      logDaily,
    });
    // Counted (the default): an all-fine day is two taps, with no feed in it.
    renderSimple({ feeds: [feedItem("1", "Starter feed", false)] });
    tap(/^Today/);
    tap(/^Yes, all fine/);
    expect(heading("Is this right?")).toBeTruthy();
    expect(screen.queryByText(/of feed/)).toBeNull();
    tap(/Save/);
    await screen.findByRole("heading", { name: "Saved" });
    expect(sent[0]).toMatchObject({
      feedSource: "kg",
      feedKg: 0,
      feedBags: null,
      bagLeftBefore: null,
      bagLeft: null,
      feedItemId: null,
    });
    cleanup();

    // Switched to "log it": asked again, from that feed only.
    renderSimple({ feeds: [feedItem("1", "Starter feed", false), feedItem("2", "Finisher feed", true)] });
    tap(/^Today/);
    tap(/^Yes, all fine/);
    expect(heading("Feed")).toBeTruthy();
    expect(screen.getByText("Finisher feed, 25 kg a bag")).toBeTruthy();
    feed(1);
    next();
    tap(/Save/);
    await screen.findByRole("heading", { name: "Saved" });
    expect(sent[1]).toMatchObject({ feedSource: "bags", feedBags: 1, feedItemId: "2".repeat(24) });
  });

  it("asks which batch when more than one is growing", () => {
    renderSimple({ batches: [batch(), batch({ id: "c".repeat(24), code: "B-2026-08", houseName: "Back house" })] });
    expect(heading("Which batch?")).toBeTruthy();
    tap(/^B-2026-08/);
    expect(screen.getByText("B-2026-08 · Back house")).toBeTruthy();
  });

  it("counts the sick and the dead when something happened, and won't go on without what it needs", async () => {
    renderSimple({ batches: [batch({ liveBirds: 3 })] });
    pick();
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
    tap("One more cull");
    tap("One less death");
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
    noExtras();
    expect(screen.getByText("1 fell sick, 1 died, 1 culled.")).toBeTruthy();
    tap(/Save/);
    await screen.findByRole("heading", { name: "Saved" });
    expect(sent[0]).toMatchObject({ sick: 1, deaths: 1, culls: 1, feedBags: 0, bagLeftBefore: 0, bagLeft: 0 });
  });

  it("goes back a step, keeping the answers", () => {
    renderSimple();
    pick();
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
      // Last month's 3 Nov is logged already; last week isn't.
      logged: [{ batchId: b.id, date: "2026-11-03", endDate: null }],
    });
    pick();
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
    noExtras();
    expect(screen.getByText("B-2026-07 (House by the gate), last week, 30 Nov to 6 Dec")).toBeTruthy();
    tap(/Save/);
    await screen.findByRole("heading", { name: "Saved" });
    expect(sent[0]).toMatchObject({ date: "2026-11-30", endDate: "2026-12-06" });
  });

  it("says when a batch is too young for a full week or month", () => {
    renderSimple({ batches: [batch({ placedOn: TODAY })] });
    pick();
    expect(screen.getByRole("button", { name: /^Last week/ }).textContent).toContain(
      "B-2026-07 hasn't had a full week yet.",
    );
    expect(screen.getByRole("button", { name: /^Last month/ }).getAttribute("aria-disabled")).toBe("true");
  });

  it("asks which batch, and counts a layer flock's eggs in trays", async () => {
    const layers = batch({ id: "c".repeat(24), code: "L-2026-01", houseName: "Layer house", type: "layer" });
    renderSimple({ batches: [batch(), layers] });
    pick("L-2026-01");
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
    noExtras();
    expect(screen.getByText("12 trays and 10 eggs collected, 1 cracked.")).toBeTruthy();
    tap(/Save/);
    await screen.findByRole("heading", { name: "Saved" });
    expect(sent[0]).toMatchObject({ batchId: layers.id, eggs: { collected: 370, cracked: 1, sizes: null } });
  });

  it("starts the feed from where the last bag log left the bag", () => {
    const b = batch();
    renderSimple({ marks: [{ batchId: b.id, date: addDays(TODAY, -1), endDate: null, bagLeft: 0.5 }] });
    pick();
    tap(/^Today/);
    tap(/^Yes, all fine/);
    // Not asked again: yesterday's log left it half full.
    expect(screen.queryByRole("slider", { name: "How full was the open bag when you started?" })).toBeNull();
    fireEvent.keyDown(slider("How much is left in the open bag now?"), { key: "Home" });
    expect(screen.getByText("Eaten: half a bag")).toBeTruthy();
  });

  it("keeps the log on the phone when there's no signal", async () => {
    answer = () => Promise.reject(new TypeError("Failed to fetch"));
    renderSimple();
    pick();
    tap(/^Today/);
    tap(/^Yes, all fine/);
    feed(1);
    next();
    noExtras();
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
    pick();
    tap(/^Today/);
    tap(/^Yes, all fine/);
    feed(1);
    next();
    noExtras();
    tap(/Save/);
    expect(await screen.findByText("This batch already has a log for today.")).toBeTruthy();
    expect(heading("Which days are you logging?")).toBeTruthy();
  });

  it("asks about each vaccine that was due, and records the ones given", async () => {
    const b = batch();
    // Day 40 with nothing on the health record: Newcastle, Gumboro and the boosters are all due.
    renderSimple({ health: [] });
    pick();
    tap(/^Today/);
    tap(/^Yes, all fine/);
    feed(1);
    next();
    expect(heading("Vaccines that were due")).toBeTruthy();
    const due = scheduleFor(b.breed);
    next();
    expect(screen.getByRole("alert").textContent).toBe("Say whether each vaccine was given first.");
    tap(`${due[0].vaccine}: given`);
    // Given: how many vials, one unless they say more. None in the store: it still logs.
    expect(screen.getByText("None in the store")).toBeTruthy();
    tap("One more vial");
    for (const d of due.slice(1)) tap(`${d.vaccine}: not given`);
    next();
    noExtras();
    expect(screen.getByText(`${due[0].vaccine}: given, 2 vials.`)).toBeTruthy();
    expect(screen.getByText(`${due[1].vaccine}: not given.`)).toBeTruthy();
    tap(/Save/);
    await screen.findByRole("heading", { name: "Saved" });
    // No item: the server makes one for it, below zero until it's bought.
    expect(sent[0].vaccines).toEqual([{ scheduleKey: due[0].key, itemId: null, quantity: 2 }]);
  });

  it("takes a given vaccine from the farm's own, in its unit", async () => {
    const lasota = { id: "f".repeat(24), name: "Lasota", unit: "bottle", category: "vaccine", onHand: 3 };
    renderSimple({ health: [], stock: [lasota] });
    pick();
    tap(/^Today/);
    tap(/^Yes, all fine/);
    feed(1);
    next();
    const [nd, ...rest] = scheduleFor(batch().breed);
    tap(`${nd.vaccine}: given`);
    expect(screen.getByText("3 bottles in the store")).toBeTruthy();
    expect(screen.getByLabelText(`How many bottles of ${nd.vaccine}?`)).toBeTruthy();
    // Can't go below one.
    tap("One less bottle");
    expect((screen.getByLabelText(`How many bottles of ${nd.vaccine}?`) as HTMLInputElement).value).toBe("1");
    for (const d of rest) tap(`${d.vaccine}: not given`);
    next();
    noExtras();
    tap(/Save/);
    await screen.findByRole("heading", { name: "Saved" });
    expect(sent[0].vaccines).toEqual([{ scheduleKey: nd.key, itemId: lasota.id, quantity: 1 }]);
  });

  it("takes what else was used from the store, in each thing's own unit", async () => {
    const stock = [
      { id: "a".repeat(24), name: "Virkon S", unit: "sachet", category: "disinfectant", onHand: 10, logDaily: true },
      { id: "d".repeat(24), name: "Wood shavings", unit: "bag", category: "litter", onHand: 4, logDaily: true },
      // Counted in the store, not logged: not asked about.
      { id: "c".repeat(24), name: "Charcoal", unit: "bag", category: "fuel", onHand: 6 },
      // Drugs are asked about on their own, not here.
      { id: "b".repeat(24), name: "Amprolium", unit: "sachet", category: "medication", onHand: 10 },
      // Vaccines are asked about from the schedule, not here.
      { id: "e".repeat(24), name: "Lasota", unit: "vial", category: "vaccine", onHand: 3 },
    ];
    renderSimple({ stock });
    pick();
    tap(/^Today/);
    tap(/^Yes, all fine/);
    feed(1);
    next();
    addMore();
    tap("No"); // No medicine.
    tap("Yes");
    expect(screen.queryByLabelText("Lasota")).toBeNull();
    expect(screen.queryByLabelText("Amprolium")).toBeNull();
    expect(screen.queryByText("Charcoal")).toBeNull();
    expect(screen.getByText("10 sachets in the store")).toBeTruthy();
    // Yes, then nothing tapped: say so.
    next();
    expect(screen.getByRole("alert").textContent).toBe("Tap + on what you used, or go back and say No.");
    tap("One more sachet");
    tap("One more sachet");
    tap("One more bag");
    next();
    tap("No");
    next();
    expect(screen.getByText("Also used: 2 sachets Virkon S, a full bag Wood shavings.")).toBeTruthy();
    tap(/Save/);
    await screen.findByRole("heading", { name: "Saved" });
    expect(sent[0].supplies).toEqual([
      { itemId: stock[0].id, quantity: 2 },
      { itemId: stock[1].id, quantity: 1 },
    ]);
  });

  it("asks how much of another bag was used, for things kept in bags", async () => {
    const shavings = {
      id: "d".repeat(24),
      name: "Wood shavings",
      unit: "bag",
      category: "litter",
      onHand: 4,
      logDaily: true,
    };
    renderSimple({ stock: [shavings] });
    pick();
    tap(/^Today/);
    tap(/^Yes, all fine/);
    feed(1);
    next();
    addMore();
    tap("No"); // No medicine.
    tap("Yes");
    expect(screen.getByLabelText("Full bags used")).toBeTruthy();
    const part = slider("How much of another bag of Wood shavings was used?");
    expect(part.getAttribute("aria-valuetext")).toBe("None of another bag");
    tap("One more bag");
    // Up three sixteenths: 3/16 of a bag besides the full one.
    for (let i = 0; i < 3; i++) fireEvent.keyDown(part, { key: "ArrowUp" });
    expect(part.getAttribute("aria-valuetext")).toBe("about ¼ of a bag used");
    next();
    tap("No");
    next();
    expect(screen.getByText("Also used: about 1¼ bags Wood shavings.")).toBeTruthy();
    tap(/Save/);
    await screen.findByRole("heading", { name: "Saved" });
    expect(sent[0].supplies).toEqual([{ itemId: shavings.id, quantity: 1.1875 }]);
  });

  it("takes part of a bag alone, with no full bag", async () => {
    const shavings = {
      id: "d".repeat(24),
      name: "Wood shavings",
      unit: "bag",
      category: "litter",
      onHand: 4,
      logDaily: true,
    };
    renderSimple({ stock: [shavings] });
    pick();
    tap(/^Today/);
    tap(/^Yes, all fine/);
    feed(1);
    next();
    addMore();
    tap("No"); // No medicine.
    tap("Yes");
    for (let i = 0; i < 8; i++)
      fireEvent.keyDown(slider("How much of another bag of Wood shavings was used?"), { key: "ArrowUp" });
    next();
    tap("No");
    next();
    expect(screen.getByText("Also used: half a bag Wood shavings.")).toBeTruthy();
  });

  it("asks about medicine every time, and keeps the days birds can't be sold for meat", async () => {
    const amprolium = {
      id: "a".repeat(24),
      name: "Amprolium",
      unit: "sachet",
      category: "medication",
      onHand: 10,
      withdrawalDays: 5,
    };
    const vitamins = { id: "c".repeat(24), name: "Multivitamin", unit: "bag", category: "medication", onHand: 2 };
    renderSimple({ stock: [amprolium, vitamins, LOGGED] });
    pick();
    tap(/^Today/);
    tap(/^No, something happened/);
    tap("One more sick bird");
    tap("One more sick bird");
    next();
    feed(1);
    next();
    expect(heading("Did the birds get any medicine?")).toBeTruthy();
    expect(screen.getByText("2 fell sick. Drugs or vitamins, in the water, the feed or by hand.")).toBeTruthy();
    tap("Yes");
    // Yes, then nothing: say so.
    next();
    expect(screen.getByRole("alert").textContent).toBe("Tap + on the medicine given, or type its name.");
    tap("One more sachet");
    tap("One more sachet");
    // Vitamins in a bag: part of a bag, judged on the bag.
    for (let i = 0; i < 4; i++)
      fireEvent.keyDown(slider("How much of another bag of Multivitamin was used?"), { key: "ArrowUp" });
    fireEvent.change(screen.getByLabelText("Something not in the store?"), { target: { value: " Tylosin " } });
    // Amprolium keeps birds from sale for 5 days after today.
    expect(screen.getByRole("status").textContent).toBe("No birds sold for meat until after 12 Dec 2026.");
    next();
    tap("No");
    tap("No");
    next();
    expect(screen.getByText("Medicine: 2 sachets Amprolium, ¼ bag Multivitamin, Tylosin.")).toBeTruthy();
    expect(screen.getByText("No birds sold for meat until after 12 Dec 2026.")).toBeTruthy();
    tap(/Save/);
    await screen.findByRole("heading", { name: "Saved" });
    // On the health record (and off stock), not as "anything else used".
    expect(sent[0].vaccines).toEqual([
      { product: "Amprolium", kind: "medication", itemId: amprolium.id, quantity: 2 },
      { product: "Multivitamin", kind: "medication", itemId: vitamins.id, quantity: 0.25 },
      { product: "Tylosin", kind: "medication", itemId: null, quantity: 1 },
    ]);
    expect(sent[0].supplies).toEqual([]);
  });

  it("takes a medicine typed by name when the store has none, and changes its mind", () => {
    renderSimple({ stock: [] });
    pick();
    tap(/^Today/);
    tap(/^Yes, all fine/);
    feed(1);
    next();
    addMore();
    tap("Yes");
    expect(screen.getByLabelText("Which medicine?")).toBeTruthy();
    expect(screen.queryByRole("status")).toBeNull();
    tap("They didn't get any");
    // Nothing in the store is logged every day: what was used is counted there, not asked.
    expect(heading("Did you weigh any birds?")).toBeTruthy();
  });

  it("changes its mind about using something, and doesn't ask when everything is counted", () => {
    // Shavings and charcoal counted in the store: the log doesn't ask what else was used.
    renderSimple({
      stock: [
        { id: "d".repeat(24), name: "Wood shavings", unit: "bag", category: "litter", onHand: 4 },
        { id: "c".repeat(24), name: "Charcoal", unit: "bag", category: "fuel", onHand: 6, logDaily: false },
      ],
    });
    pick();
    tap(/^Today/);
    tap(/^Yes, all fine/);
    feed(1);
    next();
    addMore();
    tap("No"); // No medicine.
    expect(heading("Did you weigh any birds?")).toBeTruthy();
    cleanup();

    renderSimple({ stock: [LOGGED] });
    pick();
    tap(/^Today/);
    tap(/^Yes, all fine/);
    feed(1);
    next();
    addMore();
    tap("No"); // No medicine.
    tap("Yes");
    tap("One more sachet");
    tap("I didn't use anything");
    expect(heading("Did you weigh any birds?")).toBeTruthy();
  });

  it("takes an average weight when birds were weighed", async () => {
    renderSimple();
    pick();
    tap(/^Today/);
    tap(/^Yes, all fine/);
    feed(1);
    next();
    addMore();
    tap("No"); // No medicine.
    tap("No");
    tap("Yes");
    next();
    expect(screen.getByRole("alert").textContent).toBe("Type the average weight first.");
    fireEvent.change(screen.getByLabelText("Their average weight in kg"), { target: { value: "90" } });
    next();
    expect(screen.getByRole("alert").textContent).toMatch(/average weight/);
    // A European keyboard types a comma for the point: it's the same.
    fireEvent.change(screen.getByLabelText("Their average weight in kg"), { target: { value: "1,8kg" } });
    expect((screen.getByLabelText("Their average weight in kg") as HTMLInputElement).value).toBe("1.8");
    next();
    next();
    expect(screen.getByText("Average weight 1.8 kg.")).toBeTruthy();
    tap(/Save/);
    await screen.findByRole("heading", { name: "Saved" });
    expect(sent[0].avgWeightGrams).toBe(1800);
  });

  it("changes its mind about weighing", () => {
    renderSimple();
    pick();
    tap(/^Today/);
    tap(/^Yes, all fine/);
    feed(1);
    next();
    addMore();
    tap("No"); // No medicine.
    tap("No");
    tap("Yes");
    tap("I didn't weigh any");
    expect(heading("Anything else to say?")).toBeTruthy();
  });

  it("offers the days nobody logged: yesterday alone, or the run of them", async () => {
    const b = batch();
    // Logged up to two days ago: only yesterday is missing.
    renderSimple({ logged: [{ batchId: b.id, date: addDays(TODAY, -2), endDate: null }] });
    pick();
    tap(/^Yesterday/);
    expect(heading("Was everything normal yesterday?")).toBeTruthy();
    cleanup();

    // Last logged on Wednesday 2 Dec: Thursday to Sunday are missing.
    renderSimple({ logged: [{ batchId: b.id, date: "2026-12-02", endDate: null }] });
    pick();
    const gap = screen.getByRole("button", { name: /^Days not logged yet/ });
    expect(gap.textContent).toContain("3 Dec to 6 Dec, 4 days");
    tap(/^Days not logged yet/);
    expect(heading("Was everything normal on those days?")).toBeTruthy();
    tap(/^Yes, all fine/);
    feed(1);
    next();
    noExtras();
    expect(screen.getByText("B-2026-07 (House by the gate), the days not logged, 3 Dec to 6 Dec")).toBeTruthy();
    tap(/Save/);
    await screen.findByRole("heading", { name: "Saved" });
    expect(sent[0]).toMatchObject({ date: "2026-12-03", endDate: "2026-12-06" });
  });

  it("doesn't offer missing days that are just last week, and caps a long gap at a month", () => {
    const b = batch();
    // Last logged on Sunday 29 Nov: the gap is exactly last week, already offered.
    renderSimple({ logged: [{ batchId: b.id, date: "2026-11-29", endDate: null }] });
    pick();
    expect(screen.queryByRole("button", { name: /^Days not logged yet/ })).toBeNull();
    cleanup();
    // Never logged, placed 40 days ago: the last 31 days.
    renderSimple({ logged: [] });
    pick();
    expect(screen.getByRole("button", { name: /^Days not logged yet/ }).textContent).toContain("31 days");
  });

  it("has nothing to ask with no batches growing", () => {
    renderSimple({ batches: [] });
    expect(screen.getByText("No birds to log")).toBeTruthy();
  });
});

describe("the daily log screen", () => {
  // The form needs only the batches; the rest fills in as it arrives (17.4).
  const props = { batches: [batch()], today: TODAY };

  it("opens everyone on the simple log, with no switch to remember", () => {
    for (const role of ["staff", "owner"] as const) {
      wrap(<LogScreens {...props} />, role);
      expect(heading("Which days are you logging?")).toBeTruthy();
      expect(screen.queryByRole("button", { name: /Use the (simple|detailed) log/ })).toBeNull();
      cleanup();
    }
  });

  it("opens the full form to change a day or add detail, and goes back", () => {
    wrap(<LogScreens {...props} />);
    tap(/Change a day, or log more detail/);
    expect(screen.getByRole("radio", { name: "A day" })).toBeTruthy();
    tap(/Back to the daily log/);
    expect(heading("Which days are you logging?")).toBeTruthy();
    cleanup();
    // Not remembered: the next visit opens on the simple log again.
    wrap(<LogScreens {...props} />);
    expect(heading("Which days are you logging?")).toBeTruthy();
  });

  it("can be filled in while the health record and stock are still on their way", async () => {
    const never = new Promise<never>(() => {});
    wrap(<LogScreens {...props} later={{ logs: never, health: never, stock: never }} />);
    expect(heading("Which days are you logging?")).toBeTruthy();
    pick();
    expect(screen.queryByText("Today is already logged.")).toBeNull();
  });

  it("fills in what's logged already once it arrives", async () => {
    let settle!: (v: {
      recent: never[];
      marks: never[];
      logged: { batchId: string; date: string; endDate: null }[];
    }) => void;
    const logs = new Promise<Parameters<typeof settle>[0]>((resolve) => (settle = resolve));
    wrap(<LogScreens {...props} later={{ logs, health: [], stock: { feeds: [], stock: [] } }} />);
    await act(async () =>
      settle({ recent: [], marks: [], logged: [{ batchId: batch().id, date: TODAY, endDate: null }] }),
    );
    pick();
    expect(screen.getByText("Today is already logged.")).toBeTruthy();
  });
});
