import { describe, expect, it, vi } from "vitest";

import InvoicesPage from "./page";
import { streamPage } from "@/test/stream";

const user = { role: "owner", businessId: "b1", farmId: "f1", allFarms: false };
vi.mock("@/lib/auth/current-user", () => ({ requireUser: async () => user }));
vi.mock("@/lib/page-data", () => ({ requestToday: async () => "2026-12-21", loadSettings: async () => ({}) }));
vi.mock("@/components/help/help-link", () => ({ HelpLink: () => null }));
vi.mock("@/lib/invoices/service", () => ({
  pageInvoices: async () => ({ rows: [], total: 4 }),
  hasInvoices: async () => true,
  getInvoice: vi.fn(),
  isInvoiceShow: () => false,
  INVOICE_SORTS: [],
}));
vi.mock("@/lib/customers/service", () => ({ listCustomers: async () => [] }));
vi.mock("@/lib/paystack/client", () => ({ paystackMode: () => "test" }));
const analytics = vi.hoisted(() => vi.fn(async () => ({})));
vi.mock("@/lib/invoices/analytics", () => ({ invoiceAnalytics: analytics }));
const aging = vi.hoisted(() => vi.fn());
vi.mock("@/lib/statements/service", () => ({ aging }));
// Each part's drawing is tested on its own; here, only what shows when.
vi.mock("./_components/invoices-board", () => ({
  InvoicesBoard: ({ invoices, analytics }: { invoices: { total: number }; analytics: React.ReactNode }) => (
    <main>
      <p>{`${invoices.total} invoices`}</p>
      {analytics}
    </main>
  ),
  InvoicesAnalytics: ({ owing }: { owing: React.ReactNode }) => (
    <section>
      <p>Billed and collected</p>
      {owing}
    </section>
  ),
}));
vi.mock("./_components/aging-panel", () => ({ AgingPanel: () => <p>Who owes</p> }));

const page = (query: Record<string, string>) => (
  <InvoicesPage searchParams={Promise.resolve(query)} params={Promise.resolve({})} />
);

describe("Invoices, part by part (17.7)", () => {
  it("keeps the list and the analytics when who-owes fails", async () => {
    aging.mockImplementation(async () => {
      throw new Error("away");
    });
    const { html, errors } = await streamPage(page({ view: "analytics" }));
    expect(html).toContain("4 invoices");
    expect(html).toContain("Billed and collected");
    expect(html).not.toContain("Who owes</p>");
    expect(errors).toHaveLength(1);
  });

  it("never asks for the analytics or who owes on the list", async () => {
    aging.mockImplementation(async () => []);
    const { html } = await streamPage(page({ view: "list" }));
    expect(html).toContain("4 invoices");
    expect(analytics).not.toHaveBeenCalled();
    expect(aging).not.toHaveBeenCalled();
  });
});
