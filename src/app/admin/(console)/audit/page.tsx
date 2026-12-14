import { Suspense } from "react";
import type { Metadata } from "next";
import { connection } from "next/server";

import { AuditLog } from "./_components/audit-log";
import { PageHeader } from "@/components/kit/page-header";
import { requireAdminPagePermission } from "@/lib/admin/guard";

export const metadata: Metadata = { title: "Audit" };

/** Everything Fowlex's staff did in the console, and every sign-in: searchable, never editable. */
export default function AuditPage() {
  return (
    <>
      <PageHeader
        title="Audit"
        description="Everything Fowlex staff did in the console, with the reason they gave, and every sign-in."
      />
      <Suspense>
        <Allowed />
      </Suspense>
    </>
  );
}

async function Allowed() {
  await connection();
  await requireAdminPagePermission("audit.read");
  return <AuditLog />;
}
