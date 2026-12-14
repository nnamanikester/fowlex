import { Suspense } from "react";
import type { Metadata } from "next";

import { HousesManager } from "./_components/houses-manager";
import { PageSkeleton } from "../../_components/require-permission";
import { requireUser } from "@/lib/auth/current-user";
import { loadHouses, loadSettings } from "@/lib/page-data";
import { ChooseFarm } from "@/components/choose-farm";
import { FarmTabs } from "@/components/farm-choice";
import { OnFarm } from "@/components/on-farm";
import { pageFarm } from "@/lib/farms/service";

export const metadata: Metadata = { title: "Houses" };

export default function HousesPage({ searchParams }: PageProps<"/settings/houses">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Houses searchParams={searchParams} />
    </Suspense>
  );
}

async function Houses({ searchParams }: Pick<PageProps<"/settings/houses">, "searchParams">) {
  const signedIn = await requireUser();
  if (signedIn.noFarm) return <ChooseFarm what="houses" />;
  // While every farm is in view: one farm's houses at a time (?farm=), so a new house goes there.
  const { user: actor, farms } = await pageFarm(signedIn, (await searchParams).farm);
  const [houses, settings] = await Promise.all([loadHouses(actor.farmId), loadSettings(actor.businessId)]);
  return (
    <>
      <FarmTabs farms={farms} current={actor.farmId} what="houses" />
      <OnFarm farmId={farms ? actor.farmId : null}>
        <HousesManager key={actor.farmId} houses={houses} density={settings.stockingDensity} />
      </OnFarm>
    </>
  );
}
