import { Suspense } from "react";
import type { Metadata } from "next";

import { CustomersBoard } from "./_components/customers-board";
import { PageSkeleton, RequirePermission } from "../_components/require-permission";
import { readView } from "@/components/analytics";
import { PageHeader } from "@/components/kit";
import { requireUser } from "@/lib/auth/current-user";
import { can } from "@/lib/auth/permissions";
import { readRange } from "@/lib/analytics/period";
import { customerAnalytics, customerListOf, customerSums, pageCustomerRows } from "@/lib/customers/analytics";
import { pageParam } from "@/lib/paging";
import { requestToday } from "@/lib/page-data";
import { readSettings } from "@/lib/settings/service";

/** Customers a page of the list. */
const CUSTOMERS_PAGE = 50;

export const metadata: Metadata = { title: "Customers" };

export default function CustomersPage({ searchParams }: PageProps<"/customers">) {
  return (
    <RequirePermission permission="customer.read">
      <PageHeader
        help="/customers"
        title="Customers"
        description="Who buys, how much and how often, how fast they pay and who owes: then every customer."
      />
      <Suspense fallback={<PageSkeleton />}>
        <Customers searchParams={searchParams} />
      </Suspense>
    </RequirePermission>
  );
}

async function Customers({ searchParams }: Pick<PageProps<"/customers">, "searchParams">) {
  const query = await searchParams;
  const user = await requireUser();
  const today = await requestToday();
  const period = readRange(query, today);
  // The list's filters and order, in the address: active customers unless `status=all` or `archived`.
  const filters = customerListOf(query);
  const [data, page, sums, settings] = await Promise.all([
    customerAnalytics(user.businessId, period, today),
    pageCustomerRows(user.businessId, filters, { page: pageParam(query.page), size: CUSTOMERS_PAGE }, period, today),
    // The totals row: every customer the filters match, not the page.
    customerSums(user.businessId, filters, period, today),
    readSettings(user.businessId),
  ]);
  return (
    <CustomersBoard
      data={data}
      list={{ ...page, sums }}
      period={period}
      view={readView(query.view)}
      query={query}
      defaultTermsDays={settings.paymentTermsDays}
      canWrite={can(user.role, "customer.write")}
      seesMoney={can(user.role, "invoice.read")}
    />
  );
}
