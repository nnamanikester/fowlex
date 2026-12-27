import { Suspense } from "react";
import { redirect } from "next/navigation";
import type { Metadata } from "next";

import { ContractsPart, TemplatesPart } from "./_components/contracts-parts";
import { PageSkeleton, RequirePermission } from "../_components/require-permission";
import { RequireFeature } from "../_components/require-feature";
import { readView } from "@/components/analytics";
import { PageHeader, Part } from "@/components/kit";
import { requireUser } from "@/lib/auth/current-user";
import { readRange } from "@/lib/analytics/period";
import { hasFeature } from "@/lib/plans/guard";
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
        <Suspense fallback={<PageSkeleton title={false} />}>
          <Contracts searchParams={searchParams} />
        </Suspense>
      </RequireFeature>
    </RequirePermission>
  );
}

async function Contracts({ searchParams }: Pick<PageProps<"/contracts">, "searchParams">) {
  const user = await requireUser();
  const today = await requestToday();
  const query = await searchParams;
  // Old links (emails, bookmarks) opened a contract on this page: it has its own now.
  if (typeof query.open === "string") redirect(`/contracts/${query.open}`);
  // Without analytics in the plan, the list is the page.
  const view = (await hasFeature(user.businessId, "analytics")) ? readView(query.view) : "list";
  return (
    <div className="space-y-5">
      <Part fallback={<PageSkeleton title={false} />} label="The contracts">
        <ContractsPart user={user} today={today} query={query} period={readRange(query, today)} view={view} />
      </Part>
      {view === "list" && (
        <Part fallback={null} label="The templates">
          <TemplatesPart user={user} query={query} />
        </Part>
      )}
    </div>
  );
}
