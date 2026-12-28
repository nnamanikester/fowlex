// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ExpenseSheet } from "./expense-sheet";
import { ExpensesBoard, ExpenseTable, type SpendProps } from "./expenses-board";
import { readRange } from "@/lib/analytics/period";
import type { ExpensePage, ExpenseView } from "@/lib/expenses/service";
import { sendOrKeep, setOutboxOwner } from "@/lib/offline/outbox";
import { WorkspaceProvider } from "@/lib/workspace";
import { newPhone } from "@/test/outbox";

const replace = vi.fn();
const query = { params: "" };
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace }),
  usePathname: () => "/expenses",
  useSearchParams: () => new URLSearchParams(query.params),
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

Element.prototype.scrollIntoView ??= () => undefined;
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true;
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.open = false;
};

beforeEach(() => {
  query.params = "view=list";
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const FARMS = [
  { id: "f1", name: "North site", state: "Ogun" },
  { id: "f2", name: "South site", state: "Oyo" },
];
const inWorkspace = (ui: React.ReactNode, farms = FARMS) =>
  render(
    <WorkspaceProvider
      me={{ id: "u1", name: "Ada", email: "ada@farm.ng", role: "owner" }}
      farms={farms}
      farmId="f1"
      allFarms
      canSeeAll
      batches={[]}
    >
      {ui}
    </WorkspaceProvider>,
  );

const expense = (number: string, description: string, fields: Partial<ExpenseView> = {}) =>
  ({
    id: number,
    number,
    description,
    farmId: "f1",
    date: "2026-12-01",
    category: "feed",
    payeeName: "",
    supplierId: null,
    batchId: null,
    lines: [],
    amountKobo: 50_000,
    method: "cash",
    paymentStatus: "paid",
    approval: "approved",
    approvalNote: "",
    paidOn: "2026-12-01",
    notes: "",
    receipt: null,
    createdAt: "2026-12-01T09:00:00.000Z",
    ...fields,
  }) as unknown as ExpenseView;

const SPEND = {
  categories: [
    { key: "feed", name: "Feed" },
    { key: "transport", name: "Transport" },
  ],
  suppliers: [],
  items: [],
  batches: [{ id: "b1", code: "B-2026-01" }],
  today: "2026-12-02",
  canWrite: true,
  canPay: false,
} as unknown as SpendProps;

const page = (rows: ExpenseView[], fields: Partial<ExpensePage> = {}): ExpensePage => ({
  rows,
  total: rows.length,
  page: 1,
  size: 50,
  amountKobo: rows.reduce((n, e) => n + e.amountKobo, 0),
  used: { categories: ["feed"], batches: ["b1"] },
  ...fields,
});
const table = (list: ExpensePage, farms = FARMS) =>
  inWorkspace(<ExpenseTable list={list} props={SPEND} onOpen={vi.fn()} onSpend={vi.fn()} />, farms);
const rows = () => [...screen.getByRole("table").querySelectorAll("tbody tr")].map((r) => r.textContent ?? "");
const choose = async (filter: RegExp, option: RegExp) => {
  fireEvent.click(screen.getByRole("button", { name: filter }));
  fireEvent.click(await screen.findByRole("menuitem", { name: option }));
};

describe("the expenses list, a page at a time", () => {
  it("shows the server's page, the total of every match, and moves pages in the address", () => {
    query.params = "view=list&show=owed";
    table(page([expense("EX-1", "Fuel"), expense("EX-2", "Starter")], { total: 120, amountKobo: 9_000_000 }));
    expect(rows()).toHaveLength(2);
    expect(screen.getAllByText("₦90,000.00").length).toBeGreaterThan(0);
    expect(screen.getByText("1–50")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Next/ }));
    expect(replace).toHaveBeenLastCalledWith("/expenses?view=list&show=owed&page=2", { scroll: false });
  });

  it("keeps its filters in the address, from page 1", async () => {
    query.params = "view=list&page=3";
    table(page([expense("EX-1", "Fuel", { batchId: "b1" })]));
    await choose(/^Show:/, /Owed/);
    expect(replace).toHaveBeenLastCalledWith("/expenses?view=list&show=owed", { scroll: false });
    await choose(/^Category:/, /Feed/);
    expect(replace).toHaveBeenLastCalledWith("/expenses?view=list&category=feed", { scroll: false });
    await choose(/^Batch:/, /B-2026-01/);
    expect(replace).toHaveBeenLastCalledWith("/expenses?view=list&inBatch=b1", { scroll: false });
    await choose(/^Farm:/, /Whole business/);
    expect(replace).toHaveBeenLastCalledWith("/expenses?view=list&farm=shared", { scroll: false });
  });

  it("shows the filters the address asks for, and only the period's categories", async () => {
    query.params = "view=list&show=waiting&category=feed&farm=f2&q=fuel";
    table(page([]));
    expect(screen.getByRole("button", { name: "Show: Waiting for approval" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Category: Feed" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Farm: South site" })).toBeTruthy();
    expect((screen.getByRole("searchbox", { name: "Search expenses" }) as HTMLInputElement).value).toBe("fuel");
    expect(screen.getAllByText("Nothing matches these filters.").length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole("button", { name: "Category: Feed" }));
    expect(await screen.findByRole("menuitem", { name: /Feed/ })).toBeTruthy();
    expect(screen.queryByRole("menuitem", { name: /Transport/ })).toBeNull();
  });

  it("says there are none in the period when nothing is filtered", () => {
    table(page([]), FARMS.slice(0, 1));
    expect(screen.getByText("No expenses in this period")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Farm:/ })).toBeNull();
  });

  it("sorts the whole list on the server by the columns it can, the order in the address", () => {
    query.params = "view=list&show=owed&page=4";
    table(page([expense("EX-2", "Starter", { amountKobo: 10 }), expense("EX-1", "Fuel", { amountKobo: 90 })]));
    // The server's order, not sorted here; only stored columns sort.
    expect(rows()[0]).toContain("Starter");
    for (const name of [/^Date/, /^Amount/]) expect(screen.getAllByRole("button", { name }).length).toBeGreaterThan(0);
    for (const name of [/^Category$/, /^Paid to$/, /^Batch$/, /^Status$/])
      expect(screen.queryByRole("button", { name })).toBeNull();
    // A phone sorts from a list of the same columns (hidden ones too).
    fireEvent.click(screen.getByRole("combobox", { name: "Sort by" }));
    expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual([
      "Sort: as listed",
      "Number, A to Z",
      "Number, Z to A",
      "Date, A to Z",
      "Date, Z to A",
      "Amount, low to high",
      "Amount, high to low",
      "Paid on, A to Z",
      "Paid on, Z to A",
    ]);
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    fireEvent.click(screen.getAllByRole("button", { name: /^Amount/ })[0]);
    expect(replace).toHaveBeenLastCalledWith("/expenses?view=list&show=owed&sort=amount&dir=asc", { scroll: false });
    expect(rows()[0]).toContain("Starter");
  });

  it("marks the order the address asks for, and turns it around", () => {
    query.params = "view=list&sort=amount&dir=asc";
    table(page([expense("EX-1", "Fuel")]));
    expect(screen.getByRole("columnheader", { name: /Amount/ }).getAttribute("aria-sort")).toBe("ascending");
    fireEvent.click(screen.getAllByRole("button", { name: /^Amount/ })[0]);
    expect(replace).toHaveBeenLastCalledWith("/expenses?view=list&sort=amount&dir=desc", { scroll: false });
  });

  it("exports every expense the filters, search and order match, from the server", () => {
    query.params = "view=list&period=3m&show=owed&inBatch=b1&q=fuel&sort=date&dir=desc&page=2";
    const clicked: string[] = [];
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      clicked.push(this.getAttribute("href")!);
    });
    table(page([expense("EX-1", "Fuel")]));
    fireEvent.click(screen.getAllByRole("button", { name: /Export CSV/ })[0]);
    expect(clicked).toEqual(["/api/expenses/csv?view=list&period=3m&show=owed&inBatch=b1&q=fuel&sort=date&dir=desc"]);
    click.mockRestore();
  });
});

