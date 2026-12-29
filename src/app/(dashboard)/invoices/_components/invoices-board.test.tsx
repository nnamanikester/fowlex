// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { type InvoicePage, InvoicesBoard } from "./invoices-board";
import type { InvoiceView } from "@/lib/invoices/service";
import { enqueue, setOutboxOwner } from "@/lib/offline/outbox";
import { WorkspaceProvider } from "@/lib/workspace";
import { newPhone } from "@/test/outbox";

const replace = vi.fn();
const query = { params: "view=list" };
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace, refresh: vi.fn(), push: vi.fn() }),
  usePathname: () => "/invoices",
  useSearchParams: () => new URLSearchParams(query.params),
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true;
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.open = false;
};

const FARMS = [
  { id: "f1", name: "North site", state: "Ogun" },
  { id: "f2", name: "South site", state: "Oyo" },
];

const invoice = (n: number, over: Partial<InvoiceView> = {}) =>
  ({
    id: `i${n}`,
    version: 0,
    number: `INV-2026-${String(n).padStart(4, "0")}`,
    customerId: "c1",
    customerName: n % 2 ? "Mama Chi" : "The Grill",
    customerEmail: "",
    orderIds: [],
    farmIds: ["f1"],
    lines: [{ orderId: null, description: "Birds", amountKobo: 100_000 }],
    issueDate: "2026-12-01",
    dueDate: "2026-12-15",
    subtotalKobo: 100_000,
    discountKobo: 0,
    vatRateBps: null,
    vatKobo: 0,
    totalKobo: 100_000,
    paidKobo: 0,
    balanceKobo: 100_000,
    notes: "",
    state: "sent",
    status: "sent",
    sentAt: null,
    sentTo: "",
    voidReason: "",
    ...over,
  }) as InvoiceView;

const page = (rows: InvoiceView[], over: Partial<InvoicePage> = {}): InvoicePage => ({
  rows,
  total: rows.length,
  page: 1,
  size: 50,
  sums: { totalKobo: 12_000_000, paidKobo: 3_000_000, balanceKobo: 9_000_000 },
  ...over,
});

function board(props: Partial<React.ComponentProps<typeof InvoicesBoard>> = {}) {
  return render(
    <WorkspaceProvider
      me={{ id: "u1", name: "Ada", email: "ada@farm.ng", role: "owner" }}
      farms={FARMS}
      farmId="f1"
      allFarms
      canSeeAll
      batches={[]}
    >
      <InvoicesBoard
        invoices={page([invoice(1), invoice(2)])}
        anyInvoices
        filters={{}}
        customers={[{ id: "c1", name: "Mama Chi", email: "" }]}
        vatRateBps={null}
        period={{ period: "6m", from: "2026-07-01", to: "2026-12-31" } as never}
        view="list"
        query={{ view: "list" }}
        today="2026-12-02"
        canWrite
        canPay
        simulated={false}
        {...props}
      />
    </WorkspaceProvider>,
  );
}

