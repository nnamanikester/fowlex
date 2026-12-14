import type { Metadata } from "next";

import { BillingSettings } from "./_components/billing-settings";
import { Allowed } from "../../_components/coming-soon";

export const metadata: Metadata = { title: "Settings" };

/** Fowlex's billing settings: VAT, the company's details on invoices, the grace days (plans.edit). */
export default function SettingsPage() {
  return (
    <Allowed href="/settings">
      <BillingSettings />
    </Allowed>
  );
}
