// @vitest-environment jsdom
import * as React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { HealthFlow, type StockChoice } from "./health-flow";
import type { Dose } from "@/lib/health/rules";
import type { HealthView } from "@/lib/health/service";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh, push: vi.fn() }) }));

afterEach(cleanup);
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true;
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.open = false;
};

const TODAY = "2026-12-15";
/** The code as a big question shows it, kept on one line. */
const CODE = "B\u20112026\u201105";
const batch = { id: "b".repeat(24), code: "B-2026-05", houseName: "House 1", placedOn: "2026-12-01" };
const IBD = "i".repeat(24);
const TYLOSIN = "t".repeat(24);
const stock: StockChoice[] = [
  { id: IBD, name: "IBD vaccine", unit: "vial", category: "vaccine", onHand: 3, withdrawalDays: null },
  { id: TYLOSIN, name: "Tylosin", unit: "bottle", category: "medication", onHand: 4, withdrawalDays: 5 },
  { id: "v".repeat(24), name: "Vitamin C", unit: "sachet", category: "medication", onHand: 9, withdrawalDays: null },
];
const gumboro: Dose = {
  key: "ibd-1",
  day: 14,
  vaccine: "Gumboro (IBD)",
  disease: "Gumboro",
  route: "Drinking water",
  state: "due",
  dueOn: TODAY,
  givenOn: null,
};
const plan: Dose[] = [
  {
    ...gumboro,
    key: "nd-1",
    day: 7,
    vaccine: "Newcastle (Lasota or B1)",
    disease: "Newcastle disease",
    route: "Eye drop",
    state: "given",
    dueOn: "2026-12-08",
    givenOn: "2026-12-08",
  },
  gumboro,
  { ...gumboro, key: "nd-2", day: 21, vaccine: "Newcastle Lasota booster", state: "upcoming", dueOn: "2026-12-22" },
];
const earlier = {
  id: "e".repeat(24),
  version: 0,
  batchId: batch.id,
  date: "2026-12-08",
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

let sent: { url: string; body: Record<string, unknown> }[] = [];
let refuse: string | null = null;
beforeEach(() => {
  sent = [];
  refuse = null;
  refresh.mockClear();
  window.localStorage.clear();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      // The help link asks which guides there are, once a session.
      if (url.startsWith("/api/help")) return new Response(JSON.stringify({}), { status: 200 });
      const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
      sent.push({ url, body });
      if (refuse)
        return new Response(JSON.stringify({ error: { code: "already_given", message: refuse } }), { status: 409 });
      return new Response(JSON.stringify({ id: "h".repeat(24), ...body }), { status: 201 });
    }),
  );
});
afterEach(() => vi.unstubAllGlobals());

const tap = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const heading = (name: string | RegExp) => screen.getByRole("heading", { name });
const show = (over: Partial<React.ComponentProps<typeof HealthFlow>> = {}) => {
  const onClose = vi.fn();
  render(
    <HealthFlow batch={batch} plan={plan} events={[earlier]} stock={stock} today={TODAY} onClose={onClose} {...over} />,
  );
  return { onClose };
};

describe("recording a vaccine due from the programme", () => {
  it("takes two taps, with the plan's method and the store's vaccine, and asks nothing the plan knows", async () => {
    show({ dose: gumboro });
    expect(heading(`Gumboro (IBD) vaccine for ${CODE} is due today. Given?`)).toBeTruthy();
    expect(screen.getByText("Step 1")).toBeTruthy();
    tap(/^Yes, today/); // 1
    expect(heading("Is this right?")).toBeTruthy();
    expect(screen.getByText("Step 2 of 2")).toBeTruthy();
    expect(document.querySelector("[data-confirm]")?.textContent).toBe(
      "Gumboro (IBD) vaccine given to B-2026-05 today, in drinking water, by Musa. 1 vial of IBD vaccine comes out of the store.",
    );
    tap(/^Save/); // 2
    await screen.findByRole("heading", { name: "Saved" });
    expect(sent).toHaveLength(1);
    expect(sent[0].url).toBe("/api/health");
    expect(sent[0].body).toMatchObject({
      batchId: batch.id,
      date: TODAY,
      kind: "vaccination",
      scheduleKey: "ibd-1",
      product: "Gumboro (IBD) vaccine",
      route: "Drinking water",
      dose: "1 vial",
      givenBy: "Musa",
      itemId: IBD,
      quantity: 1,
      costKobo: 0,
    });
    expect(typeof sent[0].body.requestId).toBe("string");
    expect(refresh).toHaveBeenCalled();
  });

  it("given on another day asks the day, starting at the day it was due; Not yet closes", async () => {
    const overdue = { ...gumboro, state: "overdue" as const, dueOn: "2026-12-11" };
    show({ dose: overdue });
    expect(heading(/was due on 11 Dec\. Given\?/)).toBeTruthy();
    tap(/^Yes, on another day/);
    expect(heading("When was it given?")).toBeTruthy();
    expect(screen.getByRole("button", { name: /The day it was due/ }).getAttribute("aria-pressed")).toBe("true");
    tap(/^Next/);
    expect(document.querySelector("[data-confirm]")?.textContent).toContain("on 11 Dec");
    // Back keeps the answer.
    tap("Back");
    expect(screen.getByRole("button", { name: /The day it was due/ }).getAttribute("aria-pressed")).toBe("true");
    tap("Back");
    tap(/^Not yet/);
    expect(sent).toHaveLength(0);
  });

  it("says plainly when the dose is already recorded", async () => {
    refuse = "That dose is already recorded for this batch.";
    show({ dose: gumboro });
    tap(/^Yes, today/);
    tap(/^Save/);
    expect((await screen.findByRole("alert")).textContent).toBe("That dose is already recorded for this batch.");
  });

  it("from Add: what was given, then which dose", () => {
    show();
    expect(heading(`What was given to ${CODE}?`)).toBeTruthy();
    tap(/^A vaccine/);
    expect(heading("Which vaccine?")).toBeTruthy();
    expect(screen.getByRole("button", { name: /^Gumboro \(IBD\)/ }).textContent).toContain("Day 14 · due today");
    expect(screen.getByRole("button", { name: /^Newcastle Lasota booster/ }).textContent).toContain(
      "Day 21 · not due until 22 Dec",
    );
    // Given doses aren't offered again.
    expect(screen.queryByRole("button", { name: /^Newcastle \(Lasota or B1\)/ })).toBeNull();
    tap(/^Gumboro \(IBD\)/);
    expect(heading(`Gumboro (IBD) vaccine for ${CODE} is due today. Given?`)).toBeTruthy();
  });
});

