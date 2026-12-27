// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { FarmDay } from ".";
import { type DayBatch } from "./plan";
import { setOutboxOwner } from "@/lib/offline/outbox";
import { newPhone } from "@/test/outbox";

/* Weighing (20.6): only on a broiler batch's weigh day (each week of age), with Skip. */
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => "/log",
}));

const TODAY = "2026-12-07";
const id = (n: number) => String(n).padStart(24, "0");
const batchOf = (n: number, placedOn = "2026-11-20", type: "broiler" | "layer" = "broiler"): DayBatch => ({
  id: id(n),
  code: `B-0${n}`,
  houseName: `House ${n}`,
  liveBirds: 1000,
  liveCocks: 0,
  type,
  breeder: false,
  placedOn,
});
const BATCHES = [1, 2, 3].map(batchOf);
const STORE = [
  { id: "c".repeat(24), name: "Charcoal", unit: "bag", category: "fuel" },
  { id: "s".repeat(24), name: "Starter feed", unit: "bag", category: "feed" },
];

let posted: Record<string, unknown>[] = [];
beforeEach(() => {
  window.scrollTo = vi.fn() as never;
  newPhone();
  posted = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: string, init: RequestInit = {}) => {
      posted.push(JSON.parse(String(init.body)));
      return Response.json(
        { id: "d".repeat(24), version: 0, date: TODAY, answers: {}, logs: [], kept: [] },
        { status: 201 },
      );
    }),
  );
  Object.defineProperty(navigator, "onLine", { configurable: true, get: () => true });
  setOutboxOwner({ accountId: "acc-ada", businessId: "biz-1", farmId: "farm-1" });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const tap = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const heading = (name: string | RegExp) => screen.getByRole("heading", { name });
const sentence = () => document.querySelector("[data-confirm]")?.textContent;
const toTheWeighing = () => {
  tap(/^Yes, all fine/);
  tap(/^No$/); // No medicine.
  tap(/^No$/); // Nothing from the store.
};

describe("weighing on the farm's day", () => {
  it("asks only the broiler batches on their weigh day; Skip goes on; a weight is said and sent", async () => {
    // On 7 Dec: B-01 is 21 days old (week 3), B-02 17 days, B-03 a layer flock 21 days.
    const batches = [batchOf(1, "2026-11-16"), batchOf(2), batchOf(3, "2026-11-16", "layer")];
    render(<FarmDay batches={batches} today={TODAY} saved={null} />);
    tap(/^Yes, all fine/);
    tap(/^No$/); // No medicine.
    tap(/^Next/); // The layer flock's eggs: none today.
    tap(/^No$/); // Nothing from the store.
    expect(heading("Weigh a few birds from B-01?")).toBeTruthy();
    expect(screen.getByText("Week 3: weigh five or ten, and type their average.")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Average weight, in kg"), { target: { value: "9" } });
    tap(/^Next/);
    expect(screen.getByText("Type the average weight in kg (0.02 to 8), or Skip.")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Average weight, in kg"), { target: { value: "0.85" } });
    tap(/^Next/);
    expect(sentence()).toBe("All 3 batches fine. 0 eggs collected. B-01 weighed 0.85 kg on average.");
    tap(/Save/);
    await screen.findByRole("heading", { name: "Saved" });
    expect(posted[0]).toMatchObject({ batches: [{ batchId: id(1), avgWeightGrams: 850 }, { batchId: id(3) }] });
  });

  it("Skip says nothing, and a day that isn't a weigh day never asks", () => {
    const { unmount } = render(<FarmDay batches={[batchOf(1, "2026-11-16")]} today={TODAY} saved={null} />);
    toTheWeighing();
    tap("Skip");
    expect(sentence()).toBe("B-01 is fine.");
    unmount();
    render(<FarmDay batches={[batchOf(2)]} today={TODAY} saved={null} />);
    toTheWeighing();
    expect(heading("Is this right?")).toBeTruthy();
  });
});
