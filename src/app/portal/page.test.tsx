import { beforeEach, describe, expect, it, vi } from "vitest";

import PortalPage from "./page";
import { HttpError } from "@/lib/auth/guard";
import { slowly, streamPage } from "@/test/stream";

vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`redirect ${to}`);
  },
}));
vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a>,
}));
const user = vi.hoisted(() => ({ current: { role: "customer", name: "Mama Ngozi" } as Record<string, unknown> }));
vi.mock("@/lib/auth/current-user", () => ({ requireUser: async () => user.current }));
vi.mock("@/lib/page-data", () => ({ requestToday: async () => "2026-12-21" }));
vi.mock("./sign-out", () => ({ PortalSignOut: () => null }));
vi.mock("./_components/statement-download", () => ({ StatementDownload: () => <p>Download a statement</p> }));
const portal = vi.hoisted(() => ({
  portalFarm: vi.fn(),
  portalInvoices: vi.fn(),
  portalOrders: vi.fn(),
  portalContracts: vi.fn(),
}));
vi.mock("@/lib/portal/service", () => portal);

const INVOICE = {
  id: "i1",
  number: "INV-0007",
  issueDate: "2026-12-01",
  dueDate: "2026-12-15",
  balanceKobo: 50_000_00,
  totalKobo: 50_000_00,
  status: "overdue",
};

beforeEach(() => {
  user.current = { role: "customer", name: "Mama Ngozi" };
  portal.portalFarm.mockImplementation(async () => ({ name: "Green Acres", phone: "0801", email: "", bank: null }));
  portal.portalInvoices.mockImplementation(async () => ({ invoices: [INVOICE], owedKobo: 50_000_00 }));
  portal.portalOrders.mockImplementation(async () => []);
  portal.portalContracts.mockImplementation(async () => []);
});

describe("the customer portal, part by part (17.11)", () => {
  it("draws what's owed, the invoices, the statement and the orders, each in its own place", async () => {
    portal.portalOrders.mockImplementation(() => slowly([], 30));
    const html = (await streamPage(<PortalPage />)).html.replace(/<!-- -->/g, "");
    for (const part of ["You owe Green Acres", "INV-0007", "Download a statement", "No orders yet"])
      expect(html).toContain(part);
    // Each in its own boundary, so a slow or failing one never holds the others.
    expect(html.match(/<!--\$/g)!.length).toBeGreaterThanOrEqual(6);
  });

  it("keeps the rest when one part fails", async () => {
    portal.portalOrders.mockImplementation(async () => {
      throw new Error("away");
    });
    const { html, errors } = await streamPage(<PortalPage />);
    expect(html).toContain("INV-0007");
    expect(errors).toHaveLength(1);
  });

  it("says the login isn't linked yet, and shows nothing else", async () => {
    const unlinked = async () => {
      throw new HttpError(404, "no_customer", "Not linked.");
    };
    for (const load of Object.values(portal)) load.mockImplementation(unlinked);
    const { html, errors } = await streamPage(<PortalPage />);
    expect(html).toContain("Your account isn&#x27;t linked yet");
    expect(html).not.toContain("You owe");
    expect(errors).toEqual([]);
  });

  it("is for customers", async () => {
    user.current = { role: "owner", name: "Ada" };
    const { errors } = await streamPage(<PortalPage />);
    expect(String(errors[0])).toContain("redirect /today");
  });
});
