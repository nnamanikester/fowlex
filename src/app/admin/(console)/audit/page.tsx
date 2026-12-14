import type { Metadata } from "next";

import { AuditLog } from "./_components/audit-log";
import { Allowed } from "../../_components/coming-soon";
import { PageHeader } from "@/components/kit/page-header";

export const metadata: Metadata = { title: "Audit" };

/** Everything Fowlex's staff did in the console, and every sign-in: searchable, never editable. */
export default function AuditPage() {
  return (
    <Allowed href="/audit">
      <PageHeader
        title="Audit"
        description="Everything Fowlex staff did in the console, with the reason they gave, and every sign-in."
      />
      <AuditLog />
    </Allowed>
  );
}
