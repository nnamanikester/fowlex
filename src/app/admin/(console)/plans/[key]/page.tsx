import { Suspense } from "react";
import type { Metadata } from "next";
import { connection } from "next/server";

import { PlanRecord } from "../_components/plan-record";
import { Allowed } from "../../../_components/coming-soon";
import { requireAdminPage } from "@/lib/admin/guard";
import { canAdmin } from "@/lib/admin/permissions";

export const metadata: Metadata = { title: "Plan" };

/** One plan: what it includes and costs, who's on it, its versions and its history. */
export default function PlanPage({ params }: PageProps<"/admin/plans/[key]">) {
  return (
    <Allowed href="/plans">
      <Suspense>
        <Plan params={params} />
      </Suspense>
    </Allowed>
  );
}

async function Plan({ params }: Pick<PageProps<"/admin/plans/[key]">, "params">) {
  await connection();
  const [admin, { key }] = await Promise.all([requireAdminPage(), params]);
  return <PlanRecord planKey={key} canEdit={canAdmin(admin.role, "plans.edit")} />;
}
