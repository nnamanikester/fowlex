import { beforeEach, describe, expect, it, vi } from "vitest";

import CustomerPage from "./page";
import { slowly, streamPage } from "@/test/stream";

vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("not found");
  },
}));
const user = { role: "owner", businessId: "b1", farmId: "f1", allFarms: false };
vi.mock("@/lib/auth/current-user", () => ({ requireUser: async () => user }));
vi.mock("@/lib/page-data", () => ({ requestToday: async () => "2026-12-21", loadSettings: async () => ({}) }));
const customer = vi.hoisted(() => vi.fn());
vi.mock("@/lib/customers/service", () => ({ getCustomer: customer }));
const contracts = vi.hoisted(() => vi.fn());
vi.mock("@/lib/contracts/service", () => ({
  listContracts: contracts,
  listTemplates: async () => [],
  usualTerms: async () => null,
}));
const invoices = vi.hoisted(() => ({
  pageInvoices: vi.fn(),
  hasInvoices: async () => true,
  invoiceSums: async () => ({}),
}));
vi.mock("@/lib/invoices/service", () => invoices);
vi.mock("@/lib/sales/service", () => ({ listOrders: async () => [] }));
vi.mock("@/lib/batches/service", () => ({ listBatches: async () => [] }));
vi.mock("@/lib/inventory/movements", () => ({ eggTraysInStock: async () => 0, chicksInStock: async () => 0 }));
vi.mock("@/lib/paystack/client", () => ({ paystackMode: () => "test" }));
// The frame and each list's drawing have their own tests; here, only what shows when.
vi.mock("./_components/customer-detail", () => ({
  CustomerDetail: ({ customer, children }: { customer: { name: string }; children: React.ReactNode }) => (
    <main>
      <h1>{customer.name}</h1>
      {children}
    </main>
  ),
}));
vi.mock("./_components/statement-panel", () => ({ StatementPanel: () => <p>Statement</p> }));
vi.mock("../../invoices/_components/invoices-list", () => ({
  INVOICES_LIST_PAGE: "invoicesPage",
  InvoicesList: ({ invoices }: { invoices: { rows: unknown[] } }) => <p>{`${invoices.rows.length} invoices`}</p>,
}));
vi.mock("../../sales/_components/orders-list", () => ({ OrdersList: () => <p>Their orders</p> }));
vi.mock("../../contracts/_components/contracts-list", () => ({
  ContractsList: ({ contracts }: { contracts: unknown[] }) => <p>{`${contracts.length} contracts`}</p>,
}));

const page = () => <CustomerPage params={Promise.resolve({ id: "c1" })} searchParams={Promise.resolve({})} />;

beforeEach(() => {
  customer.mockResolvedValue({ id: "c1", name: "Mama Ngozi", status: "active", walkIn: false });
  invoices.pageInvoices.mockResolvedValue({ rows: [{}, {}], total: 2, page: 1, size: 20 });
  contracts.mockResolvedValue([{}]);
});

describe("a customer's page, part by part (17.6)", () => {
  it("shows the customer and their invoices while slow contracts keep their skeleton", async () => {
    contracts.mockImplementation(() => slowly([{}], 80));
    const { when } = await streamPage(page());
    const slow = when("1 contracts");
    expect(slow).toBeGreaterThan(0);
    for (const part of ["Mama Ngozi", "2 invoices", "Their orders"]) expect(when(part), part).toBeLessThan(slow);
  });

  it("keeps the rest when the contracts fail", async () => {
    contracts.mockImplementation(async () => {
      throw new Error("away");
    });
    const { html, errors } = await streamPage(page());
    expect(html).toContain("2 invoices");
    expect(html).not.toContain("contracts</p>");
    expect(errors).toHaveLength(1);
  });

  it("has no contracts for the walk-in customer, and is not found when missing", async () => {
    customer.mockResolvedValue({ id: "c1", name: "Walk-in", status: "active", walkIn: true });
    await streamPage(page());
    expect(contracts).not.toHaveBeenCalled();
    customer.mockResolvedValue(null);
    expect(String((await streamPage(page())).errors[0])).toContain("not found");
  });
});
