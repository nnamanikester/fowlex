import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { CustomerDetail } from "./_components/customer-detail";
import { ContractsPart, InvoicesPart, OrdersPart } from "./_components/customer-parts";
import { StatementPanel } from "./_components/statement-panel";
import { INVOICES_LIST_PAGE } from "../../invoices/_components/invoices-list";
import { RequirePermission } from "../../_components/require-permission";
import { DetailSkeleton, Part, TableSkeleton } from "@/components/kit";
import { requireUser } from "@/lib/auth/current-user";
import { can } from "@/lib/auth/permissions";
import { getCustomer } from "@/lib/customers/service";
import { requestToday } from "@/lib/page-data";
import { pageParam } from "@/lib/paging";

export const metadata: Metadata = { title: "Customer" };

export default function CustomerPage({ params, searchParams }: PageProps<"/customers/[id]">) {
  return (
    <RequirePermission permission="customer.read">
      <Suspense fallback={<DetailSkeleton />}>
        <Customer params={params} searchParams={searchParams} />
      </Suspense>
    </RequirePermission>
  );
}

/** A customer (17.6): who they are first, then their invoices, orders and contracts as each loads. */
async function Customer({ params, searchParams }: Pick<PageProps<"/customers/[id]">, "params" | "searchParams">) {
  const user = await requireUser();
  const today = await requestToday();
  const { id } = await params;
  const query = await searchParams;
  const customer = await getCustomer(user.businessId, id);
  if (!customer) notFound();
  const part = { user, customer, today };
  return (
    <CustomerDetail customer={customer} canWrite={can(user.role, "customer.write")}>
      {can(user.role, "invoice.read") && (
        <Part fallback={<TableSkeleton rows={4} />} label="Their invoices">
          <InvoicesPart {...part} page={pageParam(query[INVOICES_LIST_PAGE])} />
        </Part>
      )}
      {can(user.role, "sales.read") && (
        <Part fallback={<TableSkeleton rows={4} />} label="Their orders">
          <OrdersPart {...part} />
        </Part>
      )}
      {can(user.role, "contract.read") && !customer.walkIn && (
        <Part fallback={<TableSkeleton rows={3} />} label="Their contracts">
          <ContractsPart {...part} />
        </Part>
      )}
      {can(user.role, "invoice.read") && (
        <StatementPanel
          customerId={customer.id}
          hasEmail={!!customer.email}
          today={today}
          canSend={can(user.role, "invoice.write")}
        />
      )}
    </CustomerDetail>
  );
}
