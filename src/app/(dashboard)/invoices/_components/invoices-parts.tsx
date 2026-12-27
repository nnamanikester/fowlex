import { AgingPanel } from "./aging-panel";
import { InvoicesAnalytics, InvoicesBoard } from "./invoices-board";
import type { View } from "@/components/analytics";
import type { PeriodRange } from "@/lib/analytics/period";
import type { CurrentUser } from "@/lib/auth/current-user";
import { can } from "@/lib/auth/permissions";
import { listCustomers } from "@/lib/customers/service";
import { invoiceAnalytics } from "@/lib/invoices/analytics";
import { getInvoice, hasInvoices, INVOICE_SORTS, type InvoiceShow, pageInvoices } from "@/lib/invoices/service";
import { loadSettings } from "@/lib/page-data";
import { pageParam, sortParam } from "@/lib/paging";
import { paystackMode } from "@/lib/paystack/client";
import { aging } from "@/lib/statements/service";

/**
 * The Invoices page's parts (17.7): the list (a page with its sums), the analytics with who owes
 * (aging) inside them, each loading on its own. An invoice asked for in the address is read on its
 * own and opens in its sheet when it lands, never holding the list.
 */
type Props = { user: CurrentUser; today: string };
type Query = Record<string, string | string[] | undefined>;

/** Invoices a page of the list. */
const INVOICES_PAGE = 50;

/** Who owes, by customer and how late. */
export async function AgingPart({ user, today }: Props) {
  return <AgingPanel aging={await aging(user.businessId, today)} />;
}

/** Billed and collected over the period, and how fast it's paid, with who owes as its own part. */
export async function AnalyticsPart({
  user,
  today,
  period,
  owing,
}: Props & { period: PeriodRange; owing: React.ReactNode }) {
  return <InvoicesAnalytics data={await invoiceAnalytics(user.businessId, period, today)} owing={owing} />;
}

/** The period's invoices and every one still to be paid, a page at a time, with what a new one chooses from. */
export async function InvoicesPart({
  user,
  today,
  period,
  view,
  query,
  filters,
  openId,
  analytics,
}: Props & {
  period: PeriodRange;
  view: View;
  query: Query;
  filters: { show?: InvoiceShow; farm?: string; q?: string };
  openId?: string;
  analytics: React.ReactNode;
}) {
  const [invoices, anyInvoices, customers, settings] = await Promise.all([
    pageInvoices(
      user.businessId,
      {
        show: filters.show,
        farmId: filters.farm,
        q: filters.q,
        from: period.from,
        to: period.to,
        // A column's order from the address (`?sort=&dir=`), else newest first.
        sort: sortParam(query.sort, query.dir, INVOICE_SORTS),
      },
      { page: pageParam(query.page), size: INVOICES_PAGE },
      today,
    ),
    hasInvoices(user.businessId),
    listCustomers(user.businessId),
    loadSettings(user.businessId),
  ]);
  const canWrite = can(user.role, "invoice.write");
  const forCustomer = typeof query.new === "string" ? query.new : undefined;
  const orders = typeof query.orders === "string" ? query.orders.split(",").filter(Boolean) : undefined;
  return (
    <InvoicesBoard
      analytics={analytics}
      invoices={invoices}
      anyInvoices={anyInvoices}
      filters={filters}
      customers={customers
        .filter((c) => c.status === "active")
        .map((c) => ({ id: c.id, name: c.name, email: c.email }))}
      vatRateBps={settings.vatEnabled ? settings.vatRateBps : null}
      period={period}
      view={view}
      query={query}
      today={today}
      canWrite={canWrite}
      canPay={can(user.role, "payment.write")}
      simulated={paystackMode() === "simulated"}
      start={canWrite && forCustomer ? { customerId: forCustomer, orderIds: orders } : undefined}
      openInvoice={openId ? getInvoice(user.businessId, openId, today).catch(() => null) : null}
    />
  );
}
