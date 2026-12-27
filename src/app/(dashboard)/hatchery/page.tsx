import { Suspense } from "react";
import type { Metadata } from "next";

import { PageSkeleton, RequirePermission } from "../_components/require-permission";
import { RequireFeature } from "../_components/require-feature";
import { HatcheryPart } from "./_components/hatchery-parts";
import { readView } from "@/components/analytics";
import { PageHeader, Part } from "@/components/kit";
import { readRange } from "@/lib/analytics/period";
import { requireUser } from "@/lib/auth/current-user";
import { requestToday } from "@/lib/page-data";
import { FarmFirst } from "@/components/choose-farm";
import { FarmTabs } from "@/components/farm-choice";
import { OnFarm } from "@/components/on-farm";
import { pageFarm } from "@/lib/farms/service";

export const metadata: Metadata = { title: "Hatchery" };

export default function HatcheryPage({ searchParams }: PageProps<"/hatchery">) {
  return (
    <RequirePermission permission="batch.read">
      <RequireFeature feature="hatchery">
        <PageHeader
          help="/hatchery"
          title="Hatchery"
          description="Eggs set and chicks hatched, how well and at what cost, and what's coming up: then every setting."
        />
        <Suspense fallback={<PageSkeleton cards={0} chart title={false} />}>
          <Hatchery searchParams={searchParams} />
        </Suspense>
      </RequireFeature>
    </RequirePermission>
  );
}

async function Hatchery({ searchParams }: Pick<PageProps<"/hatchery">, "searchParams">) {
  const signedIn = await requireUser();
  if (signedIn.noFarm) return <FarmFirst title="Hatchery" what="hatchery" />;
  const today = await requestToday();
  const query = await searchParams;
  // Every farm in view: one farm's hatchery, chosen here, without leaving every farm; what's set
  // or added goes to it.
  const { user, farms } = await pageFarm(signedIn, query.farm);
  return (
    <OnFarm farmId={user.farmId}>
      <FarmTabs farms={farms} current={user.farmId} what="hatchery" />
      <Part fallback={<PageSkeleton cards={0} chart title={false} />} label="The hatchery">
        <HatcheryPart
          user={user}
          today={today}
          period={readRange(query, today)}
          view={readView(query.view)}
          query={query}
        />
      </Part>
    </OnFarm>
  );
}
