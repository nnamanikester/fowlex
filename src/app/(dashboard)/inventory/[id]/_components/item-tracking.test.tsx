// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ItemDetail } from "./item-detail";
import type { ItemView } from "@/lib/inventory/items";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh, push: vi.fn(), replace: vi.fn() }) }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const ITEM: ItemView = {
  id: "i1",
  name: "Starter feed",
  category: "feed",
  unit: "bag",
  unitKg: 25,
  reorderLevel: null,
  notes: "",
  version: 0,
  archived: false,
  low: false,
  onHand: 30,
  valueKobo: 0,
  avgCostKobo: null,
  shortSince: null,
};

const show = (item: Partial<ItemView> = {}, canWrite = true) =>
  render(
    <ItemDetail
      item={{ ...ITEM, ...item }}
      movements={[]}
      batches={[]}
      allBatches={{}}
      today="2026-12-10"
      canWrite={canWrite}
    />,
  );
const panel = () => screen.getByRole("region", { name: "How it's used" });

let sent: { url: string; method?: string; body: unknown }[];
let answer: () => Response;
beforeEach(() => {
  sent = [];
  answer = () => new Response(JSON.stringify(ITEM), { status: 200 });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      sent.push({ url, method: init?.method, body: init?.body ? JSON.parse(String(init.body)) : null });
      return answer();
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("how an item is used", () => {
  it("counts feed, says how its use is said, and has no switch to log it every day", () => {
    show();
    expect(within(panel()).getByText(/Counted: nobody measures it as they use it/)).toBeTruthy();
    expect(within(panel()).getByText(/Say when a bag finishes on the farm's day/)).toBeTruthy();
    expect(within(panel()).queryByRole("switch")).toBeNull();
    expect(sent).toEqual([]);
  });

  it("gives drugs and vaccines through a batch's health record, never used by hand", () => {
    show({ name: "Amprolium", category: "medication", unit: "sachet", unitKg: null });
    expect(within(panel()).getByText(/given to one batch at a time/)).toBeTruthy();
    expect(within(panel()).queryByRole("switch")).toBeNull();
    expect(within(panel()).getByRole("link", { name: "Batches" }).getAttribute("href")).toBe("/batches");
    expect(screen.queryByRole("button", { name: /Record usage/ })).toBeNull();
    expect(screen.getByRole("button", { name: /Count stock/ })).toBeTruthy();
  });

  it("shows nothing for eggs, chicks and equipment, and no switch to a farm hand", () => {
    show({ name: "Eggs", category: "eggs", unit: "tray", unitKg: null });
    expect(screen.queryByRole("region", { name: "How it's used" })).toBeNull();
    expect(screen.getByRole("button", { name: /Record usage/ })).toBeTruthy();
    cleanup();
    show({}, false);
    expect(within(panel()).getByText(/Counted/)).toBeTruthy();
    expect(within(panel()).queryByRole("switch")).toBeNull();
  });
});
