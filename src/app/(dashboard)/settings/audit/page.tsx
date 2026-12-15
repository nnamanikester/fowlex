import { Suspense } from "react";
import type { Metadata } from "next";

import { AuditTable } from "./_components/audit-table";
import { PageSkeleton } from "../../_components/require-permission";
import { RequireFeature } from "../../_components/require-feature";
import { loadAudit } from "@/lib/page-data";
import { requireUser } from "@/lib/auth/current-user";

export const metadata: Metadata = { title: "Audit log" };

export default function AuditPage() {
  return (
    <RequireFeature feature="audit_log">
      <Suspense fallback={<PageSkeleton />}>
        <Audit />
      </Suspense>
    </RequireFeature>
  );
}

async function Audit() {
  const actor = await requireUser();
  return <AuditTable rows={await loadAudit(actor)} />;
}
