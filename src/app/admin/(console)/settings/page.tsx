import type { Metadata } from "next";

import { BillingSettings } from "./_components/billing-settings";
import { FeeSettings } from "./_components/fee-settings";
import { Allowed } from "../../_components/coming-soon";

export const metadata: Metadata = { title: "Settings" };

/**
 * Fowlex's billing settings (VAT, the company's details on invoices, the grace days) and what's
 * charged on money (Paystack's fees, Fowlex's charge per plan). Both plans.edit.
 */
export default function SettingsPage() {
  return (
    <Allowed href="/settings">
      <div className="space-y-10">
        <BillingSettings />
        <section aria-label="Fees" className="space-y-4">
          <h2 className="text-lg font-bold text-fg-heading">Fees</h2>
          <FeeSettings />
        </section>
      </div>
    </Allowed>
  );
}
