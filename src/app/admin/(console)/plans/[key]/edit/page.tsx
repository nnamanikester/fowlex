import { Suspense } from "react";
import type { Metadata } from "next";
import { connection } from "next/server";
import { notFound } from "next/navigation";

import { PlanEditor } from "../../_components/plan-editor";
import { Allowed } from "../../../../_components/coming-soon";
import { requireAdminPage } from "@/lib/admin/guard";
import { canAdmin } from "@/lib/admin/permissions";

export const metadata: Metadata = { title: "Edit plan" };

/** The plan editor, for staff with plans.edit; anyone else is told there's no such page. */
export default function EditPlanPage({ params }: PageProps<"/admin/plans/[key]/edit">) {
  return (
    <Allowed href="/plans">
      <Suspense>
        <Edit params={params} />
      </Suspense>
    </Allowed>
  );
}

async function Edit({ params }: Pick<PageProps<"/admin/plans/[key]/edit">, "params">) {
  await connection();
  const [admin, { key }] = await Promise.all([requireAdminPage(), params]);
  if (!canAdmin(admin.role, "plans.edit")) notFound();
  return <PlanEditor planKey={key} />;
}
