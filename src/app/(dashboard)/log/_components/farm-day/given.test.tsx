// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { FarmDay } from ".";
import { type DayBatch } from "./plan";
import { FlowHostContext } from "@/components/flow/frame";
import { sendOrKeep, setOutboxOwner } from "@/lib/offline/outbox";
import { keptFor, newPhone } from "@/test/outbox";

/*
 * Medicine and vaccines (20.3), then eggs (20.4), on the farm's day: what was given, the batches
 * that got it (those due today ticked already), how much; and each laying batch's eggs.
 */
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => "/log",
}));

const TODAY = "2026-12-07";
const ADA = { accountId: "acc-ada", businessId: "biz-1", farmId: "farm-1" };
const id = (n: number) => String(n).padStart(24, "0");
const batchOf = (n: number, over: Partial<DayBatch> = {}): DayBatch => ({
  id: id(n),
  code: `B-0${n}`,
  houseName: `House ${n}`,
  liveBirds: 1000,
  liveCocks: 0,
  type: "broiler",
  breeder: false,
  placedOn: "2026-11-20",
  ...over,
});
const SIX = Array.from({ length: 6 }, (_, i) => batchOf(i + 1));
const GUMBORO = { id: "g".repeat(24), name: "Gumboro vaccine", unit: "vial", category: "vaccine", withdrawalDays: 0 };
const AMPROLIUM = { id: "a".repeat(24), name: "Amprolium", unit: "sachet", category: "medication", withdrawalDays: 7 };
const DUE = [5, 6].map((n) => ({ batchId: id(n), key: "ibd-1", vaccine: "Gumboro (IBD)", disease: "Gumboro" }));

let posted: Record<string, unknown>[] = [];
beforeEach(() => {
  window.scrollTo = vi.fn() as never;
  newPhone();
  posted = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: string, init: RequestInit = {}) => {
      if (navigator.onLine === false) throw new TypeError("Failed to fetch");
      posted.push(JSON.parse(String(init.body)));
      return Response.json(
        { id: "d".repeat(24), version: 0, date: TODAY, answers: {}, logs: [], kept: [] },
        { status: 201 },
      );
    }),
  );
  Object.defineProperty(navigator, "onLine", { configurable: true, get: () => true });
  setOutboxOwner(ADA);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const tap = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const heading = (name: string | RegExp) => screen.getByRole("heading", { name });
const sentence = () => document.querySelector("[data-confirm]")?.textContent;
const pressed = (name: RegExp) => screen.getByRole("button", { name }).getAttribute("aria-pressed");

