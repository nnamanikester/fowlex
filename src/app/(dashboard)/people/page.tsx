import { Suspense } from "react";
import type { Metadata } from "next";

import { PeopleBoard } from "./_components/people-board";
import { PeopleTabs } from "./_components/people-tabs";
import { PageSkeleton, RequirePermission } from "../_components/require-permission";
import { PageHeader } from "@/components/kit";
import { requireUser } from "@/lib/auth/current-user";
import { can } from "@/lib/auth/permissions";
import { loadBatches, requestToday } from "@/lib/page-data";
import { pageOfQuery } from "@/lib/paging";
import { advanceBalances } from "@/lib/people/advances";
import { pageEmployees, peopleSummary } from "@/lib/people/service";

export const metadata: Metadata = { title: "People" };

export default function PeoplePage({ searchParams }: PageProps<"/people">) {
  return (
    <RequirePermission permission="people.read">
      <PageHeader
        help="/people"
        title="People"
        description="Who works on the farm, how they're paid, and their bank accounts."
      />
      <PeopleTabs current="people" />
      <Suspense fallback={<PageSkeleton />}>
        <People searchParams={searchParams} />
      </Suspense>
    </RequirePermission>
  );
}

async function People({ searchParams }: Pick<PageProps<"/people">, "searchParams">) {
  const query = await searchParams;
  const user = await requireUser();
  const now = await requestToday();
  const showLeft = query.left === "1";
  const [employees, summary, batches] = await Promise.all([
    pageEmployees(user.businessId, pageOfQuery(query), { left: showLeft }),
    peopleSummary(user.businessId),
    loadBatches(user.farmId),
  ]);
  const owing = await advanceBalances(
    user.businessId,
    employees.rows.map((e) => e.id),
  );
  return (
    <PeopleBoard
      employees={employees}
      summary={summary}
      showLeft={showLeft}
      owing={owing}
      batches={batches.filter((b) => b.phase !== "closed").map((b) => ({ id: b.id, code: b.code }))}
      today={now}
      canWrite={can(user.role, "people.write")}
      canInvite={can(user.role, "settings.manage")}
    />
  );
}
