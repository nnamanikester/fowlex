import { Suspense } from "react";
import { connection } from "next/server";

import { PageHeader } from "@/components/kit/page-header";
import { requireAdminPage } from "@/lib/admin/guard";

/** The console's home. The company's numbers come in phase 7. */
export default function AdminHomePage() {
  return (
    <Suspense>
      <Welcome />
    </Suspense>
  );
}

async function Welcome() {
  // Per request, never prerendered: the session's clock is read now.
  await connection();
  const admin = await requireAdminPage();
  return <PageHeader title={`Welcome, ${admin.name}`} description="You're signed in to Fowlex Admin." />;
}
