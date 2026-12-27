import { ContractsBoard } from "./contracts-board";
import { TemplatesPanel } from "./templates-panel";
import type { View } from "@/components/analytics";
import type { PeriodRange } from "@/lib/analytics/period";
import type { CurrentUser } from "@/lib/auth/current-user";
import { can } from "@/lib/auth/permissions";
import { contractAnalytics, contractList, readContractFilters } from "@/lib/contracts/analytics";
import { countContracts, listTemplates, pageTemplates, usualTerms } from "@/lib/contracts/service";
import { CONTRACT_SORTS } from "@/lib/contracts/sorts";
import { listCustomers } from "@/lib/customers/service";
import { pageOfQuery, sortParam } from "@/lib/paging";

/** Contracts' parts (17.7): the board (its analysis or a page of the list) and the templates, each on its own. */
type Props = { user: CurrentUser; today: string; query: Record<string, string | string[] | undefined> };

export async function ContractsPart({ user, today, query, period, view }: Props & { period: PeriodRange; view: View }) {
  const filters = readContractFilters(query);
  const [analytics, list, count, customers, templates, usual] = await Promise.all([
    view === "analytics" ? contractAnalytics(user.businessId, period, today) : null,
    view === "list"
      ? contractList(user.businessId, {
          today,
          filters,
          ask: pageOfQuery(query),
          sort: sortParam(query.sort, query.dir, CONTRACT_SORTS),
        })
      : null,
    countContracts(user.businessId),
    listCustomers(user.businessId),
    listTemplates(user.businessId),
    usualTerms(user.businessId),
  ]);
  return (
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
      today={today}
      canWrite={can(user.role, "contract.write")}
    />
  );
}

/** A page of the templates, under the list. */
export async function TemplatesPart({ user, query }: Omit<Props, "today">) {
  const kept = await pageTemplates(user.businessId, pageOfQuery(query, { key: "templates", size: 20 }));
  return <TemplatesPanel templates={kept} canWrite={can(user.role, "contract.write")} />;
}
