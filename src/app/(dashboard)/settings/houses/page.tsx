import { Suspense } from "react";
import type { Metadata } from "next";

import { HousesPart } from "./_components/houses-part";
import { Part, TableSkeleton } from "@/components/kit";
import { requireUser } from "@/lib/auth/current-user";
import { ChooseFarm } from "@/components/choose-farm";
import { FarmTabs } from "@/components/farm-choice";
import { OnFarm } from "@/components/on-farm";
import { pageFarm } from "@/lib/farms/service";

export const metadata: Metadata = { title: "Houses" };

export default function HousesPage({ searchParams }: PageProps<"/settings/houses">) {
  return (
    <Suspense fallback={<TableSkeleton rows={3} />}>
      <Houses searchParams={searchParams} />
    </Suspense>
  );
}

async function Houses({ searchParams }: Pick<PageProps<"/settings/houses">, "searchParams">) {
  const signedIn = await requireUser();
  if (signedIn.noFarm) return <ChooseFarm what="houses" />;
  // While every farm is in view: one farm's houses at a time (?farm=), so a new house goes there.
  const { user, farms } = await pageFarm(signedIn, (await searchParams).farm);
  return (
    <>
      <FarmTabs farms={farms} current={user.farmId} what="houses" />
      <OnFarm farmId={farms ? user.farmId : null}>
        <Part fallback={<TableSkeleton rows={3} />} label="The houses">
          <HousesPart user={user} />
        </Part>
      </OnFarm>
    </>
  );
}
