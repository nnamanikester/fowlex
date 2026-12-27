import { Suspense } from "react";
import type { Metadata } from "next";

import { AgingPart, AnalyticsPart, InvoicesPart } from "./_components/invoices-parts";
import { PageSkeleton, RequirePermission } from "../_components/require-permission";
import { readView } from "@/components/analytics";
import { ListCardSkeleton, PageHeader, Part } from "@/components/kit";
import { readRange } from "@/lib/analytics/period";
import { requireUser } from "@/lib/auth/current-user";
import { isInvoiceShow } from "@/lib/invoices/service";
import { oneParam } from "@/lib/paging";
import { requestToday } from "@/lib/page-data";

export const metadata: Metadata = { title: "Invoices" };

export default function InvoicesPage({ searchParams }: PageProps<"/invoices">) {
  return (
    <RequirePermission permission="invoice.read">
      <PageHeader
        help="/invoices"
        title="Invoices"
        description="What's billed and collected, how fast customers pay and what's late: then every invoice."
      />
      <Suspense fallback={<PageSkeleton title={false} />}>
        <Invoices searchParams={searchParams} />
      </Suspense>
    </RequirePermission>
  );
}

async function Invoices({ searchParams }: Pick<PageProps<"/invoices">, "searchParams">) {
  const user = await requireUser();
  const today = await requestToday();
  const query = await searchParams;
  const period = readRange(query, today);
  const view = readView(query.view);
  const show = oneParam(query.show);
  const filters = { show: isInvoiceShow(show) ? show : undefined, farm: oneParam(query.farm), q: oneParam(query.q) };
  const part = { user, today };
  return (
    <Part fallback={<PageSkeleton title={false} />} label="The invoices">
      <InvoicesPart
        {...part}
        period={period}
        view={view}
        query={query}
        filters={filters}
        openId={oneParam(query.open)}
        analytics={
          view === "analytics" ? (
            <Part fallback={<PageSkeleton title={false} chart />} label="The invoices' analytics">
              <AnalyticsPart
                {...part}
                period={period}
                owing={
                  <Part fallback={<ListCardSkeleton rows={3} />} label="Who owes">
                    <AgingPart {...part} />
                  </Part>
                }
              />
            </Part>
          ) : undefined
        }
      />
    </Part>
  );
}
