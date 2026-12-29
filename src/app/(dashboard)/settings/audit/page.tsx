import { Suspense } from "react";
import type { Metadata } from "next";

import { AuditPart } from "./_components/audit-part";
import { Part, TableSkeleton } from "@/components/kit";
import { RequireFeature } from "../../_components/require-feature";
import { requireUser } from "@/lib/auth/current-user";

export const metadata: Metadata = { title: "Audit log" };

export default function AuditPage() {
  return (
    <RequireFeature feature="audit_log">
      <Suspense fallback={<TableSkeleton rows={8} />}>
        <Audit />
      </Suspense>
    </RequireFeature>
  );
}

async function Audit() {
  const user = await requireUser();
  return (
    <Part fallback={<TableSkeleton rows={8} />} label="The audit log">
      <AuditPart user={user} />
    </Part>
  );
}
