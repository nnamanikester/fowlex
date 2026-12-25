// @vitest-environment jsdom
import * as React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { recordPurchase, UsedNotBought } from "./used-not-bought";
import { SpendSheet } from "../../expenses/_components/spend-sheet";
import type { ItemView } from "@/lib/inventory/items";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));

afterEach(cleanup);
// jsdom has no modal dialogs: opening one just marks it open.
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true;
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.open = false;
};

const item = (over: Partial<ItemView>): ItemView =>
  ({
    id: "a".repeat(24),
    version: 0,
    name: "Lasota",
    category: "vaccine",
    unit: "vial",
    unitKg: null,
    reorderLevel: null,
    notes: "",
    archived: false,
    low: false,
    onHand: 0,
    valueKobo: 0,
    avgCostKobo: null,
    shortSince: null,
    lastBought: null,
    ...over,
  }) as ItemView;

const lasota = item({ onHand: -2, shortSince: "2026-11-20" });
const tylosin = item({
  id: "b".repeat(24),
  name: "Tylosin",
  category: "medication",
  unit: "bottle",
  onHand: -1,
  shortSince: "2026-11-22",
});
const fine = item({ id: "c".repeat(24), name: "Starter feed", category: "feed", unit: "bag", onHand: 10 });

describe("used but never bought", () => {
  it("says nothing when every item came in before it was used", () => {
    const { container } = render(<UsedNotBought items={[fine, item({ onHand: -3, archived: true })]} />);
    expect(container.textContent).toBe("");
  });

  it("lists what was used and never bought, and records each purchase in a tap", () => {
    const onRecord = vi.fn();
    render(<UsedNotBought items={[lasota, fine, tylosin]} onRecord={onRecord} />);
    expect(screen.getByText("Used but never bought")).toBeTruthy();
    expect(screen.getByText("2 vials used since 20 Nov 2026 that were never bought.")).toBeTruthy();
    expect(screen.getByText("1 bottle used since 22 Nov 2026 that was never bought.")).toBeTruthy();
    expect(screen.queryByText("Starter feed")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Record the purchase of Tylosin" }));
    expect(onRecord).toHaveBeenCalledWith(tylosin);
  });

  it("links each to its item to buy there, or says who can when this person can't", () => {
    render(<UsedNotBought items={[lasota]} linked />);
    const row = screen.getByRole("link", { name: "Record the purchase of Lasota" });
    expect(row.getAttribute("href")).toBe(`/inventory/${lasota.id}?buy=1`);
    // It says what tapping does.
    expect(row.textContent).toContain("Record the purchase");
    cleanup();
    render(<UsedNotBought items={[lasota]} />);
    expect(screen.getByText("An owner or manager can record what was bought and what it cost.")).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("fills in Buy more with the amount missing, bought the day it ran short", () => {
    expect(recordPurchase(lasota)).toEqual({ kind: "stock", itemId: lasota.id, quantity: 2, date: "2026-11-20" });
    render(
      <SpendSheet
        categories={[]}
        suppliers={[]}
        items={[lasota, fine]}
        batches={[]}
        today="2026-12-07"
        canPay={false}
        defaults={recordPurchase(lasota)}
        onClose={vi.fn()}
        onSaved={vi.fn()}
      />,
    );
    expect((screen.getByLabelText("How many vials") as HTMLInputElement).value).toBe("2");
    expect((screen.getByLabelText("Date") as HTMLInputElement).value).toBe("2026-11-20");
  });

  it("never fills in a day after today", () => {
    render(
      <SpendSheet
        categories={[]}
        suppliers={[]}
        items={[lasota]}
        batches={[]}
        today="2026-11-10"
        canPay={false}
        defaults={recordPurchase(lasota)}
        onClose={vi.fn()}
        onSaved={vi.fn()}
      />,
    );
    expect((screen.getByLabelText("Date") as HTMLInputElement).value).toBe("2026-11-10");
  });
});
