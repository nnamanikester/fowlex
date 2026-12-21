import { Suspense } from "react";
import type { Metadata } from "next";

import { AgingPanel } from "./_components/aging-panel";
import { InvoicesBoard } from "./_components/invoices-board";
import { PageSkeleton, RequirePermission } from "../_components/require-permission";
import { readView } from "@/components/analytics";
import { PageHeader } from "@/components/kit";
import { readRange } from "@/lib/analytics/period";
import { invoiceAnalytics } from "@/lib/invoices/analytics";
import { requireUser } from "@/lib/auth/current-user";
import { paystackMode } from "@/lib/paystack/client";
import { can } from "@/lib/auth/permissions";
import { listCustomers } from "@/lib/customers/service";
import { getInvoice, hasInvoices, INVOICE_SORTS, isInvoiceShow, pageInvoices } from "@/lib/invoices/service";
import { oneParam, pageParam, sortParam } from "@/lib/paging";
import { requestToday } from "@/lib/page-data";
import { readSettings } from "@/lib/settings/service";
import { aging } from "@/lib/statements/service";

export const metadata: Metadata = { title: "Invoices" };

/** Invoices a page. */
const INVOICES_PAGE = 50;

export default function InvoicesPage({ searchParams }: PageProps<"/invoices">) {
  return (
    <RequirePermission permission="invoice.read">
      <PageHeader
        help="/invoices"
        title="Invoices"
        description="What's billed and collected, how fast customers pay and what's late: then every invoice."
      />
      <Suspense fallback={<PageSkeleton />}>
        <Invoices searchParams={searchParams} />
      </Suspense>
    </RequirePermission>
  );
}

async function Invoices({ searchParams }: Pick<PageProps<"/invoices">, "searchParams">) {
  const user = await requireUser();
  const now = await requestToday();
  const params = await searchParams;
  const period = readRange(params, now);
  const show = oneParam(params.show);
  const filters = { show: isInvoiceShow(show) ? show : undefined, farm: oneParam(params.farm), q: oneParam(params.q) };
  const openId = oneParam(params.open);
  const [invoices, anyInvoices, opened, customers, settings, owed, data] = await Promise.all([
    // The period's invoices and every one still to be paid, a page at a time.
    pageInvoices(
      user.businessId,
      {
        show: filters.show,
        farmId: filters.farm,
        q: filters.q,
        from: period.from,
        to: period.to,
        // A column's order from the address (`?sort=&dir=`), else newest first.
        sort: sortParam(params.sort, params.dir, INVOICE_SORTS),
      },
      { page: pageParam(params.page), size: INVOICES_PAGE },
      now,
    ),
    hasInvoices(user.businessId),
    openId ? getInvoice(user.businessId, openId, now) : null,
    listCustomers(user.businessId),
    readSettings(user.businessId),
    aging(user.businessId, now),
    invoiceAnalytics(user.businessId, period, now),
  ]);
  const canWrite = can(user.role, "invoice.write");
  const forCustomer = typeof params.new === "string" ? params.new : undefined;
  const orders = typeof params.orders === "string" ? params.orders.split(",").filter(Boolean) : undefined;
  return (
    <InvoicesBoard
      data={data}
      invoices={invoices}
      anyInvoices={anyInvoices}
      filters={filters}
      customers={customers
        .filter((c) => c.status === "active")
        .map((c) => ({ id: c.id, name: c.name, email: c.email }))}
      vatRateBps={settings.vatEnabled ? settings.vatRateBps : null}
      period={period}
      view={readView(params.view)}
      query={params}
      today={now}
      canWrite={canWrite}
      canPay={can(user.role, "payment.write")}
      simulated={paystackMode() === "simulated"}
      start={canWrite && forCustomer ? { customerId: forCustomer, orderIds: orders } : undefined}
      openInvoice={opened}
      owing={<AgingPanel aging={owed} />}
    />
  );
}
