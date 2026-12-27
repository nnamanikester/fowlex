"use client";

import { FarmTiles, FeedTile, NeedsPanel, OwedTile, SalesTile } from "./today-board";
import { Snapshotted } from "@/components/offline/snapshot-part";
import type { Need, Today, TodayFarm } from "@/lib/today/service";

/*
 * Today's parts as this phone last saw them (docs/offline.md, "Today and the Overview"): with a
 * signal each draws the server's data and keeps it; with none, what was kept, the page saying "As
 * of 09:14" once, above what needs doing.
 */
type Where = { farm: string | null; at: string };

export function NeedsOnPhone({ needs, farm, at }: Where & { needs: Need[] }) {
  return (
    <Snapshotted snapshot={{ farm, part: "today.needs" }} live={needs} at={at}>
      {(n) => <NeedsPanel needs={n} />}
    </Snapshotted>
  );
}

export function FarmOnPhone({ data, farm, at }: Where & { data: TodayFarm }) {
  return (
    <Snapshotted snapshot={{ farm, part: "today.farm" }} live={data} at={at} quiet>
      {(d) => <FarmTiles farm={d} />}
    </Snapshotted>
  );
}

export function FeedOnPhone({ feed, farm, at }: Where & { feed: Today["feed"] }) {
  return (
    <Snapshotted snapshot={{ farm, part: "today.feed" }} live={feed} at={at} quiet>
      {(d) => <FeedTile feed={d} />}
    </Snapshotted>
  );
}

export function SalesOnPhone({ sales, week, farm, at }: Where & { sales: Today["sales"]; week: Today["week"] }) {
  return (
    <Snapshotted snapshot={{ farm, part: "today.sales" }} live={{ sales, week }} at={at} quiet>
      {(d) => <SalesTile sales={d.sales} week={d.week} />}
    </Snapshotted>
  );
}

export function OwedOnPhone({ owed, farm, at }: Where & { owed: Today["owed"] }) {
  return (
    <Snapshotted snapshot={{ farm, part: "today.owed" }} live={owed} at={at} quiet>
      {(d) => <OwedTile owed={d} />}
    </Snapshotted>
  );
}