describe("medicine and vaccines on the farm's day", () => {
  it("Gumboro to B-05 and B-06 (due today, so ticked already), then Amprolium to B-02, 2 sachets", async () => {
    render(<FarmDay batches={SIX} today={TODAY} saved={null} medicines={[AMPROLIUM, GUMBORO]} due={DUE} />);
    tap(/^Yes, all fine/);
    expect(heading("Did any birds get medicine or a vaccine today?")).toBeTruthy();
    expect(screen.getByText("Gumboro (IBD) is due in B-05 and B-06.")).toBeTruthy();
    tap(/^Yes/);
    expect(heading("What was given?")).toBeTruthy();
    // What's due comes first.
    expect(screen.getAllByRole("button")[0].textContent).toContain("Due today in B-05 and B-06");
    tap(/^Gumboro vaccine/);
    expect(heading("Which batches got Gumboro vaccine?")).toBeTruthy();
    expect(pressed(/^B-05/)).toBe("true");
    expect(pressed(/^B-06/)).toBe("true");
    expect(pressed(/^B-04/)).toBe("false");
    expect(screen.getByRole("button", { name: /^B-05/ }).textContent).toContain("Due today");
    tap(/^Next/);
    expect(heading("How much did each batch get?")).toBeTruthy();
    tap(/^Next/);
    expect(heading("Anything else given?")).toBeTruthy();
    tap(/^Yes, something else/);
    tap(/^Amprolium/);
    // Nothing due for it: nothing ticked, and it says so.
    tap(/^Next/);
    expect(screen.getByText("Tick the batches that got Amprolium.")).toBeTruthy();
    tap(/^B-02/);
    tap(/^Next/);
    expect(heading("How much Amprolium was used?")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Used"), { target: { value: "2" } });
    tap(/^Next/);
    tap(/^No, that's all/);
    tap(/^No$/); // Nothing from the store.
    expect(sentence()).toBe("All 6 batches fine. Gumboro vaccine to B-05 and B-06. Amprolium to B-02, 2 sachets each.");
    tap(/Save/);
    await screen.findByRole("heading", { name: "Saved" });
    expect(posted[0]).toMatchObject({
      medicine: [
        { itemId: GUMBORO.id, batchIds: [id(5), id(6)], quantity: 1 },
        { itemId: AMPROLIUM.id, batchIds: [id(2)], quantity: 2 },
      ],
    });
  });

  it("an item added in the log with no signal: the day waits for it and is sent after it", async () => {
    const open = vi.fn();
    Object.defineProperty(navigator, "onLine", { configurable: true, get: () => false });
    // The item, as the add flow keeps it on this phone.
    await sendOrKeep("/api/inventory/items", { name: "Tylosin" }, { requestId: "add-item-0001", label: "Tylosin" });
    render(
      <FlowHostContext.Provider value={{ flows: { item: {} as never }, open, added: vi.fn() }}>
        <FarmDay batches={[batchOf(1)]} today={TODAY} saved={null} medicines={[]} due={[]} />
      </FlowHostContext.Provider>,
    );
    tap(/^Yes, all fine/);
    tap(/^Yes/);
    tap(/^Something not in the store/);
    expect(open).toHaveBeenCalledWith("item", expect.objectContaining({ prefill: { category: "medication" } }));
    // The new item comes back, still on this phone.
    const onDone = open.mock.calls[0][1].onDone;
    const item = {
      id: "n".repeat(24),
      name: "Tylosin",
      unit: "sachet",
      category: "medication",
      queued: "add-item-0001",
    };
    await import("@testing-library/react").then(({ act }) => act(() => onDone(item)));
    // One batch: it's ticked.
    expect(pressed(/^B-01/)).toBe("true");
    tap(/^Next/);
    tap(/^Next/);
    tap(/^No, that's all/);
    tap(/^No$/); // Nothing from the store.
    tap(/Save/);
    await screen.findByRole("heading", { name: "Saved on this phone" });
    const [, kept] = (await keptFor(ADA)).queued;
    expect(kept.after).toEqual([{ requestId: "add-item-0001", field: "medicine.0.itemId" }]);
  });
});

describe("eggs on the farm's day", () => {
  it("a farm with no layers is never asked; two laying batches are each asked", async () => {
    const { unmount } = render(<FarmDay batches={SIX} today={TODAY} saved={null} />);
    tap(/^Yes, all fine/);
    tap(/^No$/);
    tap(/^No$/); // Nothing from the store.
    expect(heading("Is this right?")).toBeTruthy();
    unmount();

    const layers = [batchOf(3, { type: "layer" }), batchOf(7, { type: "layer" }), batchOf(8)];
    render(<FarmDay batches={layers} today={TODAY} saved={null} />);
    tap(/^Yes, all fine/);
    tap(/^No$/);
    expect(heading("How many eggs from B-03?")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Full trays"), { target: { value: "40" } });
    fireEvent.change(screen.getByLabelText("Loose eggs"), { target: { value: "10" } });
    fireEvent.change(screen.getByLabelText("How many cracked?"), { target: { value: "5" } });
    tap(/^Next/);
    expect(heading("How many eggs from B-07?")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("How many cracked?"), { target: { value: "1" } });
    tap(/^Next/);
    expect(screen.getByText("Cracked eggs can't be more than those collected.")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Full trays"), { target: { value: "2" } });
    tap(/^Next/);
    tap(/^No$/); // Nothing from the store.
    expect(sentence()).toBe(
      "All 3 batches fine. 40 trays and 10 eggs collected from B-03, 5 cracked. 2 trays collected from B-07, 1 cracked.",
    );
    tap(/Save/);
    await screen.findByRole("heading", { name: "Saved" });
    expect(posted[0]).toMatchObject({
      batches: [
        { batchId: id(3), deaths: 0, eggs: { collected: 1210, cracked: 5 } },
        { batchId: id(7), eggs: { collected: 60, cracked: 1 } },
      ],
    });
  });

  it("one laying batch is asked for the eggs, plainly", () => {
    render(<FarmDay batches={[batchOf(3, { type: "layer" })]} today={TODAY} saved={null} />);
    tap(/^Yes, all fine/);
    tap(/^No$/);
    expect(heading("How many eggs were collected?")).toBeTruthy();
  });
});
