import "server-only";

import { type HouseView, listHouses } from "./service";
import { type BatchAlert, batchAlerts } from "@/lib/batches/alerts";
import { type BatchView, listBatches } from "@/lib/batches/service";

const DAY = 86_400_000;
const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY);

/** A batch that has left the house: how it went there. */
export type PastBatch = {
  id: string;
  code: string;
  type: BatchView["type"];
  placedOn: string;
  closedOn: string;
  /** Days in the house, placement to close. */
  days: number;
  placed: number;
  /** Dead and culled, and that as a share of the birds placed. */
  lost: number;
  mortalityPct: number | null;
};

/**
 * A house and everything in it: the batches there now (and what they need), the ones that have
 * been through it and how they went, and how long it has stood empty since the last one left.
 */
export type HouseDetail = {
  house: HouseView;
  /** Batches in the house now: booked, growing or selling. */
  current: BatchView[];
  past: PastBatch[];
  /** What the batches in it now need: vaccines due, withdrawals, breeders short of cocks. */
  alerts: BatchAlert[];
  /** Live birds over capacity, as a percentage (rounded). */
  fullPct: number;
  /** Birds to a square metre, when the floor area is known. */
  birdsPerSqm: number | null;
  /** The day the last batch left and the days since, when the house is empty. */
  empty: { since: string; days: number } | null;
  /** Every batch it has held, and the birds placed in them. */
  batchesEver: number;
  birdsEver: number;
};

/** A house's page, or null when the farm has no such house. */
export async function houseDetail(farmId: string, id: string, today: string): Promise<HouseDetail | null> {
  const [houses, batches] = await Promise.all([listHouses(farmId), listBatches(farmId, today)]);
  const house = houses.find((h) => h.id === id);
  if (!house) return null;
  const mine = batches.filter((b) => b.houseId === id);
  const current = mine
    .filter((b) => b.phase !== "closed")
    .sort((a, b) => a.placedOn.localeCompare(b.placedOn) || a.code.localeCompare(b.code));
  const past = mine
    .filter((b) => b.phase === "closed" && b.closedOn)
    .sort((a, b) => b.closedOn!.localeCompare(a.closedOn!))
    .map((b) => {
      const lost = b.totals.deaths + b.totals.culls;
      return {
        id: b.id,
        code: b.code,
        type: b.type,
        placedOn: b.placedOn,
        closedOn: b.closedOn!,
        days: daysBetween(b.placedOn, b.closedOn!),
        placed: b.placed,
        lost,
        mortalityPct: b.placed ? Math.round((lost / b.placed) * 1000) / 10 : null,
      };
    });
  const live = current.filter((b) => b.phase !== "planned").reduce((n, b) => n + b.liveBirds, 0);
  const lastOut = past[0]?.closedOn ?? null;
  return {
    house,
    current,
    past,
    alerts: await batchAlerts(farmId, current, today),
    fullPct: Math.round((live / house.capacity) * 100),
    birdsPerSqm: house.floorAreaSqm ? Math.round((live / house.floorAreaSqm) * 10) / 10 : null,
    empty: !current.length && lastOut ? { since: lastOut, days: daysBetween(lastOut, today) } : null,
    batchesEver: mine.length,
    birdsEver: mine.reduce((n, b) => n + b.placed, 0),
  };
}