describe("the Expenses page", () => {
  it("shows every amount in the app's one money format, kobo and all, as Invoices and Sales do", () => {
    query.params = "";
    const spent = [
      expense("EX-1", "Generator diesel", { amountKobo: 1_000_000 }),
      expense("EX-2", "Fixing the borehole pump", { amountKobo: 1_250_050 }),
    ];
    inWorkspace(
      <ExpensesBoard
        {...SPEND}
        categories={[{ key: "feed", name: "Feed", monthlyBudgetKobo: null }] as never}
        list={page(spent)}
        counted={spent}
        waiting={[]}
        period={readRange({ period: "month" }, "2026-12-02")}
        view="analytics"
      />,
    );
    const main = document.body.textContent ?? "";
    // The cards say ₦22,500.50, never a rounded ₦22,501 beside it.
    expect(screen.getAllByText("₦22,500.50").length).toBeGreaterThan(0);
    expect(main).not.toContain("₦22,501");
    expect(screen.getByText("₦10,000.00")).toBeTruthy();
    expect(main).not.toMatch(/₦10,000(?!\.00)/);
  });

  it("opens the expense the address names, found on its own", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("[]")),
    );
    const opened = expense("EX-9", "Generator diesel");
    inWorkspace(
      <ExpensesBoard
        {...SPEND}
        list={page([expense("EX-1", "Fuel")])}
        counted={[]}
        waiting={[]}
        open={opened}
        period={readRange({}, "2026-12-02")}
        view="list"
      />,
    );
    expect(await screen.findByRole("dialog", { name: /Generator diesel/ })).toBeTruthy();
    expect(rows().join()).not.toContain("Generator diesel");
  });
});

