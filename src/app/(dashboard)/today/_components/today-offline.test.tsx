// @vitest-environment jsdom
import * as React from "react";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { FarmOnPhone, NeedsOnPhone } from "./today-on-phone";
import { LowStockOnPhone, PickupOnPhone } from "../../_components/overview-on-phone";
import { Checklist } from "@/components/onboarding/checklist";
import type { BatchView } from "@/lib/batches/service";
import type { ItemView } from "@/lib/inventory/items";
import { enqueue, setOutboxOwner } from "@/lib/offline/outbox";
import { keepSnapshot } from "@/lib/offline/snapshots";
import type { Need, TodayFarm } from "@/lib/today/service";
import { WorkspaceProvider } from "@/lib/workspace";
import { newPhone } from "@/test/outbox";

/*
 * Today and the Overview on a phone with no signal (18.2): drawn from what this phone last saw,
 * with "As of"; a log done offline ticks its row "On this phone"; low stock and pick-ups count what's
 * waiting; the getting-started card ticks only from what the server has.
 */
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/today",
}));

const ADA = { accountId: "acc-ada", businessId: "biz-1", farmId: "farm-1" };
const DAY = "2026-12-27";
const setOnline = (on: boolean) => {
  Object.defineProperty(navigator, "onLine", { configurable: true, get: () => on });
  window.dispatchEvent(new Event(on ? "online" : "offline"));
};
const wrap = (node: React.ReactNode) =>
  render(
    <WorkspaceProvider me={{ id: "u", name: "Ada", email: "a@f.ng", role: "owner" }} batches={[]}>
      {node}
    </WorkspaceProvider>,
  );
const NEEDS: Need[] = [
  {
    key: "log",
    text: "Today's log isn't in yet",
    href: "/log",
    onPhone: { url: "/api/logs", date: DAY, batchIds: ["b2"] },
  },
  { key: "overdue", text: "1 invoice overdue", href: "/invoices" },
];
const FARM: TodayFarm = {
  birds: { alive: 1940, diedToday: 3 },
  logged: { farms: 1, done: 0, missing: ["Fowlex Farms"] },
  eggs: null,
} as TodayFarm;
const morning = () => {
  const d = new Date();
  d.setHours(9, 14, 0, 0);
  return d.toISOString();
};

beforeEach(() => {
  newPhone();
  setOnline(true);
  setOutboxOwner(ADA);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Today with no signal", () => {
  it("opens from what this phone last saw, saying when, once", async () => {
    await keepSnapshot({ farm: "farm-1", part: "today.needs" }, NEEDS, { takenAt: morning() });
    await keepSnapshot({ farm: "farm-1", part: "today.farm" }, FARM, { takenAt: morning() });
    setOnline(false);
    wrap(
      <>
        <NeedsOnPhone farm="farm-1" at="" needs={undefined as never} />
        <FarmOnPhone farm="farm-1" at="" data={undefined as never} />
      </>,
    );
    expect(await screen.findByText("Today's log isn't in yet")).toBeTruthy();
    expect(await screen.findByText("1,940")).toBeTruthy();
    expect(screen.getAllByText("As of 09:14")).toHaveLength(1);
  });

  it("ticks the farm's day logged on this phone at once, until it sends", async () => {
    setOnline(false);
    wrap(<NeedsOnPhone farm="farm-1" at={new Date().toISOString()} needs={NEEDS} />);
    expect(screen.getByText("Today's log isn't in yet")).toBeTruthy();
    act(() =>
      enqueue({
        requestId: "log-0001-abcd",
        url: "/api/logs/day",
        body: { date: DAY, batches: [] },
        label: "The farm's day, 27 Dec",
        savedAt: new Date().toISOString(),
      }),
    );
    expect(await screen.findByText("Logged on this phone. It sends by itself when you're online.")).toBeTruthy();
    expect(screen.queryByText("Today's log isn't in yet")).toBeNull();
    // What isn't done on the phone stays as it was.
    expect(screen.getByText("1 invoice overdue")).toBeTruthy();
  });
});

describe("the Overview with no signal", () => {
  const item = { id: "i1", name: "Starter feed", unit: "bag", onHand: 6, reorderLevel: 10, low: true } as ItemView;
  const booked = {
    id: "b9",
    code: "B-2026-09",
    houseName: "House 3",
    placed: 500,
    bookedChicks: 500,
    supplierName: "Zartech",
    placedOn: DAY,
  } as BatchView;

  it("counts what's used on this phone off low stock, as about", async () => {
    wrap(<LowStockOnPhone farm="farm-1" at={new Date().toISOString()} items={[item]} />);
    expect(screen.getByText("6 bags left")).toBeTruthy();
    act(() =>
      enqueue({
        requestId: "use-0001-abcd",
        url: "/api/inventory/movements",
        body: { itemId: "i1", type: "usage", quantity: 2 },
        label: "2 bags of Starter feed used",
        savedAt: new Date().toISOString(),
      }),
    );
    expect(await screen.findByText("about 4 bags left")).toBeTruthy();
  });

  it("marks chicks picked up on this phone", async () => {
    wrap(<PickupOnPhone farm="farm-1" at={new Date().toISOString()} batches={[booked]} today={DAY} />);
    expect(screen.getByText("Today")).toBeTruthy();
    act(() =>
      enqueue({
        requestId: "pick-0001-abcd",
        url: "/api/batches/b9/pickup",
        body: { count: 500 },
        label: "500 chicks picked up",
        savedAt: new Date().toISOString(),
      }),
    );
    expect(await screen.findByText("Picked up, on this phone")).toBeTruthy();
  });

  it("draws the cards from what this phone last saw", async () => {
    await keepSnapshot({ farm: "farm-1", part: "overview.low-stock" }, [item], { takenAt: morning() });
    setOnline(false);
    wrap(<LowStockOnPhone farm="farm-1" at="" items={undefined as never} />);
    expect(await screen.findByText("Starter feed")).toBeTruthy();
  });

  it("ticks getting started only from what the server has, never from what's on the phone", async () => {
    const data = {
      done: 1,
      total: 2,
      items: [
        { key: "batch", title: "Book your first batch", detail: "", href: "/batches", done: true },
        { key: "log", title: "Log a day", detail: "A minute a day.", href: "/log", done: false },
      ],
    };
    enqueue({
      requestId: "log-0002-abcd",
      url: "/api/logs",
      body: { batchId: "b2", date: DAY },
      label: "B-2026-07, 27 Dec",
      savedAt: new Date().toISOString(),
    });
    wrap(<Checklist data={data as never} />);
    await waitFor(() => expect(screen.getAllByText("Log a day").length).toBeGreaterThan(0));
    expect(screen.getByRole("progressbar").getAttribute("aria-valuenow")).toBe("1");
    expect(screen.getByText(/^1 of 2 done\. Next: log a day\.$/)).toBeTruthy();
  });
});