describe("recording medicine", () => {
  it("which one, how much, then the day meat can go from the item's withdrawal days", async () => {
    show();
    tap(/^Medicine/);
    expect(heading("Which medicine?")).toBeTruthy();
    // Vaccines aren't offered as medicine.
    expect(screen.queryByRole("button", { name: /^IBD vaccine/ })).toBeNull();
    tap(/^Tylosin/);
    expect(heading("How much Tylosin was given?")).toBeTruthy();
    expect(screen.getByText("Step 3 of 4")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /More|Increase|\+/i }));
    tap(/^Next/);
    const confirm = document.querySelector("[data-confirm]")?.textContent ?? "";
    expect(confirm).toContain(
      "Tylosin given to B-2026-05 today, in drinking water, by Musa. 2 bottles of Tylosin come out of the store.",
    );
    expect(confirm).toContain("No birds sold for meat for 5 days: they can go for meat from 21 Dec.");
    tap(/^Save/);
    await screen.findByRole("heading", { name: "Saved" });
    expect(sent[0].body).toMatchObject({
      kind: "medication",
      itemId: TYLOSIN,
      quantity: 2,
      withdrawalDays: 5,
      costKobo: 0,
    });
  });

  it("asks the withdrawal days when the item doesn't say", async () => {
    show();
    tap(/^Medicine/);
    tap(/^Vitamin C/);
    tap(/^Next/);
    expect(heading("How many days before these birds can be sold for meat?")).toBeTruthy();
    expect(screen.getByText("They can go for meat at any time.")).toBeTruthy();
    tap(/^Next/);
    tap(/^Save/);
    await screen.findByRole("heading", { name: "Saved" });
    expect(sent[0].body).toMatchObject({ itemId: "v".repeat(24), withdrawalDays: 0 });
  });

  it("not in the store: its name, what it cost, paid or owed, booked as the batch's expense", async () => {
    show();
    tap(/^Medicine/);
    tap(/^Not in the store/);
    tap(/^Next/);
    expect(screen.getByRole("alert").textContent).toBe("Type the drug's name.");
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Amprolium" } });
    tap(/^Next/);
    expect(heading("What did Amprolium cost?")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Cost in all"), { target: { value: "6000" } });
    tap(/^Next/);
    expect(heading("Is it paid?")).toBeTruthy();
    tap(/^Still owed/);
    tap(/^Next/); // 0 withdrawal days
    expect(document.querySelector("[data-confirm]")?.textContent).toBe(
      "Amprolium given to B-2026-05 today, in drinking water, by Musa. It cost ₦6,000, still owed.",
    );
    tap(/^Save/);
    await screen.findByRole("heading", { name: "Saved" });
    expect(sent[0].body).toMatchObject({ product: "Amprolium", itemId: null, costKobo: 600_000, paidBy: "later" });
  });
});

describe("a vet visit", () => {
  it("asks the cost and a note, and books what it cost", async () => {
    show();
    tap(/^The vet came/);
    expect(heading("What did the vet charge?")).toBeTruthy();
    expect(screen.getByText("Step 2")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Cost in all"), { target: { value: "15000" } });
    tap(/^Next/);
    tap(/^Paid in cash/);
    expect(heading("What did the vet find or do?")).toBeTruthy();
    tap(/^Next/);
    expect(screen.getByRole("alert").textContent).toBe("Say what the vet found or did.");
    fireEvent.change(screen.getByLabelText("What the vet said"), { target: { value: "Coccidiosis in house 1." } });
    tap(/^Next/);
    expect(document.querySelector("[data-confirm]")?.textContent).toBe(
      "The vet saw B-2026-05 today and said: “Coccidiosis in house 1.” It cost ₦15,000, paid in cash.",
    );
    tap(/^Save/);
    await screen.findByRole("heading", { name: "Saved" });
    expect(sent[0].body).toMatchObject({
      kind: "vet-visit",
      costKobo: 1_500_000,
      paidBy: "cash",
      notes: "Coccidiosis in house 1.",
    });
    expect(window.localStorage.getItem("fowlex.spend.method")).toBe("cash");
  });

  it("with no signal, keeps it on the phone to send later", async () => {
    vi.stubGlobal("navigator", { ...navigator, onLine: false });
    show({ dose: gumboro });
    tap(/^Yes, today/);
    tap(/^Save/);
    await screen.findByRole("heading", { name: "Saved on this phone" });
    expect(sent).toHaveLength(0);
    expect(refresh).not.toHaveBeenCalled();
    expect(window.localStorage.getItem("fowlex_outbox")).toContain("Gumboro (IBD) vaccine for B-2026-05");
  });
});
