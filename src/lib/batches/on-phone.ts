import { ageOn, phaseOf } from "@/lib/batches/rules/ages";
import { chickCostKobo, paidCount, placedCount, shortfall } from "@/lib/batches/rules/counts";
import type { BatchView } from "@/lib/batches/service/views";
import type { Outgoing } from "@/lib/offline/outbox";

/*
 * A batch placed or booked on this phone with no signal (docs/offline.md, "Batches and houses"):
 * its id is made on the phone, so the daily log and what else uses it can be saved on the phone too,
 * after it. Its code (B-2026-05) is given by the server when it lands; until then it's "New batch".
 */
export const BATCHES = "/api/batches";
export const NEW_BATCH = "New batch";

/** A batch waiting on this phone, as a list or a picker shows it, carrying the save it waits on. */
export type BatchOnPhone = BatchView & { queued: string };

const num = (v: unknown, or = 0) => (typeof v === "number" && Number.isFinite(v) ? v : or);
const str = (v: unknown, or = "") => (typeof v === "string" ? v : or);

/** A waiting batch's view, from its save and the house names this phone knows. */
export function batchOnPhone(q: Outgoing, houses: { id: string; name: string }[], today: string): BatchOnPhone {
  const b = q.body;
  const booking = b.booking === true;
  const input = {
    type: b.type === "layer" ? ("layer" as const) : ("broiler" as const),
    houseId: str(b.houseId),
    placedOn: str(b.placedOn, today),
    breed: str(b.breed),
    delivered: num(b.delivered),
    deadOnArrival: num(b.deadOnArrival),
    freeExtras: num(b.freeExtras),
    pricePerChickKobo: num(b.pricePerChickKobo),
    supplierName: str(b.supplierName),
    supplierId: typeof b.supplierId === "string" ? b.supplierId : null,
    ageAtPlacementDays: num(b.ageAtPlacementDays),
    targetSellAgeDays: num(b.targetSellAgeDays),
    targetWeightGrams: num(b.targetWeightGrams),
    pointOfLayAgeDays: num(b.pointOfLayAgeDays),
    layWeeks: num(b.layWeeks),
    breeder: b.breeder === true,
    cocks: num(b.cocks),
    pricePerCockKobo: num(b.pricePerCockKobo),
    notes: str(b.notes),
  };
  const booked = { bookedChicks: booking ? paidCount(input) : null, pickedUp: !booking };
  const placed = placedCount(input);
  return {
    ...input,
    ...booked,
    id: str(b.id, q.requestId),
    queued: q.requestId,
    version: 0,
    code: NEW_BATCH,
    status: "active",
    phase: phaseOf({ status: "active", ...input, ...booked }, today),
    closedOn: null,
    houseName: houses.find((h) => h.id === input.houseId)?.name ?? "a house",
    placed,
    paid: paidCount({ ...input, ...booked }),
    chickCostKobo: chickCostKobo({ ...input, ...booked }),
    liveBirds: placed,
    liveCocks: input.cocks,
    hatchedFrom: null,
    ageDays: ageOn(input, today),
    shortfall: shortfall({ ...input, ...booked }),
    totals: {
      deaths: 0,
      sick: 0,
      culls: 0,
      sold: 0,
      cockDeaths: 0,
      feedKg: 0,
      days: 0,
      lastWeight: null,
      eggs: { collected: 0, cracked: 0 },
    },
  } as BatchOnPhone;
}

/** The batches placed or booked on this phone, waiting to send. */
export function batchesOnPhone(queued: Outgoing[], houses: { id: string; name: string }[], today: string) {
  return queued
    .filter((q) => q.url === BATCHES && (q.method ?? "POST") === "POST" && typeof q.body.id === "string")
    .map((q) => batchOnPhone(q, houses, today));
}

/** "New batch, House 2, placed today (number when it sends)". */
export function onPhoneWords(b: BatchOnPhone, today: string) {
  const when = b.placedOn === today ? "today" : b.placedOn;
  return `${NEW_BATCH}, ${b.houseName}, ${b.pickedUp ? "placed" : "to pick up"} ${when} (number when it sends)`;
}

/** Birds that left a batch in logs waiting on this phone (deaths and culls): they're accounted for. */
export function goneOnPhone(queued: Outgoing[], batchId: string) {
  return queued
    .filter((q) => q.url === "/api/logs" && (q.method ?? "POST") === "POST" && q.body.batchId === batchId)
    .reduce((n, q) => n + num(q.body.deaths) + num(q.body.culls), 0);
}
