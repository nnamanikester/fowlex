import { Suspense } from "react";
import { redirect } from "next/navigation";
import type { Metadata } from "next";

import { ContractsBoard } from "./_components/contracts-board";
import { TemplatesPanel } from "./_components/templates-panel";
import { PageSkeleton, RequirePermission } from "../_components/require-permission";
import { RequireFeature } from "../_components/require-feature";
import { readView } from "@/components/analytics";
import { PageHeader } from "@/components/kit";
import { requireUser } from "@/lib/auth/current-user";
import { can } from "@/lib/auth/permissions";
import { readRange } from "@/lib/analytics/period";
import { contractAnalytics, contractList, readContractFilters } from "@/lib/contracts/analytics";
import { countContracts, listTemplates, pageTemplates, usualTerms } from "@/lib/contracts/service";
import { pageOfQuery, sortParam } from "@/lib/paging";
import { CONTRACT_SORTS } from "@/lib/contracts/sorts";
import { hasFeature } from "@/lib/plans/guard";
import { listCustomers } from "@/lib/customers/service";
import { requestToday } from "@/lib/page-data";

export const metadata: Metadata = { title: "Contracts" };

export default function ContractsPage({ searchParams }: PageProps<"/contracts">) {
  return (
    <RequirePermission permission="contract.read">
      <RequireFeature feature="contracts">
        <PageHeader
          help="/contracts"
          title="Contracts"
          description="Who is keeping to what was agreed, what's at risk and what's due for renewal: then every contract."
        />
        <Suspense fallback={<PageSkeleton />}>
          <Contracts searchParams={searchParams} />
        </Suspense>
      </RequireFeature>
    </RequirePermission>
  );
}

async function Contracts({ searchParams }: Pick<PageProps<"/contracts">, "searchParams">) {
  const user = await requireUser();
  const now = await requestToday();
  const query = await searchParams;
  // Old links (emails, bookmarks) opened a contract on this page: it has its own now.
  if (typeof query.open === "string") redirect(`/contracts/${query.open}`);
  const period = readRange(query, now);
  // Without analytics in the plan, the list is the page.
  const view = (await hasFeature(user.businessId, "analytics")) ? readView(query.view) : "list";
  const filters = readContractFilters(query);
  // The analysis, or a page of the list and a page of the templates: what the view shows.
  const [analytics, list, count, customers, templates, kept, usual] = await Promise.all([
    view === "analytics" ? contractAnalytics(user.businessId, period, now) : null,
    view === "list"
      ? contractList(user.businessId, {
          today: now,
          filters,
          ask: pageOfQuery(query),
          sort: sortParam(query.sort, query.dir, CONTRACT_SORTS),
        })
      : null,
    countContracts(user.businessId),
    listCustomers(user.businessId),
    listTemplates(user.businessId),
    view === "list" ? pageTemplates(user.businessId, pageOfQuery(query, { key: "templates", size: 20 })) : null,
    usualTerms(user.businessId),
  ]);
  const canWrite = can(user.role, "contract.write");
  return (
    <div className="space-y-5">
      <ContractsBoard
        analytics={analytics}
        list={list}
        count={count}
        filters={filters}
        period={period}
        view={view}
        query={query}
        customers={customers.filter((c) => c.status === "active" && !c.walkIn)}
        templates={templates}
        usual={usual}
        today={now}
        canWrite={canWrite}
      />
      {kept && <TemplatesPanel templates={kept} canWrite={canWrite} />}
    </div>
  );
}
