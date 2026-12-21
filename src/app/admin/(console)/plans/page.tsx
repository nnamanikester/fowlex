import { Suspense } from "react";
import type { Metadata } from "next";
import { connection } from "next/server";

import { PlansCatalog } from "./_components/plans-catalog";
import { Allowed } from "../../_components/coming-soon";
import { requireAdminPage } from "@/lib/admin/guard";
import { canAdmin } from "@/lib/admin/permissions";

export const metadata: Metadata = { title: "Plans" };

/** The plans catalog: what each plan earns and who's on it, and the feature matrix. Billing reads; plans.edit changes. */
export default function PlansPage() {
  return (
    <Allowed href="/plans">
      <Suspense>
        <Plans />
      </Suspense>
    </Allowed>
  );
}

async function Plans() {
  await connection();
  const admin = await requireAdminPage();
  return <PlansCatalog canEdit={canAdmin(admin.role, "plans.edit")} />;
}
