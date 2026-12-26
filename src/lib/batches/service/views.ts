import "server-only";

import { Types } from "mongoose";

import {
  ageOn,
  type BatchInput,
  chickCostKobo,
  LAYER_DEFAULTS,
  paidCount,
  type Phase,
  shortfall,
  phaseOf,
  placedCount,
} from "../rules";
import { liveBirds } from "../bird-count";
import { today as lagosToday } from "@/lib/dates";
import { connectDb } from "@/lib/db";
import { chickExpenseOf } from "@/lib/expenses/chicks";
import { type LogTotals, logTotals, NO_TOTALS } from "@/lib/logs/service";
import { BatchModel } from "@/models/batch";
import { HouseModel } from "@/models/house";
import { WITH_DELETED } from "@/models/plugins/base";

export type PlacementWarning = { code: string; message: string };

export type BatchView = BatchInput & {
  id: string;
  version: number;
  code: string;
  status: "active" | "selling" | "closed";
  phase: Phase;
  closedOn: string | null;
  houseName: string;
  placed: number;
  paid: number;
  chickCostKobo: number;
  liveBirds: number;
  /** A breeder flock's cocks still alive (0 for any other flock). */
  liveCocks: number;
  /** Hatched on the farm: the setting the chicks came from. */
  hatchedFrom: string | null;
  ageDays: number;
  /** What the daily logs add up to. */
  totals: LogTotals;
  /** A booking: chicks paid for ahead, and whether they've been picked up yet. */
  bookedChicks: number | null;
  pickedUp: boolean;
  /** Chicks paid for that the hatchery didn't hand over. */
  shortfall: number;
  /** The expense recording its chicks (from `getBatch` only; undefined in lists). */
  chickExpense?: { id: string; number: string; paymentStatus: string; approval: string } | null;
};

export type Doc = BatchInput & {
  _id: Types.ObjectId | string;
  __v?: number;
  houseId: Types.ObjectId | string;
  code: string;
  status: "active" | "selling" | "closed";
  closedOn?: string | null;
  bookedChicks?: number | null;
  pickedUp?: boolean;
  hatchedFrom?: unknown;
};

export function view(b: Doc, houseName: string, today: string, totals: LogTotals = NO_TOTALS): BatchView {
  return {
    id: String(b._id),
    version: b.__v ?? 0,
    code: b.code,
    status: b.status,
    phase: phaseOf(b, today),
    closedOn: b.closedOn ?? null,
    type: b.type ?? "broiler",
    houseId: String(b.houseId),
    houseName,
    placedOn: b.placedOn,
    breed: b.breed,
    delivered: b.delivered,
    deadOnArrival: b.deadOnArrival,
    freeExtras: b.freeExtras,
    pricePerChickKobo: b.pricePerChickKobo,
    supplierName: b.supplierName ?? "",
    supplierId: b.supplierId ? String(b.supplierId) : null,
    bookedChicks: b.bookedChicks ?? null,
    pickedUp: b.pickedUp !== false,
    shortfall: shortfall(b),
    ageAtPlacementDays: b.ageAtPlacementDays,
    targetSellAgeDays: b.targetSellAgeDays,
    targetWeightGrams: b.targetWeightGrams,
    pointOfLayAgeDays: b.pointOfLayAgeDays ?? LAYER_DEFAULTS.pointOfLayAgeDays,
    layWeeks: b.layWeeks ?? LAYER_DEFAULTS.layWeeks,
    breeder: b.breeder ?? false,
    cocks: b.cocks ?? 0,
    pricePerCockKobo: b.pricePerCockKobo ?? 0,
    liveCocks: Math.max(0, (b.cocks ?? 0) - totals.cockDeaths),
    hatchedFrom: b.hatchedFrom ? String(b.hatchedFrom) : null,
    notes: b.notes ?? "",
    placed: placedCount(b),
    paid: paidCount(b),
    chickCostKobo: chickCostKobo(b),
    liveBirds: liveBirds({ placed: placedCount(b), ...totals }),
    ageDays: ageOn(b, today),
    totals,
  };
}

/** House names by id, including houses deleted since (a batch keeps its house's name). */
async function houseNames(farmId: string) {
  const houses = await HouseModel.find({ farmId }, { name: 1 }).setOptions(WITH_DELETED).lean();
  return new Map(houses.map((h) => [String(h._id), h.name]));
}

/** Every batch on the farm, newest placement first. */
export async function listBatches(farmId: string, today = lagosToday()): Promise<BatchView[]> {
  await connectDb();
  const [batches, names] = await Promise.all([
    BatchModel.find({ farmId }).sort({ placedOn: -1, seq: -1 }).lean(),
    houseNames(farmId),
  ]);
  const totals = await logTotals(
    farmId,
    batches.map((b) => String(b._id)),
  );
  return batches.map((b) =>
    view(b as unknown as Doc, names.get(String(b.houseId)) ?? "Unknown house", today, totals.get(String(b._id))),
  );
}

export async function getBatch(farmId: string, id: string, today = lagosToday()): Promise<BatchView | null> {
  await connectDb();
  const batch = await BatchModel.findOne({ _id: id, farmId })
    .lean()
    .catch(() => null);
  if (!batch) return null;
  const [house, totals, chicks] = await Promise.all([
    HouseModel.findById(batch.houseId, { name: 1 }).setOptions(WITH_DELETED).lean(),
    logTotals(farmId, [id]),
    chickExpenseOf(batch._id).lean(),
  ]);
  return {
    ...view(batch as unknown as Doc, house?.name ?? "Unknown house", today, totals.get(id)),
    chickExpense: chicks
      ? {
          id: String(chicks._id),
          number: chicks.number,
          paymentStatus: chicks.paymentStatus,
          approval: chicks.approval,
        }
      : null,
  };
}

/** The batches the shell's switcher offers: everything not closed. */
export async function batchSummaries(farmId: string, today = lagosToday()) {
  return (await listBatches(farmId, today))
    .filter((b) => b.phase !== "closed")
    .map((b) => ({
      id: b.id,
      code: b.code,
      house: b.houseName,
      status: b.phase as "planned" | "active" | "selling",
      day: b.ageDays,
      liveBirds: b.liveBirds,
    }));
}
