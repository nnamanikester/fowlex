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

export const metadata: Metadata = { title: "Daily log" };

export default function LogPage() {
  return (
    <RequirePermission permission="log.write">
      <PageHeader title="Daily log" description="How the birds are, the feed they ate and anything used." />
      <Suspense fallback={<PageSkeleton />}>
        <Log />
      </Suspense>
    </RequirePermission>
  );
}

async function Log() {
  const user = await requireUser();
  if (user.allFarms || user.noFarm) return <FarmFirst title="Daily log" what="daily log" />;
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
  const feeds = (await loadItems(user.farmId))
    .filter((i) => i.category === "feed" && !i.archived)
    .map(({ id, name, unit, unitKg, onHand }) => ({ id, name, unit, unitKg, onHand }));
  const stock = (await loadItems(user.farmId))
    .filter((i) => i.category !== "feed" && i.category !== "chicks" && !i.archived)
    .map(({ id, name, unit, category, onHand, withdrawalDays }) => ({
      id,
      name,
      unit,
      category,
      onHand,
      withdrawalDays,
    }));
  // Every log's days, so the simple screen knows which periods are already logged.
  const logged = logs.map(({ batchId, date, endDate }) => ({ batchId, date, endDate }));
  // Hatchery work today and tomorrow: candling, the move to the hatcher, hatch day.
  const due = hatcheryEvents(await listSettings(user.farmId, on), on, addDays(on, 1));
  return (
    <>
      <HatcheryDue events={due} today={on} />
      <LogScreens
        simpleFirst={user.role === "staff"}
        logged={logged}
        batches={batches}
        recent={recent}
        marks={marks}
        health={health}
        feeds={feeds}
        stock={stock}
        today={on}
      />
    </>
  );
}
