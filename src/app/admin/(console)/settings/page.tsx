import { Suspense } from "react";
import type { Metadata } from "next";

import { SettingsDesk } from "./_components/settings-desk";
import { Allowed } from "../../_components/coming-soon";

export const metadata: Metadata = { title: "Settings" };

/**
 * Fowlex's own settings (plans.edit or support.reply): sections down the side, each saved on its
 * own with a reason, every value showing who changed it last, and each section's history.
 */
export default function SettingsPage() {
  return (
    <Allowed href="/settings">
      <Suspense>
        <SettingsDesk />
      </Suspense>
    </Allowed>
  );
}
