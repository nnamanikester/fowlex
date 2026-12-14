import { Suspense } from "react";
import type { Metadata } from "next";

import { HousesManager } from "./_components/houses-manager";
import { PageSkeleton } from "../../_components/require-permission";
import { requireUser } from "@/lib/auth/current-user";
import { loadHouses, loadSettings } from "@/lib/page-data";
import { FarmFirst } from "@/components/choose-farm";

export const metadata: Metadata = { title: "Houses" };

export default function HousesPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Houses />
    </Suspense>
  );
}

async function Houses() {
  const actor = await requireUser();
  if (actor.allFarms || actor.noFarm) return <FarmFirst title="Houses" what="houses" />;
  const [houses, settings] = await Promise.all([loadHouses(actor.farmId), loadSettings(actor.businessId)]);
  return <HousesManager houses={houses} density={settings.stockingDensity} />;
}
