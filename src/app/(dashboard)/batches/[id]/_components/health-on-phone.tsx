"use client";

import * as React from "react";

import { HealthTab, type StockChoice } from "./health-tab";
import { useWaiting } from "@/components/offline/on-this-phone";
import { Snapshotted } from "@/components/offline/snapshot-part";
import type { BatchView } from "@/lib/batches/service";
import { today as lagosToday } from "@/lib/dates";
import { HEALTH, planOnPhone, stockOnPhone, takenOnPhone, waitingHealth } from "@/lib/health/on-phone";
import type { HealthView } from "@/lib/health/service";
import { useOnline } from "@/lib/offline/online";
import { useOutbox } from "@/lib/offline/outbox";

type Data = { batch: BatchView; events: HealthView[]; stock: StockChoice[]; today: string };

/**
 * The batch's health tab, on the phone too (docs/offline.md, "Health"): drawn from what this phone
 * last saw with no signal ("As of"), the programme worked out for today, with the
 * records waiting to send shown as "On this phone", their doses given, and what they took from the
 * store off it at once ("about").
 */
export function HealthOnPhone({
  farm,
  at,
  canLog,
  canWrite,
  ...live
}: Data & { farm: string | null; at: string; canLog: boolean; canWrite: boolean }) {
  return (
    <Snapshotted snapshot={{ farm, part: "batch.health", args: { batch: live.batch.id } }} live={live} at={at}>
      {(d) => <HealthOnThisPhone data={d} canLog={canLog} canWrite={canWrite} />}
    </Snapshotted>
  );
}

function HealthOnThisPhone({ data, canLog, canWrite }: { data: Data; canLog: boolean; canWrite: boolean }) {
  const { batch, events, stock } = data;
  const online = useOnline();
  const queued = useWaiting(HEALTH);
  const { queued: all } = useOutbox();
  const waiting = React.useMemo(() => waitingHealth(queued, batch.id), [queued, batch.id]);
  // The server's day with a signal; with none, the phone's (a snapshot may be from another day).
  const today = online ? data.today : lagosToday();
  const { plan, onPhone } = React.useMemo(
    () => planOnPhone(batch, events, waiting, today),
    [batch, events, waiting, today],
  );
  const inStore = React.useMemo(() => stockOnPhone(stock, takenOnPhone(all)), [stock, all]);
  return (
    <HealthTab
      batch={batch}
      plan={plan}
      events={events}
      today={today}
      canLog={canLog}
      canWrite={canWrite}
      stock={inStore}
      waiting={waiting}
      onPhone={onPhone}
    />
  );
}
