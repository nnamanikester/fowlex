// @vitest-environment jsdom
import * as React from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ExpenseSheet } from "./_components/expense-sheet";
import { CategoriesBoard } from "./categories/_components/categories-board";
import { MarkPaidSheet } from "./_components/expense-sheet/mark-paid-sheet";
import { ApprovalQueue } from "./_components/expenses-board/approval-queue";
import { WaitingExpenses } from "./_components/expenses-board/waiting-expenses";
import { RepeatsPanel } from "./_components/repeats-panel";
import { SpendFlow } from "./_components/spend-flow";
import { SpendSheet } from "./_components/spend-sheet";
import { SupplierSheet } from "../suppliers/_components/supplier-sheet";
import { DEFAULT_CATEGORIES } from "@/lib/expenses/categories";
import type { ExpenseView } from "@/lib/expenses/service";
import type { ItemView } from "@/lib/inventory/items";
import { flushOutbox, setOutboxOwner } from "@/lib/offline/outbox";
import type { RecurringView } from "@/lib/recurring/service";
import type { SupplierView } from "@/lib/suppliers/service";
import { WorkspaceProvider } from "@/lib/workspace";
import { keptFor, newPhone } from "@/test/outbox";

/*
 * Spending with no signal (18.7): money spent, owed or bought is kept on the phone with its receipt
 * photo; Paystack says it needs a signal and offers owed; approving, marking paid, a supplier's
 * change and a monthly repeat's are kept and sent once.
 */
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/expenses",
}));
const toast = vi.hoisted(() => ({
  success: vi.fn(),
  warning: vi.fn(),
  error: vi.fn(),
  message: vi.fn(),
  loading: vi.fn(),
  dismiss: vi.fn(),
}));
vi.mock("sonner", () => ({ toast }));
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true;
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.open = false;
};
Element.prototype.scrollIntoView ??= () => undefined;

const ADA = { accountId: "acc-ada", businessId: "biz-1", farmId: "f1" };
const TODAY = "2026-12-07";
const MILL = "m".repeat(24);
const setOnline = (on: boolean) => {
  Object.defineProperty(navigator, "onLine", { configurable: true, get: () => on });
  window.dispatchEvent(new Event(on ? "online" : "offline"));
};
const tap = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const wrap = (node: React.ReactNode) =>
  render(
    <WorkspaceProvider
      me={{ id: "u1", name: "Ada", email: "ada@farm.ng", role: "owner" }}
      farms={[{ id: "f1", name: "North site", state: "Ogun" }]}
      farmId="f1"
      batches={[]}
    >
      {node}
    </WorkspaceProvider>,
  );

const mill = {
  id: MILL,
  version: 3,
  name: "Feed mill",
  supplies: ["feed"],
  contactName: "",
  phone: "",
  email: "",
  address: "",
  notes: "",
  paymentTermsDays: 0,
  archived: false,
  bank: {
    bankCode: "058",
    bankName: "GTBank",
    accountNumber: "0123456781",
    accountName: "FEED MILL LTD",
    payable: true,
  },
} as unknown as SupplierView;
const feed = { id: "f".repeat(24), name: "Starter feed", category: "feed", unit: "bag", archived: false } as ItemView;
const expense = {
  id: "e".repeat(24),
  number: "EXP-2026-0042",
  description: "Truck hire",
  category: "transport",
  amountKobo: 50_000_000,
  approval: "pending",
  paymentStatus: "unpaid",
} as ExpenseView;

let calls: { url: string; method: string; body: Record<string, unknown> }[] = [];
let uploads = 0;
beforeEach(() => {
  newPhone({ indexedDB: false });
  calls = [];
  uploads = 0;
  toast.success.mockClear();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit = {}) => {
      if (navigator.onLine === false) throw new TypeError("Failed to fetch");
      if (url === "/api/uploads") {
        uploads++;
        return new Response(JSON.stringify({ url: "/api/uploads/r1", name: "receipt.jpg" }), { status: 201 });
      }
      const body = init.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
      calls.push({ url, method: init.method ?? "GET", body });
      return new Response(JSON.stringify({ ...expense, ...body }), { status: 201 });
    }),
  );
  setOnline(false);
  setOutboxOwner(ADA);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  setOnline(true);
});

