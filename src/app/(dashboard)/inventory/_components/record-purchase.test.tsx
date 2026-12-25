// @vitest-environment jsdom
import * as React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { RecordPurchase } from "./record-purchase";
import type { AttachableExpense } from "@/lib/expenses/attach";
import type { ItemView } from "@/lib/inventory/items";
import type { SupplierView } from "@/lib/suppliers/service";

afterEach(cleanup);
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true;
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.open = false;
};

const TODAY = "2026-12-07";
const DRUG = "a".repeat(24);
const MILL = "m".repeat(24);
const amprolium = {
  id: DRUG,
  name: "Amprolium",
  category: "medication",
  unit: "sachet",
  onHand: -4,
  shortSince: "2026-11-20",
  lastBought: { supplierId: MILL, unitCostKobo: 150_000, date: "2026-11-10" },
} as Pick<ItemView, "id" | "name" | "category" | "unit" | "onHand" | "shortSince" | "lastBought">;
const suppliers = [
  { id: "v".repeat(24), name: "Vet shop", archived: false },
  { id: MILL, name: "Feed mill", archived: false },
] as SupplierView[];
const vet: AttachableExpense = {
  id: "e".repeat(24),
  number: "EXP-2026-0004",
  date: "2026-11-24",
  amountKobo: 1_000_000,
  leftKobo: 1_000_000,
  category: "Drugs and vaccines",
  categoryKey: "medication",
  boughtKinds: [],
  description: "Drugs from the vet",
  payee: "Dr Bello",
  bulkCount: 0,
};

let sent: { url: string; method: string; body: Record<string, unknown> | null }[] = [];
let attachable: AttachableExpense[] = [vet];
let refuse: { status: number; message: string } | null = null;
let shared = false;
beforeEach(() => {
  sent = [];
  attachable = [vet];
  refuse = null;
  window.localStorage.clear();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : null;
      sent.push({ url, method: init?.method ?? "GET", body });
      if (refuse)
        return new Response(JSON.stringify({ error: { code: "nothing_left", message: refuse.message } }), {
          status: refuse.status,
        });
      if (url === "/api/expenses/attachable") return new Response(JSON.stringify(attachable), { status: 200 });
      if (url.endsWith("/attach"))
        return new Response(
          JSON.stringify({
            id: vet.id,
            number: vet.number,
            amountKobo: 1_000_000,
            lines: shared
              ? [
                  { itemId: "b".repeat(24), quantity: 2, unitCostKobo: 100_000, totalKobo: 200_000, bulk: true },
                  { itemId: "c".repeat(24), quantity: 2, unitCostKobo: 100_000, totalKobo: 200_000, bulk: true },
                  { itemId: DRUG, quantity: 4, unitCostKobo: 150_000, totalKobo: 600_000, bulk: true },
                ]
              : [{ itemId: DRUG, quantity: 4, unitCostKobo: 250_000, totalKobo: 1_000_000, bulk: true }],
            deliveryKobo: 0,
          }),
          { status: 200 },
        );
      return new Response(JSON.stringify({ id: "x".repeat(24), number: "EXP-2026-0009", ...body }), { status: 201 });
    }),
  );
});
afterEach(() => vi.unstubAllGlobals());

const tap = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const heading = (name: string | RegExp) => screen.getByRole("heading", { name });
const show = (over: Partial<React.ComponentProps<typeof RecordPurchase>> = {}) => {
  const onDone = vi.fn();
  render(
    <RecordPurchase item={amprolium} suppliers={suppliers} today={TODAY} onClose={vi.fn()} onDone={onDone} {...over} />,
  );
  return { onDone };
};

