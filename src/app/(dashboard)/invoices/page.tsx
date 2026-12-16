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
import { listInvoices } from "@/lib/invoices/service";
import { requestToday } from "@/lib/page-data";
import { readSettings } from "@/lib/settings/service";
import { aging } from "@/lib/statements/service";

export const metadata: Metadata = { title: "Invoices" };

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
  const [invoices, customers, settings, owed, data] = await Promise.all([
    listInvoices(user.businessId, { today: now }),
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
      openId={typeof params.open === "string" ? params.open : undefined}
      owing={<AgingPanel aging={owed} />}
    />
  );
}
