"use client";

import * as React from "react";

import { LowStockCard } from "./low-stock-card";
import { OverviewBoard } from "./overview-board";
import { PickupCard } from "./pickup-card";
import { Snapshotted } from "@/components/offline/snapshot-part";
import type { PeriodRange } from "@/lib/analytics/period";
import type { BatchView } from "@/lib/batches/service";
import type { Overview } from "@/lib/finance/overview";
import type { ItemView } from "@/lib/inventory/items";
import { useOutbox } from "@/lib/offline/outbox";
import { pickedUpOnPhone, usedOnPhone } from "@/lib/today/on-phone";

/*
 * The Overview's cards as this phone last saw them (docs/offline.md, "Today and the Overview"):
 * with a signal each draws the server's data and keeps it; with none, what was kept, "As of 09:14".
 * Low stock and pick-ups count what's waiting on this phone (used, picked up), as "about".
 */
type Where = { farm: string | null; at: string };
type Asked = Pick<PeriodRange, "period" | "from" | "to">;

export function MoneyOnPhone({
  data,
  batches,
  asked,
  farm,
  at,
}: Where & { data: Overview; batches: BatchView[]; asked: Asked }) {
  return (
    <Snapshotted
      snapshot={{ farm, part: "overview.money", args: { from: asked.from, to: asked.to } }}
      live={{ data, batches, asked }}
      at={at}
    >
      {(d) => <OverviewBoard data={d.data} batches={d.batches} asked={d.asked} />}
    </Snapshotted>
  );
}

export function LowStockOnPhone({ items, farm, at }: Where & { items: ItemView[] }) {
  const { queued } = useOutbox();
  const waiting = React.useMemo(() => usedOnPhone(queued), [queued]);
  return (
    <Snapshotted snapshot={{ farm, part: "overview.low-stock" }} live={items} at={at} quiet>
      {(d) => <LowStockCard items={d} waiting={waiting} />}
    </Snapshotted>
  );
}

export function PickupOnPhone({ batches, today, farm, at }: Where & { batches: BatchView[]; today: string }) {
  const { queued } = useOutbox();
  const pickedUp = React.useMemo(() => pickedUpOnPhone(queued), [queued]);
  return (
    <Snapshotted snapshot={{ farm, part: "overview.pickups" }} live={batches} at={at} quiet>
      {(d) => <PickupCard batches={d} today={today} pickedUp={pickedUp} />}
    </Snapshotted>
  );
}