describe("recording the purchase of stock used but never bought", () => {
  it("asks first whether it was recorded, then attaches it to the expense chosen with no price asked", async () => {
    const { onDone } = show();
    expect(heading("Did you already record what you spent on this?")).toBeTruthy();
    // No total until the answer decides the path.
    expect(screen.getByText("Step 1")).toBeTruthy();
    tap(/^Yes, I recorded it/);
    expect(screen.getByText("Step 2 of 3")).toBeTruthy();
    expect(heading("Which expense was it?")).toBeTruthy();
    const option = await screen.findByRole("button", { name: /^₦10,000 · 24 Nov/ });
    // The category once, with who was paid and the number.
    expect(option.textContent).toContain("Drugs and vaccines · Dr Bello · EXP-2026-0004");
    expect(option.textContent?.match(/Drugs and vaccines/g)).toHaveLength(1);
    fireEvent.click(option);
    expect(heading("Is this right?")).toBeTruthy();
    expect(
      screen.getByText(
        "Amprolium becomes part of EXP-2026-0004 (₦10,000, drugs and vaccines): 4 sachets, with no price needed.",
      ),
    ).toBeTruthy();
    expect(screen.getByText("It takes the whole ₦10,000, ₦2,500 a sachet.")).toBeTruthy();
    // Nothing asks for a price.
    expect(screen.queryByRole("textbox")).toBeNull();
    tap(/Add to this expense/);
    expect(await screen.findByRole("heading", { name: "Added" })).toBeTruthy();
    expect(
      screen.getByText(
        "Amprolium is now part of EXP-2026-0004 (₦10,000, drugs and vaccines). Its share: ₦10,000 for 4 sachets, ₦2,500 each.",
      ),
    ).toBeTruthy();
    expect(sent.at(-1)).toMatchObject({
      url: `/api/expenses/${vet.id}/attach`,
      method: "POST",
      body: { itemId: DRUG, quantity: 4 },
    });
    expect(onDone).toHaveBeenCalled();
  });

  it("offers first the expenses that fit the item, the rest on asking, searchable", async () => {
    attachable = [
      ...[1, 2, 3, 4, 5].map((n) => ({
        ...vet,
        id: String(n).repeat(24),
        number: `EXP-2026-001${n}`,
        category: n === 5 ? "Feed" : "Rent",
        categoryKey: n === 5 ? "feed" : "rent",
        // A feed purchase that also bought drugs fits.
        boughtKinds: n === 5 ? ["feed", "medication"] : [],
        description: `Rent ${n}`,
        payee: "",
        amountKobo: 70_000,
      })),
      vet,
    ];
    show();
    tap(/^Yes, I recorded it/);
    await screen.findByRole("button", { name: /^₦10,000 · 24 Nov/ });
    expect(screen.getAllByRole("button", { name: /^₦700 / })).toHaveLength(1);
    expect(screen.queryByRole("searchbox")).toBeNull();
    tap("Show all expenses (4 more)");
    expect(screen.getAllByRole("button", { name: /^₦700 / })).toHaveLength(5);
    expect(screen.queryByRole("button", { name: /Show all expenses/ })).toBeNull();
    const search = screen.getByRole("searchbox", { name: "Search expenses" });
    fireEvent.change(search, { target: { value: "vet" } });
    expect(screen.getAllByRole("button", { name: /^₦10,000 / })).toHaveLength(1);
    fireEvent.change(search, { target: { value: "goats" } });
    expect(screen.getByText("Nothing matches “goats”.")).toBeTruthy();
  });

  it("shows everything when nothing fits, and says plainly what a shared expense gives it", async () => {
    attachable = [{ ...vet, category: "Labour", categoryKey: "labour", bulkCount: 2, leftKobo: 1_000_000 }];
    shared = true;
    show();
    tap(/^Yes, I recorded it/);
    fireEvent.click(await screen.findByRole("button", { name: /^₦10,000 · 24 Nov/ }));
    expect(
      screen.getByText("₦10,000 of it is shared with the 2 items already on it, by what each usually costs."),
    ).toBeTruthy();
    tap(/Add to this expense/);
    expect(
      await screen.findByText(
        "Amprolium is now part of EXP-2026-0004 (₦10,000, labour). Its share: ₦6,000 of the ₦10,000 for 4 sachets (shared by usual price with 2 other items).",
      ),
    ).toBeTruthy();
    shared = false;
  });

  it("offers to record what it cost when no expense can take it, and says why one was refused", async () => {
    attachable = [];
    show();
    tap(/^Yes, I recorded it/);
    fireEvent.click(await screen.findByRole("button", { name: "Record what it cost instead" }));
    expect(heading("How many sachets were bought?")).toBeTruthy();

    cleanup();
    attachable = [vet];
    show();
    tap(/^Yes, I recorded it/);
    fireEvent.click(await screen.findByRole("button", { name: /^₦10,000 / }));
    refuse = { status: 409, message: "All of ₦10,000.00 on EXP-2026-0004 is already on what it bought." };
    tap(/Add to this expense/);
    expect((await screen.findByRole("alert")).textContent).toContain("already on what it bought");
  });

  it("asks one question a screen when it wasn't recorded, then confirms in one sentence and saves a purchase", async () => {
    const { onDone } = show();
    tap(/^No, not yet/);
    expect(heading("How many sachets were bought?")).toBeTruthy();
    expect(screen.getByText("Step 2 of 7")).toBeTruthy();
    // Filled in with what's missing.
    expect((screen.getByLabelText("Amprolium") as HTMLInputElement).value).toBe("4");
    tap(/^Next/);
    expect(heading("What did it all cost?")).toBeTruthy();
    // Not without an amount.
    tap(/^Next/);
    expect(screen.getByRole("alert").textContent).toBe("Type what it all cost.");
    fireEvent.change(screen.getByLabelText("Cost in all"), { target: { value: "6500" } });
    tap(/^Next/);
    expect(heading("Who did you buy it from?")).toBeTruthy();
    // The last supplier is the usual one.
    expect(screen.getByRole("button", { name: /^Feed mill/ }).textContent).toContain("Usually this");
    tap(/^Vet shop/);
    expect(heading("Is it paid?")).toBeTruthy();
    tap(/^Paid in cash/);
    expect(heading("When was it bought?")).toBeTruthy();
    // The day it ran short, to start with.
    expect(screen.getByRole("button", { name: /^The day it ran short/ }).getAttribute("aria-pressed")).toBe("true");
    tap(/^Yesterday/);
    tap(/^Next/);
    expect(heading("Is this right?")).toBeTruthy();
    expect(
      screen.getByText("Bought 4 sachets of Amprolium from Vet shop for ₦6,500 on 6 Dec, paid in cash."),
    ).toBeTruthy();
    tap(/More detail/);
    fireEvent.change(screen.getByLabelText(/^Notes/), { target: { value: "For the coccidiosis" } });
    tap(/^Save/);
    expect(await screen.findByRole("heading", { name: "Saved" })).toBeTruthy();
    expect(sent.at(-1)).toMatchObject({
      url: "/api/expenses",
      method: "POST",
      body: {
        date: "2026-12-06",
        supplierId: suppliers[0].id,
        lines: [{ itemId: DRUG, quantity: 4, totalKobo: 650_000 }],
        method: "cash",
        notes: "For the coccidiosis",
      },
    });
    expect(typeof sent.at(-1)!.body!.requestId).toBe("string");
    expect(onDone).toHaveBeenCalled();
    // Next time, cash is the usual way.
    expect(window.localStorage.getItem("fowlex.spend.method")).toBe("cash");
  });

  it("goes back a step keeping every answer", () => {
    show();
    tap(/^No, not yet/);
    tap("One more sachet");
    tap(/^Next/);
    fireEvent.change(screen.getByLabelText("Cost in all"), { target: { value: "7000" } });
    tap("Back");
    expect((screen.getByLabelText("Amprolium") as HTMLInputElement).value).toBe("5");
    tap(/^Next/);
    expect((screen.getByLabelText("Cost in all") as HTMLInputElement).value).toBe("7,000.00");
    tap(/^Next/);
    tap(/^Feed mill/);
    tap("Back");
    expect(screen.getByRole("button", { name: /^Feed mill/ }).getAttribute("aria-pressed")).toBe("true");
    tap("Back");
    tap("Back");
    tap("Back");
    expect(heading("Did you already record what you spent on this?")).toBeTruthy();
    expect(screen.getByRole("button", { name: /^No, not yet/ }).getAttribute("aria-pressed")).toBe("true");
  });

  it("skips the supplier with none saved, and offers the usual price", async () => {
    window.localStorage.setItem("fowlex.spend.method", "later");
    show({ suppliers: [] });
    tap(/^No, not yet/);
    tap(/^Next/);
    // The last price for 4: ₦1,500 each.
    tap("Use the usual ₦6,000");
    tap(/^Next/);
    expect(heading("Is it paid?")).toBeTruthy();
    expect(screen.getByRole("button", { name: /^Still owed/ }).getAttribute("aria-pressed")).toBe("true");
    tap(/^Still owed/);
    tap(/^Another day/);
    fireEvent.change(screen.getByLabelText("Which day?"), { target: { value: "2026-11-30" } });
    tap(/^Next/);
    tap(/More detail/);
    fireEvent.change(screen.getByLabelText(/^Who was paid/), { target: { value: "Mama Bisi" } });
    expect(
      screen.getByText("Bought 4 sachets of Amprolium from Mama Bisi for ₦6,000 on 30 Nov, still owed."),
    ).toBeTruthy();
    tap(/^Save/);
    await screen.findByRole("heading", { name: "Saved" });
    await waitFor(() =>
      expect(sent.at(-1)?.body).toMatchObject({
        date: "2026-11-30",
        supplierId: null,
        payeeName: "Mama Bisi",
        method: "later",
      }),
    );
  });
});
