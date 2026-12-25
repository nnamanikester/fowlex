// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ItemDetail } from "./item-detail";
import type { ItemView } from "@/lib/inventory/items";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh, push: vi.fn(), replace: vi.fn() }) }));
const toastSuccess = vi.hoisted(() => vi.fn());
const toastError = vi.hoisted(() => vi.fn());
vi.mock("sonner", () => ({ toast: { success: toastSuccess, error: toastError } }));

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
  logDaily: false,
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
  answer = () => new Response(JSON.stringify({ ...ITEM, logDaily: true }), { status: 200 });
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
  it("counts feed by default, and logs it every day when switched on", async () => {
    show();
    expect(within(panel()).getByText(/Counted: nobody measures it as they use it/)).toBeTruthy();
    const toggle = within(panel()).getByRole("switch", { name: "Log Starter feed in the daily log every day" });
    expect(toggle.getAttribute("aria-checked")).toBe("false");
    fireEvent.click(toggle);
    await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith("The daily log asks for Starter feed again."));
    expect(sent).toEqual([{ url: "/api/inventory/items/i1/log-daily", method: "PATCH", body: { logDaily: true } }]);
    expect(toggle.getAttribute("aria-checked")).toBe("true");
    expect(within(panel()).getByText(/Logged every day/)).toBeTruthy();
    expect(refresh).toHaveBeenCalled();
  });

  it("goes back to counted, and puts the switch back when the save fails", async () => {
    show({ logDaily: true });
    const toggle = within(panel()).getByRole("switch");
    expect(toggle.getAttribute("aria-checked")).toBe("true");
    answer = () => new Response(JSON.stringify({ ...ITEM, logDaily: false }), { status: 200 });
    fireEvent.click(toggle);
    await waitFor(() =>
      expect(toastSuccess).toHaveBeenCalledWith("Starter feed is counted now, not logged every day."),
    );
    expect(sent[0].body).toEqual({ logDaily: false });

    answer = () =>
      new Response(JSON.stringify({ error: { code: "invalid_item", message: "Choose whether it's counted." } }), {
        status: 400,
      });
    fireEvent.click(toggle);
    await waitFor(() => expect(toastError).toHaveBeenCalledWith("Choose whether it's counted."));
    expect(toggle.getAttribute("aria-checked")).toBe("false");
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
