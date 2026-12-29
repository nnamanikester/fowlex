// @vitest-environment jsdom
import * as React from "react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { StoreCount } from "./store-count";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh, push: vi.fn(), replace: vi.fn() }) }));
const toastSuccess = vi.hoisted(() => vi.fn());
vi.mock("sonner", () => ({ toast: { success: toastSuccess, error: vi.fn() } }));
Element.prototype.scrollIntoView ??= () => undefined;

let sent: { url: string; method?: string; body: Record<string, unknown> }[] = [];
let answer: () => Promise<Response>;
const saved = (lines: { name: string; difference: number; applied: boolean }[]) => async () =>
  new Response(JSON.stringify({ id: "c".repeat(24), status: "applied", lines }), { status: 201 });
beforeEach(() => {
  sent = [];
  window.localStorage.clear();
  answer = saved([]);
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      sent.push({ url, method: init?.method, body: JSON.parse(String(init?.body)) as Record<string, unknown> });
      return answer();
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

const items = [
  { id: "a".repeat(24), name: "Starter feed", unit: "bag" },
  { id: "b".repeat(24), name: "Charcoal", unit: "bag" },
  { id: "d".repeat(24), name: "Wood shavings", unit: "bag" },
  { id: "e".repeat(24), name: "Virkon S", unit: "litre" },
];
const row = (name: string) => screen.getByRole("group", { name });
const tap = (where: HTMLElement, name: string | RegExp) => fireEvent.click(within(where).getByRole("button", { name }));

describe("counting what's left", () => {
  it("counts three things in bags and halves on one screen, says it back, and saves in one step", async () => {
    render(<StoreCount items={items} today="2026-12-27" canCheck={false} />);
    // Nothing counted yet: each says so.
    expect(within(row("Starter feed")).getByText("Not counted")).toBeTruthy();
    // Feed: 3 bags.
    for (let i = 0; i < 3; i++) tap(row("Starter feed"), "One more bag of starter feed");
    expect(within(row("Starter feed")).getByText("3 bags left")).toBeTruthy();
    // Charcoal: 1½.
    tap(row("Charcoal"), "One more bag of charcoal");
    tap(row("Charcoal"), "+½");
    // Shavings: a half bag alone.
    tap(row("Wood shavings"), "+½");
    expect(within(row("Wood shavings")).getByText("½ bag left")).toBeTruthy();
    expect(
      screen.getByText("Starter feed: 3 bags left. Charcoal: 1½ bags left. Wood shavings: half a bag left."),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Save the count/ }));
    expect(await screen.findByRole("heading", { name: "Count saved" })).toBeTruthy();
    expect(screen.getByText("What was used is off the store, shared across the batches that had birds.")).toBeTruthy();
    expect(sent[0]).toMatchObject({
      url: "/api/inventory/counts",
      method: "POST",
      body: {
        date: "2026-12-27",
        lines: [
          { itemId: items[0].id, counted: 3 },
          { itemId: items[1].id, counted: 1.5 },
          { itemId: items[2].id, counted: 0.5 },
        ],
      },
    });
    // Virkon wasn't counted: left out.
    expect(typeof sent[0].body.requestId).toBe("string");
    // The moment it was counted, so sent late it's checked against the store as it stood then.
    expect(Date.parse(sent[0].body.countedAt as string)).toBeGreaterThan(Date.now() - 60_000);
  });

  it("says none left, undoes a count, and asks where more than the store showed came from", async () => {
    answer = saved([
      { name: "Starter feed", difference: 2, applied: false },
      { name: "Charcoal", difference: -1, applied: true },
    ]);
    render(<StoreCount items={items} today="2026-12-27" canCheck />);
    tap(row("Charcoal"), "None left");
    expect(within(row("Charcoal")).getByText("0 bags left")).toBeTruthy();
    tap(row("Virkon S"), "None left");
    tap(row("Virkon S"), "Clear the count of Virkon S");
    expect(within(row("Virkon S")).getByText("Not counted")).toBeTruthy();
    tap(row("Starter feed"), "One more bag of starter feed");
    fireEvent.click(screen.getByRole("button", { name: /Save the count/ }));
    expect(
      await screen.findByText(/There's more Starter feed than the store showed: say where it came from/),
    ).toBeTruthy();
    expect(screen.getByRole("link", { name: "Say where it came from" }).getAttribute("href")).toBe(
      "/inventory?view=stock",
    );
    expect((sent[0].body.lines as unknown[]).length).toBe(2);
  });

  it("sends nothing with nothing counted, keeps the count on the phone with no signal, and says a refusal", async () => {
    render(<StoreCount items={items} today="2026-12-27" canCheck={false} />);
    fireEvent.click(screen.getByRole("button", { name: /Save the count/ }));
    expect(screen.getByRole("alert").textContent).toContain("Count at least one thing before saving.");
    expect(sent).toHaveLength(0);
    tap(row("Starter feed"), "+¼");
    answer = async () =>
      new Response(JSON.stringify({ error: { code: "invalid_count", message: "Count things in your store." } }), {
        status: 400,
      });
    fireEvent.click(screen.getByRole("button", { name: /Save the count/ }));
    expect(await screen.findByText("Count things in your store.")).toBeTruthy();
    answer = async () => {
      throw new TypeError("Failed to fetch");
    };
    fireEvent.click(screen.getByRole("button", { name: /Save the count/ }));
    expect(await screen.findByRole("heading", { name: "Saved on this phone" })).toBeTruthy();
  });

  it("lets an owner or manager choose the reminder's day", async () => {
    answer = async () => new Response(JSON.stringify({ countDay: 3 }), { status: 200 });
    render(<StoreCount items={items} today="2026-12-27" canCheck countDay={0} />);
    fireEvent.click(screen.getByRole("combobox", { name: /reminder asks for the count/ }));
    fireEvent.click(screen.getByRole("option", { name: /Wednesday/ }));
    await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith("The weekly reminder comes on Wednesdays now."));
    expect(sent[0]).toMatchObject({ url: "/api/inventory/count-day", method: "PATCH", body: { day: 3 } });
    cleanup();
    render(<StoreCount items={items} today="2026-12-27" canCheck={false} />);
    expect(screen.queryByRole("combobox")).toBeNull();
  });

  it("lets an owner choose how far over the birds' intake asks for a store check", async () => {
    answer = async () => new Response(JSON.stringify({ checkMargin: 50 }), { status: 200 });
    render(<StoreCount items={items} today="2026-12-27" canCheck checkMargin={30} />);
    fireEvent.click(screen.getByRole("combobox", { name: /check the store when more feed goes/ }));
    fireEvent.click(screen.getByRole("option", { name: /50%/ }));
    await waitFor(() =>
      expect(toastSuccess).toHaveBeenCalledWith("Fowlex asks you to check the store above 50% over."),
    );
    expect(sent[0]).toMatchObject({ url: "/api/inventory/check-margin", method: "PATCH", body: { margin: 50 } });
  });

  it("says so when there's nothing to count", () => {
    render(<StoreCount items={[]} today="2026-12-27" canCheck={false} />);
    expect(screen.getByText("Nothing to count yet")).toBeTruthy();
  });
});
