import "server-only";

import { Types } from "mongoose";

import { costPerChick, type HatchDestination, type HatchInput, validateHatch } from "../rules";
import { hatcheryCosts, shareByEggDays } from "../service";
import type { CurrentUser } from "@/lib/auth/current-user";
import { HttpError } from "@/lib/auth/guard";
import { addDays, today as lagosToday } from "@/lib/dates";
import { createBatch } from "@/lib/batches/service";
import { monthsBetween } from "@/lib/finance/overhead";
import { chickItemId } from "@/lib/inventory/movements";
import { TRAY } from "@/lib/logs/rules";
import { BatchModel } from "@/models/batch";
import { EggSettingModel } from "@/models/egg-setting";
import { StockMovementModel } from "@/models/stock-movement";

import { loadForUpdate, save } from "./stages";
import { type Doc, type SettingView, eggsIn, getSetting } from "./views";

/**
 * A setting's share of running the hatchery, from the day it was set to the day before `outOn`:
 * each month's costs shared by every setting's egg-days in that month.
 */
export async function hatcheryShare(farmId: string, settingId: string, setOn: string, outOn: string) {
  const months = monthsBetween(setOn, addDays(outOn, -1));
  const others = await EggSettingModel.find(
    { farmId, setOn: { $lte: addDays(outOn, -1) }, hatchOn: { $gte: `${months[0]}-01` } },
    { eggs: 1, setOn: 1, hatch: 1 },
  ).lean();
  let total = 0;
  for (const month of months) {
    const { totalKobo } = await hatcheryCosts(farmId, month);
    if (!totalKobo) continue;
    const spells = new Map(
      others.map((o) => [
        String(o._id),
        { eggs: o.eggs, setOn: o.setOn, outOn: String(o._id) === settingId ? outOn : (o.hatch?.on ?? null) },
      ]),
    );
    total += shareByEggDays(totalKobo, month, spells).get(settingId) ?? 0;
  }
  return total;
}

/** What hatching `id` on `on` would cost so far: the eggs' value and its share of the hatchery. */
export async function hatchCostSoFar(farmId: string, id: string, on: string) {
  if (!Types.ObjectId.isValid(id)) return null;
  const doc = await EggSettingModel.findOne({ _id: id, farmId }, { eggs: 1, setOn: 1, trayValueKobo: 1 }).lean();
  if (!doc) return null;
  const eggValueKobo = Math.round((doc.eggs * (doc.trayValueKobo ?? 0)) / TRAY);
  return {
    eggValueKobo,
    hatcheryKobo: await hatcheryShare(farmId, id, doc.setOn, on > doc.setOn ? on : addDays(doc.setOn, 1)),
  };
}

/**
 * Records hatch day: chicks hatched, culled and dead in shell, and what each good chick cost.
 * Good chicks come into stock as day-old chicks at that cost; placed in a new batch (`to: "batch"`
 * with the batch's type, house and breed), they leave stock for it, so the batch's chicks cost
 * what they cost to hatch, with no chicks expense. `confirm` places despite house warnings.
 */
export async function recordHatch(
  actor: CurrentUser,
  id: string,
  input: Record<string, unknown>,
  version: unknown,
  { confirm = false }: { confirm?: boolean } = {},
  today = lagosToday(),
): Promise<SettingView> {
  const doc = await loadForUpdate(actor, id, version);
  const values = {
    on: input.on === undefined || input.on === "" ? today : input.on,
    hatched: input.hatched,
    culls: input.culls ?? 0,
    deadInShell: input.deadInShell ?? 0,
  };
  const errors = validateHatch(values, { setOn: doc.setOn, eggsIn: eggsIn(doc as unknown as Doc) }, today);
  const [field] = Object.keys(errors) as (keyof HatchInput)[];
  if (field) throw new HttpError(400, "invalid_hatch", errors[field]!, field);
  const hatch = values as HatchInput;
  const to: HatchDestination = input.to === "batch" ? "batch" : "stock";
  const good = hatch.hatched - hatch.culls;
  if (to === "batch" && good < 1)
    throw new HttpError(400, "invalid_hatch", "There are no good chicks to place.", "hatched");

  const eggValueKobo = Math.round((doc.eggs * (doc.trayValueKobo ?? 0)) / TRAY);
  const hatcheryKobo = await hatcheryShare(actor.farmId, id, doc.setOn, hatch.on);
  const cost = costPerChick(eggValueKobo, hatcheryKobo, good);

  // Placing them first: a house warning stops everything before anything is recorded.
  let batchId: string | null = null;
  if (to === "batch") {
    const raw = (input.batch ?? {}) as Record<string, unknown>;
    const flock = await BatchModel.findById(doc.flockId, { breed: 1 }).lean();
    const { batch } = await createBatch(
      actor,
      {
        type: raw.type ?? "broiler",
        houseId: raw.houseId,
        placedOn: hatch.on,
        breed: typeof raw.breed === "string" && raw.breed.trim() ? raw.breed : (flock?.breed ?? ""),
        delivered: good,
        deadOnArrival: 0,
        freeExtras: 0,
        pricePerChickKobo: cost ?? 0,
        supplierName: "Own hatchery",
        supplierId: null,
        ageAtPlacementDays: 0,
        targetSellAgeDays: raw.targetSellAgeDays ?? 42,
        targetWeightGrams: raw.targetWeightGrams ?? 2200,
        pointOfLayAgeDays: raw.pointOfLayAgeDays ?? 126,
        layWeeks: raw.layWeeks ?? 52,
        notes: `Hatched on the farm: ${doc.number}.`,
        hatchedFrom: id,
      },
      { confirm },
      today,
    );
    batchId = batch.id;
  }

  const itemId = good > 0 ? await chickItemId(null, actor) : "";
  const movement = (over: {
    type: "hatched" | "usage";
    quantity: number;
    unitCostKobo: number | null;
    notes: string;
    batchId?: string;
  }) => ({
    farmId: actor.farmId,
    createdBy: actor.id,
    itemId,
    date: hatch.on,
    source: { kind: "egg-setting" as const, id: doc._id },
    ...over,
  });
  if (good > 0) {
    await StockMovementModel.create(
      movement({ type: "hatched", quantity: good, unitCostKobo: cost, notes: `${doc.number}: hatched` }),
    );
    if (batchId)
      await StockMovementModel.create(
        movement({ type: "usage", quantity: -good, unitCostKobo: null, batchId, notes: `${doc.number}: placed` }),
      );
  }
  doc.set({ hatch: { ...hatch, hatcheryKobo, costPerChickKobo: cost, to, batchId }, status: "hatched" });
  await save(doc);
  return (await getSetting(actor.farmId, id, today))!;
}