beforeEach(() => {
  query.params = "view=list";
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response("{}", { status: 200 })),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const rows = () => [...screen.getByRole("table").querySelectorAll("tbody tr")].map((r) => r.textContent ?? "");

describe("a payment recorded with no signal", () => {
  it("shows at once on its invoice and in the totals, as on this phone", async () => {
    newPhone({ indexedDB: false });
    setOutboxOwner({ accountId: "a1", businessId: "b1", farmId: "f1" });
    board();
    act(() =>
      enqueue({
        requestId: "pay-0001-abcd",
        url: "/api/invoices/i1/payments",
        body: { amountKobo: 100_000, method: "cash" },
        label: "₦1,000 paid on INV-2026-0001",
        savedAt: "2026-12-02T09:00:00Z",
      }),
    );
    const paid = rows().find((r) => r.includes("INV-2026-0001"))!;
    expect(paid).toContain("Paid · On this phone");
    const other = rows().find((r) => r.includes("INV-2026-0002"))!;
    expect(other).not.toContain("On this phone");
    const foot = screen.getByRole("table").querySelector("tfoot")!;
    // To pay ₦90,000 less the ₦1,000 waiting; paid ₦30,000 and it.
    expect(foot.textContent).toContain("₦89,000.00");
    setOutboxOwner(null);
  });
});

describe("the invoices list, a page at a time", () => {
  it("shows the page the server sent, with the totals of every invoice that matches", () => {
    board();
    expect(rows()).toHaveLength(2);
    const foot = screen.getByRole("table").querySelector("tfoot")!;
    expect(foot.textContent).toContain("₦120,000.00");
    expect(foot.textContent).toContain("₦90,000.00");
  });

  it("moves between pages in the address, keeping the filters", () => {
    query.params = "view=list&show=unpaid";
    board({
      invoices: page(
        Array.from({ length: 50 }, (_, i) => invoice(i + 1)),
        { total: 120 },
      ),
      filters: { show: "unpaid" },
    });
    expect(screen.getByText("1–50")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Next/ }));
    expect(replace).toHaveBeenLastCalledWith("/invoices?view=list&show=unpaid&page=2", { scroll: false });
  });

  it("says whose birds each bills, with two farms", () => {
    board({ invoices: page([invoice(1, { farmIds: ["f1", "f2"] }), invoice(2, { farmIds: [] })]) });
    expect(within(screen.getByRole("table")).getByRole("columnheader", { name: /Farm/ })).toBeTruthy();
    expect(rows()[0]).toContain("North site, South site");
    expect(rows()[1]).toContain("–");
  });

  it("keeps what to show and the farm in the address, from page 1", async () => {
    query.params = "view=list&page=3";
    board();
    fireEvent.click(screen.getByRole("button", { name: "Show: All" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: /Overdue/ }));
    expect(replace).toHaveBeenLastCalledWith("/invoices?view=list&show=overdue", { scroll: false });
    fireEvent.click(screen.getByRole("button", { name: "Farm: All farms" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: /South site/ }));
    expect(replace).toHaveBeenLastCalledWith("/invoices?view=list&farm=f2", { scroll: false });
  });

  it("shows the filters and search from the address, and says when nothing matches them", () => {
    query.params = "view=list&show=paid&q=grill";
    board({ invoices: page([]), filters: { show: "paid", q: "grill" } });
    expect(screen.getByRole("button", { name: "Show: Paid" })).toBeTruthy();
    expect((screen.getByRole("searchbox", { name: "Search invoices" }) as HTMLInputElement).value).toBe("grill");
    expect(screen.getAllByText("Nothing matches these filters.").length).toBeGreaterThan(0);
  });

  it("says there are none yet, or none in the period", () => {
    board({ invoices: page([]), anyInvoices: false });
    expect(screen.getByText("No invoices yet")).toBeTruthy();
    cleanup();
    board({ invoices: page([]) });
    expect(screen.getByText("No invoices in this period")).toBeTruthy();
  });

  it("opens the invoice the address names, though it isn't on the page", () => {
    board({ openInvoice: invoice(77, { customerName: "Bisi" }) });
    const sheet = screen.getByRole("dialog");
    expect(within(sheet).getByText("INV-2026-0077 · Bisi")).toBeTruthy();
  });

  it("shows the list at once and opens the invoice the address names when it lands (17.7)", async () => {
    let settle!: (v: ReturnType<typeof invoice>) => void;
    const opening = new Promise<ReturnType<typeof invoice>>((resolve) => (settle = resolve));
    board({ openInvoice: opening });
    expect(screen.getByRole("row", { name: "Open INV-2026-0002, The Grill" })).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();
    await act(async () => settle(invoice(77, { customerName: "Bisi" })));
    expect(within(screen.getByRole("dialog")).getByText("INV-2026-0077 · Bisi")).toBeTruthy();
  });

  it("opens a row's invoice", () => {
    board();
    fireEvent.click(screen.getByRole("row", { name: "Open INV-2026-0002, The Grill" }));
    expect(within(screen.getByRole("dialog")).getByText("INV-2026-0002 · The Grill")).toBeTruthy();
  });
});

describe("the invoices list's order and export", () => {
  const header = (name: RegExp) => within(screen.getByRole("table")).queryByRole("button", { name });

  it("sorts the whole list on the server: a header click puts the order in the address, from page 1", () => {
    query.params = "view=list&show=unpaid&page=3";
    board();
    fireEvent.click(header(/^Total/)!);
    expect(replace).toHaveBeenLastCalledWith("/invoices?view=list&show=unpaid&sort=total&dir=asc", {
      scroll: false,
    });
    fireEvent.click(header(/^Due/)!);
    expect(replace).toHaveBeenLastCalledWith("/invoices?view=list&show=unpaid&sort=due&dir=asc", { scroll: false });
  });

  it("shows the page in the server's order, marking the order the address asks for, and turns it around", () => {
    query.params = "view=list&sort=total&dir=desc";
    // The server sorted by total, highest first: the screen keeps its order.
    board({ invoices: page([invoice(3, { totalKobo: 500_000 }), invoice(4, { totalKobo: 900_000 })]) });
    expect(rows()[0]).toContain("INV-2026-0003");
    expect(screen.getByRole("columnheader", { name: /Total/ }).getAttribute("aria-sort")).toBe("descending");
    fireEvent.click(header(/^Total/)!);
    expect(replace).toHaveBeenLastCalledWith("/invoices?view=list", { scroll: false });
  });

  it("offers no sort on columns the database can't order by", () => {
    board();
    // Number sorts too, when its column is on (it starts hidden).
    for (const name of [/^Issued/, /^Due/, /^Total/, /^Paid/]) expect(header(name), String(name)).toBeTruthy();
    for (const name of [/^Invoice/, /^To pay/, /^Status/, /^Farm/]) expect(header(name), String(name)).toBeNull();
  });

  it("exports every invoice the filters, search and order match, from the server", () => {
    query.params = "view=list&show=paid&farm=f2&q=grill&sort=total&dir=desc&page=2";
    const clicked: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      clicked.push(this.getAttribute("href")!);
    });
    board({ filters: { show: "paid", farm: "f2", q: "grill" } });
    fireEvent.click(screen.getAllByRole("button", { name: /Export CSV/ })[0]);
    expect(clicked).toEqual(["/api/invoices/csv?view=list&show=paid&farm=f2&q=grill&sort=total&dir=desc"]);
  });
});
