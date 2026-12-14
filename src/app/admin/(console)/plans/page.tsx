import { Suspense } from "react";
import type { Metadata } from "next";
import { connection } from "next/server";

import { PlansManager } from "./_components/plans-manager";
import { Allowed } from "../../_components/coming-soon";
import { requireAdminPage } from "@/lib/admin/guard";
import { canAdmin } from "@/lib/admin/permissions";

export const metadata: Metadata = { title: "Plans" };

/** The plans businesses choose from. Billing reads them; staff with plans.edit change them. */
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
  return <PlansManager canEdit={canAdmin(admin.role, "plans.edit")} />;
}
