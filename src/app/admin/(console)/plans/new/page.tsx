import { Suspense } from "react";
import type { Metadata } from "next";
import { connection } from "next/server";
import { notFound } from "next/navigation";

import { PlanEditor } from "../_components/plan-editor";
import { Allowed } from "../../../_components/coming-soon";
import { requireAdminPage } from "@/lib/admin/guard";
import { canAdmin } from "@/lib/admin/permissions";

export const metadata: Metadata = { title: "Add a plan" };

/** A new plan, for staff with plans.edit. */
export default function NewPlanPage() {
  return (
    <Allowed href="/plans">
      <Suspense>
        <New />
      </Suspense>
    </Allowed>
  );
}

async function New() {
  await connection();
  const admin = await requireAdminPage();
  if (!canAdmin(admin.role, "plans.edit")) notFound();
  return <PlanEditor planKey={null} />;
}
