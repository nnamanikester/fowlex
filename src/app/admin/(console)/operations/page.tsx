import { Suspense } from "react";
import type { Metadata } from "next";

import { EmailPanel, JobsPanel, MaintenancePanel, RolloutPanel, WebhooksPanel } from "./_components/operations-panels";
import { Allowed } from "../../_components/coming-soon";
import { PageTabs, readTab } from "@/components/kit/detail-layout";
import { PageHeader } from "@/components/kit/page-header";
import { requireAdminPage } from "@/lib/admin/guard";
import { canAdmin } from "@/lib/admin/permissions";

export const metadata: Metadata = { title: "Operations" };

const TABS = [
  { id: "jobs", label: "Jobs" },
  { id: "webhooks", label: "Webhooks" },
  { id: "email", label: "Email" },
  { id: "switches", label: "Notice and rollout" },
];

/**
 * How Fowlex itself is running (plan step 7.7): scheduled jobs and Run now, Paystack's webhooks and
 * replay, email delivery and bounces, the maintenance notice, and features tried with some
 * businesses first. Reading needs operations.read; changing, operations.run.
 */
export default function OperationsPage({ searchParams }: PageProps<"/admin/operations">) {
  return (
    <Allowed href="/operations">
      <Suspense>
        <Operations searchParams={searchParams} />
      </Suspense>
    </Allowed>
  );
}

async function Operations({ searchParams }: Pick<PageProps<"/admin/operations">, "searchParams">) {
  const [admin, params] = await Promise.all([requireAdminPage(), searchParams]);
  const tab = readTab(TABS, params.tab);
  const canRun = canAdmin(admin.role, "operations.run");
  return (
    <div className="space-y-6">
      <div className="space-y-4">
        <PageHeader
          title="Operations"
          description="What runs by itself, what Paystack and Resend tell Fowlex, and the switches that reach every business."
          className="pb-0"
        />
        <PageTabs tabs={TABS} tab={tab} path="/operations" />
      </div>
      {tab === "jobs" && <JobsPanel canRun={canRun} />}
      {tab === "webhooks" && <WebhooksPanel canRun={canRun} />}
      {tab === "email" && <EmailPanel />}
      {tab === "switches" && (
        <div className="space-y-6">
          <MaintenancePanel canRun={canRun} />
          <RolloutPanel canRun={canRun} />
        </div>
      )}
    </div>
  );
}
