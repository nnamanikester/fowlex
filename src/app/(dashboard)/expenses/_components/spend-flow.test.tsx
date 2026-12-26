// @vitest-environment jsdom
import * as React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SpendFlow } from "./spend-flow";
import { SpendSheet } from "./spend-sheet";
import { FlowHost } from "@/components/flow/host";
import { DEFAULT_CATEGORIES } from "@/lib/expenses/categories";
import type { ItemView } from "@/lib/inventory/items";
import type { SupplierView } from "@/lib/suppliers/service";
import { WorkspaceProvider } from "@/lib/workspace";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh, push: vi.fn(), replace: vi.fn() }) }));
vi.mock("@/lib/upload-client", () => ({
  uploadReceipt: vi.fn(async (file: File) => ({ url: "/api/uploads/r1", name: file.name })),
}));

afterEach(cleanup);
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true;
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.open = false;
};

const TODAY = "2026-12-07";
const FEED = "f".repeat(24);
const MILL = "m".repeat(24);
const BATCH = "b".repeat(24);
const feed = {
  id: FEED,
  name: "Starter feed",
  category: "feed",
  unit: "bag",
  archived: false,
  onHand: 10,
  lastBought: { supplierId: MILL, unitCostKobo: 1_800_000, date: "2026-11-10" },
} as ItemView;
const mill = {
  id: MILL,
  name: "Feed mill",
  archived: false,
  bank: {
    bankCode: "058",
    bankName: "GTBank",
    accountNumber: "0123456781",
    accountName: "FEED MILL LTD",
    payable: true,
  },
} as SupplierView;
const rider = { id: "r".repeat(24), name: "Okada rider", archived: false, bank: null } as SupplierView;

let sent: Record<string, unknown>[] = [];
beforeEach(() => {
  sent = [];
  window.localStorage.clear();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      sent.push(body);
      return new Response(JSON.stringify({ id: "x".repeat(24), number: "EXP-2026-0009", ...body }), { status: 201 });
    }),
  );
});
afterEach(() => vi.unstubAllGlobals());

const tap = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const heading = (name: string | RegExp) => screen.getByRole("heading", { name });
function show(over: Partial<React.ComponentProps<typeof SpendFlow>> = {}) {
  const calls = { onSaved: vi.fn(), onFull: vi.fn(), onClose: vi.fn() };
  render(
    <SpendFlow
      categories={DEFAULT_CATEGORIES}
      suppliers={[mill, rider]}
      items={[feed]}
      batches={[{ id: BATCH, code: "B-2026-07" }]}
      today={TODAY}
      canPay
      {...calls}
      {...over}
    />,
  );
  return calls;
}

