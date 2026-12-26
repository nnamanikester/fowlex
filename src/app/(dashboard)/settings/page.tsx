import { Suspense } from "react";
import type { Metadata } from "next";

import { ExportPanel } from "./_components/export-panel";
import { BusinessSettings } from "./_components/business-settings";
import { PageSkeleton } from "../_components/require-permission";
import { requireUser } from "@/lib/auth/current-user";
import { loadSettings } from "@/lib/page-data";

export const metadata: Metadata = { title: "Settings" };

export default function SettingsPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <General />
    </Suspense>
  );
}

async function General() {
  const actor = await requireUser();
  return (
    <div className="space-y-6">
      <BusinessSettings initial={await loadSettings(actor.businessId)} />
      <ExportPanel />
    </div>
  );
}
