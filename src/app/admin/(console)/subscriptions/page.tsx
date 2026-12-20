import { Suspense } from "react";
import type { Metadata } from "next";
import { connection } from "next/server";

import { SubscriptionsDesk } from "./_components/subscriptions-desk";
import { Allowed } from "../../_components/coming-soon";
import { requireAdminPage } from "@/lib/admin/guard";
import { canAdmin } from "@/lib/admin/permissions";

export const metadata: Metadata = { title: "Subscriptions" };

/**
 * Every subscription (subscription.change or payments.read): views, filters, the revenue of what's
 * shown, each one beside the list, changes to many at once, and the next 30 days' renewals.
 */
export default function SubscriptionsPage() {
  return (
    <Allowed href="/subscriptions">
      <Suspense>
        <Desk />
      </Suspense>
    </Allowed>
  );
}

async function Desk() {
  await connection();
  const admin = await requireAdminPage();
  return (
    <SubscriptionsDesk
      canChange={canAdmin(admin.role, "subscription.change")}
      canRefund={canAdmin(admin.role, "refund.issue")}
      canCheck={canAdmin(admin.role, "payments.check")}
    />
  );
}