describe("spending money, one question at a time", () => {
  it("records a running cost: what kind, how much, who, paid, the day, then one sentence", async () => {
    const { onSaved } = show();
    expect(heading("What was it for?")).toBeTruthy();
    expect(screen.getByText("Step 1")).toBeTruthy();
    tap(/^A running cost/);
    expect(screen.getByText("Step 2 of 7")).toBeTruthy();
    expect(heading("What kind of cost?")).toBeTruthy();
    tap(/^Transport/);
    expect(heading("How much was spent?")).toBeTruthy();
    tap(/^Next/);
    expect(screen.getByRole("alert").textContent).toBe("Type how much was spent.");
    fireEvent.change(screen.getByLabelText("Amount"), { target: { value: "1500" } });
    tap(/^Next/);
    tap(/^Okada rider/);
    // Never offered a payment that can't be made: no Paystack to someone without a bank account.
    expect(screen.queryByRole("button", { name: /^Pay now with Paystack/ })).toBeNull();
    tap(/^Paid in cash/);
    tap(/^Next/);
    expect(screen.getByText("Spent ₦1,500.00 on transport, paid to Okada rider, on 7 Dec, paid in cash.")).toBeTruthy();
    // The rare things, under More detail: the batch.
    tap(/More detail/);
    tap("B-2026-07");
    fireEvent.change(screen.getByLabelText(/^What exactly/), { target: { value: "Feed to the farm" } });
    expect(
      screen.getByText("Spent ₦1,500.00 on feed to the farm, paid to Okada rider, on 7 Dec, paid in cash."),
    ).toBeTruthy();
    tap(/^Save$/);
    await vi.waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(sent[0]).toMatchObject({
      date: TODAY,
      category: "transport",
      amountKobo: 150_000,
      description: "Feed to the farm",
      supplierId: rider.id,
      batchId: BATCH,
      method: "cash",
      lines: [],
    });
    expect(onSaved.mock.calls[0][1]).toEqual({ pay: false });
    // Next time transport and cash are the usual ones.
    cleanup();
    show();
    tap(/^A running cost/);
    expect(screen.getByRole("button", { name: /^Transport/ }).textContent).toContain("Usually this");
  });

  it("buys stock from the usual supplier at a total, and pays them now through Paystack", async () => {
    const { onSaved } = show();
    tap(/^Stock/);
    tap(/^Starter feed/);
    expect(heading("How many bags?")).toBeTruthy();
    tap("One more bag");
    tap(/^Next/);
    tap("Use the usual ₦36,000");
    tap(/^Next/);
    expect(screen.getByRole("button", { name: /^Feed mill/ }).textContent).toContain("Usually this");
    tap(/^Feed mill/);
    tap(/^Pay now with Paystack/);
    tap(/^Next/);
    expect(
      screen.getByText(
        "Bought 2 bags of Starter feed from Feed mill for ₦36,000.00 on 7 Dec, paid now through Paystack.",
      ),
    ).toBeTruthy();
    tap(/^Next: pay ₦36,000.00/);
    await vi.waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(sent[0]).toMatchObject({
      lines: [{ itemId: FEED, quantity: 2, totalKobo: 3_600_000 }],
      supplierId: MILL,
      method: "paystack",
    });
    expect(onSaved.mock.calls[0][1]).toEqual({ pay: true });
  });

  it("offers Pay now with Paystack only when it can work", () => {
    const toPaid = () => {
      tap(/^Stock/);
      tap(/^Starter feed/);
      tap(/^Next/);
      tap("Use the usual ₦18,000");
      tap(/^Next/);
      tap(/^Feed mill/);
      expect(heading("Is it paid?")).toBeTruthy();
    };
    const paystack = () => screen.queryByRole("button", { name: /^Pay now with Paystack/ });
    show();
    toPaid();
    expect(paystack()).not.toBeNull();
    cleanup();
    // Not an owner: they can't send money.
    show({ canPay: false });
    toPaid();
    expect(paystack()).toBeNull();
    cleanup();
    // Online payments not on the plan.
    render(
      <WorkspaceProvider me={{ id: "u", name: "Ada", email: "a@f.ng", role: "owner" }} batches={[]} features={[]}>
        <SpendFlow
          categories={DEFAULT_CATEGORIES}
          suppliers={[mill]}
          items={[feed]}
          batches={[]}
          today={TODAY}
          canPay
          onClose={vi.fn()}
          onSaved={vi.fn()}
          onFull={vi.fn()}
        />
      </WorkspaceProvider>,
    );
    toPaid();
    expect(paystack()).toBeNull();
  });

  it("never offers Paystack in the full form when it can't be used", () => {
    const sheet = (canPay: boolean) =>
      render(
        <SpendSheet
          categories={DEFAULT_CATEGORIES}
          suppliers={[mill, rider]}
          items={[feed]}
          batches={[]}
          today={TODAY}
          canPay={canPay}
          defaults={{ kind: "stock", supplierId: rider.id }}
          onClose={vi.fn()}
          onSaved={vi.fn()}
        />,
      );
    sheet(true);
    // A saved supplier with no bank account: it can't be paid through Paystack.
    expect(screen.queryByText("Pay now with Paystack")).toBeNull();
    cleanup();
    sheet(false);
    expect(screen.queryByText("Pay now with Paystack")).toBeNull();
  });

  it("starts where it's opened from: buying one item, or for a batch", () => {
    show({ defaults: { kind: "stock", itemId: FEED } });
    expect(heading("How many bags?")).toBeTruthy();
    cleanup();
    show({ defaults: { kind: "other", batchId: BATCH } });
    expect(heading("What kind of cost?")).toBeTruthy();
  });

  it("hands equipment, something new and the rare cases to the full form with the answers so far", () => {
    let calls = show();
    tap(/^Equipment/);
    expect(calls.onFull).toHaveBeenCalledWith({ kind: "other", category: "equipment", date: TODAY });
    cleanup();
    calls = show();
    tap(/Use the full form/);
    expect(calls.onFull).toHaveBeenCalledWith({});
    cleanup();
    calls = show();
    tap(/^Stock/);
    tap(/^Something not in the store yet/);
    expect(calls.onFull).toHaveBeenCalledWith(expect.objectContaining({ kind: "stock", date: TODAY }));
    cleanup();
    calls = show({ suppliers: [] });
    tap(/^Stock/);
    tap(/^Starter feed/);
    tap(/^Next/);
    fireEvent.change(screen.getByLabelText("Cost in all"), { target: { value: "18000" } });
    tap(/^Next/);
    // No supplier saved: not asked.
    expect(heading("Is it paid?")).toBeTruthy();
    tap(/^Still owed/);
    tap(/^Next/);
    tap(/More detail/);
    tap(/Use the full form/);
    expect(calls.onFull).toHaveBeenCalledWith({ kind: "stock", itemId: FEED, quantity: 1, date: TODAY });
  });

  it("goes back keeping the answers, and keeps it on the phone with no signal", async () => {
    show();
    tap(/^A running cost/);
    tap(/^Rent/);
    fireEvent.change(screen.getByLabelText("Amount"), { target: { value: "70000" } });
    tap("Back");
    expect(screen.getByRole("button", { name: /^Rent/ }).getAttribute("aria-pressed")).toBe("true");
    tap(/^Rent/);
    expect((screen.getByLabelText("Amount") as HTMLInputElement).value).toBe("70,000.00");
    tap(/^Next/);
    tap(/^Someone else/);
    tap(/^Still owed/);
    tap(/^Yesterday/);
    tap(/^Next/);
    tap(/More detail/);
    fireEvent.change(screen.getByLabelText(/^Who was paid/), { target: { value: "Landlord" } });
    expect(screen.getByText("Spent ₦70,000.00 on rent, paid to Landlord, on 6 Dec, still owed.")).toBeTruthy();
    vi.stubGlobal("navigator", { ...navigator, onLine: false });
    tap(/^Save as owed/);
    expect(await screen.findByRole("heading", { name: "Saved on this phone" })).toBeTruthy();
    expect(sent).toHaveLength(0);
  });

  it("adds a supplier from “Who was paid?” and pays them, without leaving the flow", async () => {
    const { onSaved } = { onSaved: vi.fn() };
    render(
      <FlowHost allowed={["supplier.write"]} termsDays={14}>
        <SpendFlow
          categories={DEFAULT_CATEGORIES}
          suppliers={[mill, rider]}
          items={[feed]}
          batches={[]}
          today={TODAY}
          canPay={false}
          onSaved={onSaved}
          onFull={vi.fn()}
          onClose={vi.fn()}
        />
      </FlowHost>,
    );
    tap(/^A running cost/);
    tap(/^Transport/);
    fireEvent.change(screen.getByLabelText("Amount"), { target: { value: "2500" } });
    tap(/^Next/);
    expect(heading("Who was paid?")).toBeTruthy();
    tap(/^Add a new supplier/);
    expect(heading("What's the supplier's name?")).toBeTruthy();
    // Back from the first question of the add: the question that asked, every answer kept.
    tap("Back");
    expect(heading("Who was paid?")).toBeTruthy();
    tap(/^Add a new supplier/);
    fireEvent.change(screen.getByLabelText("The supplier's name"), { target: { value: "Kola Transport" } });
    tap(/^Next/);
    tap("Add Kola Transport");
    expect(await screen.findByRole("heading", { name: "Is it paid?" })).toBeTruthy();
    expect(sent[0]).toMatchObject({ name: "Kola Transport" });
    expect(refresh).toHaveBeenCalled();
    tap(/^Paid in cash/);
    tap(/^Next/);
    expect(
      screen.getByText("Spent ₦2,500.00 on transport, paid to Kola Transport, on 7 Dec, paid in cash."),
    ).toBeTruthy();
    tap(/^Save/);
    await vi.waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(sent[1]).toMatchObject({ supplierId: "x".repeat(24) });
  });
});
