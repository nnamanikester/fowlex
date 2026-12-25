import { Suspense } from "react";
import type { Metadata } from "next";

import { HatcheryDue } from "./_components/hatchery-due";
import { LogScreens } from "./_components/log-screens";
import { PageSkeleton, RequirePermission } from "../_components/require-permission";
import { PageHeader } from "@/components/kit";
import { requireUser } from "@/lib/auth/current-user";
import { addDays } from "@/lib/dates";
import { hatcheryEvents } from "@/lib/hatchery/rules";
import { listSettings } from "@/lib/hatchery/settings";
import { loadBatches, loadHealth, loadItems, loadLogs, requestToday } from "@/lib/page-data";
import { FarmFirst } from "@/components/choose-farm";
import { FarmTabs } from "@/components/farm-choice";
import { OnFarm } from "@/components/on-farm";
import { pageFarm } from "@/lib/farms/service";

export const metadata: Metadata = { title: "Daily log" };

export default function LogPage({ searchParams }: PageProps<"/log">) {
  return (
    <RequirePermission permission="log.write">
      <PageHeader help="/log" title="Daily log" description="How the birds are, and anything given or used." />
      <Suspense fallback={<PageSkeleton />}>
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
  const now = await requestToday();
  const on = now;
  const batches = (await loadBatches(user.farmId)).filter((b) => b.phase === "active" || b.phase === "selling");
  const logs = (await Promise.all(batches.map((b) => loadLogs(user.farmId, b.id)))).flat();
  // Today's and yesterday's logs for every batch on the farm, so the form opens them instantly.
  const recent = logs.filter((l) => l.date >= addDays(on, -1));
  // Where each batch's open bag of feed stood after the logs that counted bags.
  const marks = logs
    .filter((l) => l.feedSource === "bags" && l.bagLeft !== null)
    .map((l) => ({ batchId: l.batchId, date: l.date, endDate: l.endDate, bagLeft: l.bagLeft! }));
  const health = (await Promise.all(batches.map((b) => loadHealth(user.farmId, b.id)))).flat();
  // Each says whether it's logged every day; counted ones aren't asked for (Phase 14).
  const items = await loadItems(user.farmId);
  const feeds = items
    .filter((i) => i.category === "feed" && !i.archived)
    .map(({ id, name, unit, unitKg, onHand, logDaily }) => ({ id, name, unit, unitKg, onHand, logDaily }));
  const stock = items
    .filter((i) => i.category !== "feed" && i.category !== "chicks" && !i.archived)
    .map(({ id, name, unit, category, onHand, withdrawalDays, logDaily }) => ({
      id,
      name,
      unit,
      category,
      onHand,
      withdrawalDays,
      logDaily,
    }));
  // Every log's days, so the simple screen knows which periods are already logged.
  const logged = logs.map(({ batchId, date, endDate }) => ({ batchId, date, endDate }));
  // Hatchery work today and tomorrow: candling, the move to the hatcher, hatch day.
  const due = hatcheryEvents(await listSettings(user.farmId, on), on, addDays(on, 1));
  return (
    <OnFarm farmId={user.farmId}>
      <FarmTabs farms={farms} current={user.farmId} what="daily log" />
      <HatcheryDue events={due} today={on} />
      <LogScreens
        logged={logged}
        batches={batches}
        recent={recent}
        marks={marks}
        health={health}
        feeds={feeds}
        stock={stock}
        today={on}
      />
    </OnFarm>
  );
}