describe("an expense after its transfer changes", () => {
  it("reloads the expense itself, not the whole list", async () => {
    const calls: string[] = [];
    const pending = {
      id: "p1",
      expenseId: "EX-1",
      reference: "r",
      amountKobo: 50_000,
      feeKobo: 0,
      status: "pending",
      recipient: { accountName: "Feed Mill", bankName: "GTBank", accountNumber: "0123456789" },
      failure: "",
      createdAt: "2026-12-01T09:00:00.000Z",
      settledAt: null,
    };
    vi.stubGlobal(
      "fetch",
      vi.fn(async (path: string) => {
        calls.push(path);
        if (path.startsWith("/api/expenses/EX-1/payouts?"))
          return new Response(JSON.stringify({ rows: [pending], total: 1, page: 1, size: 10 }));
        if (path === "/api/payouts/p1/check") return new Response(JSON.stringify({ ...pending, status: "success" }));
        if (path === "/api/expenses/EX-1")
          return new Response(JSON.stringify(expense("EX-1", "Fuel", { paymentStatus: "paid", method: "paystack" })));
        return new Response("{}", { status: 404 });
      }),
    );
    inWorkspace(
      <ExpenseSheet
        expense={expense("EX-1", "Fuel", { paymentStatus: "paying", paidOn: null })}
        categories={SPEND.categories}
        suppliers={[]}
        items={[]}
        batches={[]}
        canWrite
        canPay
        canApprove={false}
        onClose={vi.fn()}
      />,
    );
    fireEvent.click(await screen.findByRole("button", { name: /Check with Paystack/ }));
    await waitFor(() => expect(calls).toContain("/api/expenses/EX-1"));
    expect(calls).not.toContain("/api/expenses");
  });

  it("shows money spent on this phone above either view, even before the first expense", async () => {
    query.params = "";
    newPhone({ indexedDB: false });
    setOutboxOwner({ accountId: "acc-ada", businessId: "biz-1", farmId: "f1" });
    Object.defineProperty(navigator, "onLine", { configurable: true, get: () => false });
    await sendOrKeep(
      "/api/expenses",
      { lines: [], category: "transport", amountKobo: 250_000, method: "later" },
      { requestId: "exp-1-abcdefgh", label: "Spent ₦2,500.00 on Transport" },
    );
    inWorkspace(
      <ExpensesBoard
        {...SPEND}
        categories={[{ key: "transport", name: "Transport", monthlyBudgetKobo: null }] as never}
        list={page([])}
        counted={[]}
        waiting={[]}
        period={readRange({ period: "month" }, "2026-12-02")}
        view="analytics"
      />,
    );
    const list = await screen.findByRole("list", { name: "Spent on this phone" });
    expect(list.textContent).toContain("Expense (number when it sends)");
    expect(screen.getByText("No expenses yet")).toBeTruthy();
    Object.defineProperty(navigator, "onLine", { configurable: true, get: () => true });
  });
});
