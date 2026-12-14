import { Suspense } from "react";
import { connection } from "next/server";
import { Gauge } from "lucide-react";

import { EmptyState } from "@/components/kit/empty-state";
import { PageHeader } from "@/components/kit/page-header";
import { requireAdminPage } from "@/lib/admin/guard";

/** The console's home. The company's numbers (businesses, revenue, money held) come in phase 7. */
export default function AdminHomePage() {
  return (
    <Suspense>
      <Dashboard />
    </Suspense>
  );
}

async function Dashboard() {
  // Per request, never prerendered: the session's clock is read now.
  await connection();
  const admin = await requireAdminPage();
  return (
    <>
      <PageHeader title={`Welcome, ${admin.name.split(" ")[0]}`} description="Fowlex at a glance." />
      <EmptyState
        icon={<Gauge />}
        title="Coming in phase 7"
        description="Businesses, subscriptions, revenue and the money Fowlex holds will show here. Use the menu for what's ready now."
      />
    </>
  );
}
