import { Suspense } from "react";
import type { Metadata } from "next";

import { DataRequestsBoard } from "./_components/data-requests-board";
import { Allowed } from "../../_components/coming-soon";
import { PageHeader } from "@/components/kit/page-header";
import { requireAdminPage } from "@/lib/admin/guard";
import { canAdmin } from "@/lib/admin/permissions";

export const metadata: Metadata = { title: "Data requests" };

/**
 * A business's requests about its data (plan step 7.9): a copy of everything it keeps, or its data
 * deleted, each handled here and recorded.
 */
export default function DataRequestsPage() {
  return (
    <Allowed href="/data-requests">
      <Suspense>
        <DataRequests />
      </Suspense>
    </Allowed>
  );
}

async function DataRequests() {
  const admin = await requireAdminPage();
  return (
    <div className="space-y-6">
      <PageHeader
        title="Data requests"
        description="When a business asks for a copy of everything it keeps on Fowlex, or for its data to be deleted: handled here, each one recorded."
      />
      <DataRequestsBoard
        canExport={canAdmin(admin.role, "data.export")}
        canDelete={canAdmin(admin.role, "data.delete")}
      />
    </div>
  );
}