describe("spending with no signal", () => {
  it("says Paystack needs a signal, offers owed, and keeps the receipt photo with it", async () => {
    wrap(
      <SpendFlow
        categories={DEFAULT_CATEGORIES}
        suppliers={[mill]}
        items={[feed]}
        batches={[]}
        today={TODAY}
        canPay
        onSaved={vi.fn()}
        onFull={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    tap(/^A running cost/);
    tap(/^Transport/);
    fireEvent.change(screen.getByLabelText("Amount"), { target: { value: "2500" } });
    tap(/^Next/);
    tap(/^Feed mill/);
    const paystack = screen.getByRole("button", { name: /^Pay now with Paystack/ });
    expect(paystack.getAttribute("aria-disabled")).toBe("true");
    expect(paystack.textContent).toContain("Needs a signal. Choose Still owed now, and pay once you're back online.");
    fireEvent.click(paystack);
    expect(screen.getByRole("heading", { name: "Is it paid?" })).toBeTruthy();
    tap(/^Still owed/);
    tap(/^Next/);
    tap(/More detail/);
    const photo = new File([new Uint8Array([0xff, 0xd8, 0xff])], "receipt.jpg", { type: "image/jpeg" });
    fireEvent.change(document.querySelector("input[type=file]")!, { target: { files: [photo] } });
    tap(/^Save as owed/);
    expect(await screen.findByRole("heading", { name: "Saved on this phone" })).toBeTruthy();
    expect(screen.getByText("The receipt photo is kept with it.")).toBeTruthy();
    const [kept] = (await keptFor(ADA)).queued;
    expect(kept).toMatchObject({ url: "/api/expenses", body: { method: "later", supplierId: MILL, receipt: null } });
    expect(kept.files).toEqual([expect.objectContaining({ field: "receipt" })]);
    expect(uploads).toBe(0);

    // Back online: the photo goes up first, then the expense with it attached.
    setOnline(true);
    await act(() => flushOutbox());
    expect(uploads).toBe(1);
    expect(calls[0]).toMatchObject({
      url: "/api/expenses",
      body: { receipt: { url: "/api/uploads/r1", name: "receipt.jpg" } },
    });
    expect(await screen.findByRole("heading", { name: "Sent" })).toBeTruthy();
  });

  it("can't choose Paystack in the full form with no signal either", () => {
    wrap(
      <SpendSheet
        categories={DEFAULT_CATEGORIES}
        suppliers={[mill]}
        items={[feed]}
        batches={[]}
        today={TODAY}
        canPay
        defaults={{ kind: "stock", supplierId: MILL }}
        onClose={vi.fn()}
        onSaved={vi.fn()}
      />,
    );
    const paystack = screen.getByRole("radio", { name: /Pay now with Paystack/ });
    expect(paystack.getAttribute("aria-disabled")).toBe("true");
    expect(paystack.textContent).toContain("Needs a signal. Choose Pay later now");
    expect(screen.getAllByRole("radio", { name: /^Pay later/ })[0].getAttribute("aria-disabled")).toBeNull();
  });

  it("lists money spent on this phone, its number to come", async () => {
    wrap(<WaitingExpenses />);
    const { sendOrKeep } = await import("@/lib/offline/outbox");
    await act(() =>
      sendOrKeep(
        "/api/expenses",
        { lines: [], category: "transport", amountKobo: 250_000, method: "cash" },
        { requestId: "exp-1-abcdefgh", label: "Spent ₦2,500.00 on Transport" },
      ),
    );
    const list = await screen.findByRole("list", { name: "Spent on this phone" });
    expect(list.textContent).toContain("Expense (number when it sends)");
    expect(list.textContent).toContain("Spent ₦2,500.00 on Transport");
    expect(list.textContent).toContain("₦2,500.00");
    expect(list.textContent).toContain("On this phone");
  });

  it("keeps an approval made offline, with when it was decided", async () => {
    wrap(<ApprovalQueue expenses={[expense]} categories={DEFAULT_CATEGORIES} onReview={vi.fn()} />);
    tap(/^Approve/);
    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith(
        "EXP-2026-0042 approved on this phone. It sends by itself when you're online.",
      ),
    );
    const [kept] = (await keptFor(ADA)).queued;
    expect(kept).toMatchObject({ url: `/api/expenses/${expense.id}/approve`, label: "Approved: EXP-2026-0042" });
    expect(Date.now() - Date.parse(String(kept.body.decidedAt))).toBeLessThan(5_000);
  });

  it("keeps an expense marked paid in cash with no signal", async () => {
    const onSaved = vi.fn();
    wrap(<MarkPaidSheet expense={expense} onClose={vi.fn()} onSaved={onSaved} />);
    tap("Mark as paid");
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith(null));
    const [kept] = (await keptFor(ADA)).queued;
    expect(kept).toMatchObject({ url: `/api/expenses/${expense.id}/paid`, label: "Marked paid: EXP-2026-0042" });
    expect(kept.body.decidedAt).toBeUndefined();
  });

  it("keeps a supplier's change, from the version it was opened at", async () => {
    const onSaved = vi.fn();
    wrap(<SupplierSheet supplier={mill} onClose={vi.fn()} onSaved={onSaved} />);
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Feed mill Ota" } });
    tap(/^Save/);
    await waitFor(() =>
      expect(onSaved).toHaveBeenCalledWith(
        "Feed mill Ota saved on this phone. It sends by itself when you're online.",
        expect.objectContaining({ id: MILL, name: "Feed mill Ota" }),
      ),
    );
    const [kept] = (await keptFor(ADA)).queued;
    expect(kept).toMatchObject({ url: `/api/suppliers/${MILL}`, method: "PATCH", version: 3 });
    expect(kept.body).toMatchObject({ name: "Feed mill Ota" });
  });

  it("keeps a monthly repeat's change", async () => {
    const repeat = {
      id: "r1",
      version: 0,
      category: "rent",
      description: "Rent",
      amountKobo: 100_000,
      supplierId: null,
      payeeName: "",
      dayOfMonth: 1,
      nextDue: "2027-01-01",
      active: true,
    } as RecurringView;
    wrap(
      <RepeatsPanel
        recurring={{ rows: [repeat], total: 1, page: 1, size: 10, monthlyKobo: 100_000 }}
        categories={DEFAULT_CATEGORIES}
        canWrite
      />,
    );
    tap(/^Rent/);
    tap("Stop repeating");
    await waitFor(() =>
      expect(toast.success.mock.calls[0]?.[0]).toBe(
        "Rent stopped on this phone. It sends by itself when you're online.",
      ),
    );
    const [kept] = (await keptFor(ADA)).queued;
    expect(kept).toMatchObject({ url: "/api/recurring/r1", method: "PATCH", body: { active: false } });
  });

  it("leaves an owed expense owed: paying it through Paystack needs a signal", () => {
    const owed = {
      ...expense,
      approval: "approved",
      farmId: null,
      lines: [],
      payeeName: "Okada rider",
      payeeBank: { bankName: "GTBank", accountName: "OKADA RIDER", accountNumber: "0123456781", bankCode: "058" },
      supplierId: null,
      date: TODAY,
      createdAt: `${TODAY}T09:00:00.000Z`,
    } as unknown as ExpenseView;
    wrap(
      <ExpenseSheet
        expense={owed}
        categories={DEFAULT_CATEGORIES}
        suppliers={[]}
        items={[]}
        batches={[]}
        canWrite
        canPay
        onClose={vi.fn()}
      />,
    );
    const pay = screen.getByRole("button", { name: /with Paystack/ });
    expect((pay as HTMLButtonElement).disabled).toBe(true);
    expect(pay.parentElement?.textContent).toContain("Needs a signal. It stays owed");
    expect(screen.getByRole("button", { name: /Paid outside Fowlex|Mark as paid|Mark paid/ })).toBeTruthy();
  });

  it("keeps a budget's change", async () => {
    const security = {
      key: "security",
      name: "Security",
      monthlyBudgetKobo: 5_000_000,
      builtIn: false,
      archived: false,
    };
    wrap(<CategoriesBoard categories={[security]} expenses={[]} today={TODAY} canManage />);
    tap(/^Security/);
    tap(/^Monthly budget/);
    fireEvent.change(screen.getByLabelText("A month"), { target: { value: "60000" } });
    tap("Save");
    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith(
        "Security saved on this phone. It sends by itself when you're online.",
      ),
    );
    const [kept] = (await keptFor(ADA)).queued;
    expect(kept).toMatchObject({
      url: "/api/expense-categories/security",
      method: "PATCH",
      body: { name: "Security", monthlyBudgetKobo: 6_000_000 },
    });
  });
});
