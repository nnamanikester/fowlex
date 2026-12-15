import { Suspense } from "react";
import type { Metadata } from "next";
import { connection } from "next/server";

import { BusinessPage } from "../_components/business-page";
import { Allowed } from "../../../_components/coming-soon";
import { requireAdminPage } from "@/lib/admin/guard";
import { canAdmin } from "@/lib/admin/permissions";

export const metadata: Metadata = { title: "Business" };

/**
 * One business in the console. Built from sections, each its own panel: Billing, and Features and
 * limits; its farms, wallet, people and more join it in phase 7.
 */
export default function BusinessDetailPage({ params }: PageProps<"/admin/businesses/[id]">) {
  return (
    <Allowed href="/businesses">
      <Suspense>
        <Business params={params} />
      </Suspense>
    </Allowed>
  );
}

async function Business({ params }: Pick<PageProps<"/admin/businesses/[id]">, "params">) {
  await connection();
  const admin = await requireAdminPage();
  const { id } = await params;
  return (
    <BusinessPage
      businessId={id}
      canOverride={canAdmin(admin.role, "features.override")}
      canDeal={canAdmin(admin.role, "deal.create")}
      canChange={canAdmin(admin.role, "subscription.change")}
      canDelete={canAdmin(admin.role, "data.delete")}
      canSuspend={canAdmin(admin.role, "business.suspend")}
      canRefund={canAdmin(admin.role, "refund.issue")}
      canCheck={canAdmin(admin.role, "payments.check")}
    />
  );
}
