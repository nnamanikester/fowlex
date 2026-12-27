import { Suspense } from "react";
import type { Metadata } from "next";

import { HatcheryDuePart, LogPart } from "./_components/log-parts";
import { LogSkeleton } from "./_components/log-skeleton";
import { RequirePermission } from "../_components/require-permission";
import { PageHeader, Part } from "@/components/kit";
import { requireUser } from "@/lib/auth/current-user";
import { requestToday } from "@/lib/page-data";
import { FarmFirst } from "@/components/choose-farm";
import { FarmTabs } from "@/components/farm-choice";
import { OnFarm } from "@/components/on-farm";
import { pageFarm } from "@/lib/farms/service";

export const metadata: Metadata = { title: "Daily log" };

export default function LogPage({ searchParams }: PageProps<"/log">) {
  return (
    <RequirePermission permission="log.write">
      <PageHeader help="/log" title="Daily log" description="How the birds are, and anything given or used." />
      <Suspense fallback={<LogSkeleton />}>
        <Log searchParams={searchParams} />
      </Suspense>
    </RequirePermission>
  );
}

async function Log({ searchParams }: Pick<PageProps<"/log">, "searchParams">) {
  const signedIn = await requireUser();
  if (signedIn.noFarm) return <FarmFirst title="Daily log" what="daily log" />;
  // Every farm in view: the log asks which farm first (their first, to start), and what's logged
  // goes there, without leaving every farm.
  const { user, farms } = await pageFarm(signedIn, (await searchParams).farm);
  const today = await requestToday();
  return (
    <OnFarm farmId={user.farmId}>
      <FarmTabs farms={farms} current={user.farmId} what="daily log" />
      <Part fallback={null} label="The hatchery's work today">
        <HatcheryDuePart user={user} today={today} />
      </Part>
      <Part fallback={<LogSkeleton />} label="The daily log">
        <LogPart user={user} today={today} />
      </Part>
    </OnFarm>
  );
}
