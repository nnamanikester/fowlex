// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { FarmDay } from ".";
import { type DayBatch } from "./plan";
import { FlowHostContext } from "@/components/flow/frame";
import { setOutboxOwner } from "@/lib/offline/outbox";
import { newPhone } from "@/test/outbox";

/*
 * "Anything from the store today?" (20.5): what finished, never per batch; buying more inside the
 * log; and No in one tap.
 */
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => "/log",
}));

const TODAY = "2026-12-07";
const id = (n: number) => String(n).padStart(24, "0");
const batchOf = (n: number): DayBatch => ({
  id: id(n),
  code: `B-0${n}`,
  houseName: `House ${n}`,
  liveBirds: 1000,
  liveCocks: 0,
  type: "broiler",
  breeder: false,
  placedOn: "2026-11-20",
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
const toTheStore = () => {
  tap(/^Yes, all fine/);
  tap(/^No$/); // No medicine.
  expect(heading("Anything from the store today?")).toBeTruthy();
};

describe("the store on the farm's day", () => {
  it("two bags of starter feed finished: feed first, how many, never per batch", async () => {
    render(<FarmDay batches={BATCHES} today={TODAY} saved={null} store={STORE} />);
    toTheStore();
    tap(/^A bag finished/);
    expect(heading("What finished?")).toBeTruthy();
    expect(screen.getAllByRole("button")[0].textContent).toContain("Starter feed");
    tap(/^Starter feed/);
    expect(heading("How many bags of Starter feed finished?")).toBeTruthy();
    // Not a batch in sight: it's the farm's.
    expect(screen.queryByText(/B-0/)).toBeNull();
    tap("2");
    tap(/^Next/);
    tap(/^Yes, something else/);
    tap(/^Charcoal/);
    tap(/^Next/);
    tap(/^No, that's all/);
    expect(sentence()).toBe("All 3 batches fine. 2 bags of Starter feed finished. 1 bag of Charcoal finished.");
    tap(/Save/);
    await screen.findByRole("heading", { name: "Saved" });
    expect(posted[0]).toMatchObject({
      finished: [
        { itemId: STORE[1].id, quantity: 2 },
        { itemId: STORE[0].id, quantity: 1 },
      ],
    });
  });

  it("we bought more: the buy flow opens over the log, then back to the question", async () => {
    const open = vi.fn();
    render(
      <FlowHostContext.Provider value={{ flows: { expense: {} as never }, open, added: vi.fn() }}>
        <FarmDay batches={BATCHES} today={TODAY} saved={null} store={STORE} />
      </FlowHostContext.Provider>,
    );
    toTheStore();
    tap(/^We bought more/);
    expect(open).toHaveBeenCalledWith(
      "expense",
      expect.objectContaining({ prefill: { defaults: { kind: "stock", date: TODAY } } }),
    );
    act(() => open.mock.calls[0][1].onDone({ description: "10 bags of Starter feed" }));
    expect(screen.getByText("Bought 10 bags of starter feed. Anything finish?")).toBeTruthy();
    tap(/^Nothing finished/);
    expect(sentence()).toBe("All 3 batches fine. Bought 10 bags of starter feed.");
    tap(/Save/);
    await screen.findByRole("heading", { name: "Saved" });
    expect(posted[0]).toMatchObject({ finished: [] });
  });

  it("No is one tap, and Back keeps what finished", () => {
    render(<FarmDay batches={BATCHES} today={TODAY} saved={null} store={STORE} />);
    toTheStore();
    tap(/^A bag finished/);
    tap(/^Starter feed/);
    tap("Back");
    expect(screen.getByRole("button", { name: /^Starter feed/ }).getAttribute("aria-pressed")).toBe("true");
    tap("Back");
    expect(screen.getByRole("button", { name: /^A bag finished/ }).getAttribute("aria-pressed")).toBe("true");
    tap(/^No$/);
    expect(sentence()).toBe("All 3 batches fine.");
  });
});
