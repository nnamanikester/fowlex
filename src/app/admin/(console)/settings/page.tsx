import { Suspense } from "react";
import type { Metadata } from "next";
import { connection } from "next/server";

import { BillingSettings } from "./_components/billing-settings";
import { FeeSettings } from "./_components/fee-settings";
import { SlaSettings, SupportSettings } from "./_components/support-settings";
import { Allowed } from "../../_components/coming-soon";
import { PageHeader } from "@/components/kit";
import { requireAdminPage } from "@/lib/admin/guard";
import { canAdmin } from "@/lib/admin/permissions";

export const metadata: Metadata = { title: "Settings" };

/**
 * Fowlex's billing settings (VAT, the company's details on invoices, the grace days) and what's
 * charged on money (Paystack's fees, Fowlex's charge per plan), both plans.edit; and how businesses
 * reach support (support.reply). Each role sees the parts it may change.
 */
export default function SettingsPage() {
  return (
    <Allowed href="/settings">
      <Suspense>
        <Settings />
      </Suspense>
    </Allowed>
  );
}

async function Settings() {
  await connection();
  const admin = await requireAdminPage();
  const billing = canAdmin(admin.role, "plans.edit");
  return (
    <div className="space-y-10">
      {billing ? (
        <BillingSettings />
      ) : (
        <PageHeader title="Settings" description="How businesses reach Fowlex's support from the app." />
      )}
      {canAdmin(admin.role, "support.reply") && <SupportSettings />}
      {canAdmin(admin.role, "support.reply") && <SlaSettings />}
      {billing && (
        <section aria-label="Fees" className="space-y-4">
          <h2 className="text-lg font-bold text-fg-heading">Fees</h2>
          <FeeSettings />
        </section>
      )}
    </div>
  );
}
