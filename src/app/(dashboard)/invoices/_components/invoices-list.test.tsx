// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { InvoicesList } from "./invoices-list";
import type { InvoiceView } from "@/lib/invoices/service";
import type { Paged } from "@/lib/paging";

const replace = vi.fn();
const query = { params: "" };
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace, refresh: vi.fn(), push: vi.fn() }),
  usePathname: () => "/customers/c1",
  useSearchParams: () => new URLSearchParams(query.params),
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true;
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.open = false;
};

const invoice = (n: number, over: Partial<InvoiceView> = {}) =>
  ({
    id: `i${n}`,
    version: 0,
    number: `INV-2026-${String(n).padStart(4, "0")}`,
    customerId: "c1",
    customerName: "Mama Chi",
    customerEmail: "",
    orderIds: [],
    farmIds: [],
    lines: [],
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

const page = (rows: InvoiceView[], total = rows.length): Paged<InvoiceView> => ({ rows, total, page: 1, size: 20 });

function list(props: Partial<React.ComponentProps<typeof InvoicesList>> = {}) {
  return render(
    <InvoicesList
      invoices={page([invoice(1), invoice(2)])}
      anyInvoices
      owedKobo={5_500_000}
      customers={[{ id: "c1", name: "Mama Chi", email: "" }]}
      customerId="c1"
      vatRateBps={null}
      today="2026-12-02"
      canWrite
      showCustomer={false}
      {...props}
    />,
  );
}

beforeEach(() => {
  query.params = "";
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response("{}", { status: 200 })),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("a customer's invoices, a page at a time", () => {
  it("says what's owed on all of them, not just the page's", () => {
    list();
    expect(screen.getByText("₦55,000.00 still to be paid.")).toBeTruthy();
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
    // It all fits: no pager.
    expect(screen.queryByRole("navigation", { name: "Pages" })).toBeNull();
  });

  it("moves its own page in the address, leaving the other lists' where they are", () => {
    query.params = "page=2&invoicesPage=2";
    list({ invoices: { ...page([invoice(21)], 45), page: 2 } });
    expect(screen.getByText("21–40")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Next/ }));
    expect(replace).toHaveBeenLastCalledWith("/customers/c1?page=2&invoicesPage=3", { scroll: false });
    fireEvent.click(screen.getByRole("button", { name: /Previous/ }));
    expect(replace).toHaveBeenLastCalledWith("/customers/c1?page=2", { scroll: false });
  });

  it("keeps its filter in the address, from its first page", () => {
    query.params = "invoicesPage=3";
    list({ filters: true });
    fireEvent.click(screen.getByRole("radio", { name: "Paid" }));
    expect(replace).toHaveBeenLastCalledWith("/customers/c1?invoices=paid", { scroll: false });
    cleanup();
    query.params = "invoices=paid";
    list({ filters: true, show: "paid", invoices: page([]) });
    expect(screen.getByRole("radio", { name: "Paid" }).getAttribute("aria-checked")).toBe("true");
    expect(screen.getByText("No invoices match this filter.")).toBeTruthy();
    fireEvent.click(screen.getByRole("radio", { name: "To be paid" }));
    expect(replace).toHaveBeenLastCalledWith("/customers/c1", { scroll: false });
  });

  it("says when there are none yet", () => {
    list({ invoices: page([]), anyInvoices: false, owedKobo: 0 });
    expect(screen.getByText("No invoices yet")).toBeTruthy();
  });

  it("opens an invoice from the list, or the one it's asked to open", () => {
    list();
    fireEvent.click(screen.getByRole("button", { name: /INV-2026-0002/ }));
    expect(within(screen.getByRole("dialog")).getByText("INV-2026-0002 · Mama Chi")).toBeTruthy();
    cleanup();
    list({ openInvoice: invoice(9) });
    expect(within(screen.getByRole("dialog")).getByText("INV-2026-0009 · Mama Chi")).toBeTruthy();
  });
});
