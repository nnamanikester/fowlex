import "server-only";

import { Types } from "mongoose";

import {
  type BatchInput,
  daysBetween,
  DEFAULTS,
  LAYER_DEFAULTS,
  paidCount,
  placedCount,
  validateBatch,
} from "../rules";
import { liveBirds } from "../bird-count";
import type { CurrentUser } from "@/lib/auth/current-user";
import { HttpError } from "@/lib/auth/guard";
import { requireFeature, requireLimit } from "@/lib/plans/guard";
import { addDays, today as lagosToday } from "@/lib/dates";
import { connectDb, withTransaction } from "@/lib/db";
import {
  CHICK_PAYMENTS,
  type ChickPayment,
  chicksNeedApproval,
  recordChicks,
  resolveHatchery,
} from "@/lib/expenses/chicks";
import { logTotals, NO_TOTALS } from "@/lib/logs/service";
import { getSettings } from "@/lib/settings/service";
import { businessOfFarm } from "@/lib/tenancy/farm-business";
import { BatchModel } from "@/models/batch";
import { nextSequence } from "@/models/counter";
import { HouseModel } from "@/models/house";

import { type BatchView, type PlacementWarning, getBatch } from "./views";
import { clientId, idTaken, isIdClash } from "@/lib/offline/client-id";
import { requestIdOf, sentBefore } from "@/lib/offline/once";

export function clean(input: Record<string, unknown>, today: string): BatchInput {
  const type = input.type ?? "broiler";
  // The other kind's targets keep their defaults: a layer has no sell weight, a broiler never lays.
  const values = {
    type,
    houseId: input.houseId,
    placedOn: input.placedOn,
    breed: typeof input.breed === "string" ? input.breed.trim().replace(/\s+/g, " ") : input.breed,
    delivered: input.delivered,
    deadOnArrival: input.deadOnArrival ?? 0,
    freeExtras: input.freeExtras ?? 0,
    pricePerChickKobo: input.pricePerChickKobo,
    supplierName: typeof input.supplierName === "string" ? input.supplierName.trim() : (input.supplierName ?? ""),
    supplierId: input.supplierId === "" || input.supplierId === undefined ? null : input.supplierId,
    ageAtPlacementDays: input.ageAtPlacementDays ?? 0,
    targetSellAgeDays: type === "layer" ? DEFAULTS.targetSellAgeDays : input.targetSellAgeDays,
    targetWeightGrams: type === "layer" ? DEFAULTS.targetWeightGrams : input.targetWeightGrams,
    pointOfLayAgeDays: type === "layer" ? input.pointOfLayAgeDays : LAYER_DEFAULTS.pointOfLayAgeDays,
    layWeeks: type === "layer" ? input.layWeeks : LAYER_DEFAULTS.layWeeks,
    // Only layers can be a breeder flock, and only a breeder flock has cocks.
    breeder: type === "layer" ? (input.breeder ?? false) : false,
    cocks: type === "layer" && input.breeder === true ? input.cocks : 0,
    pricePerCockKobo:
      type === "layer" && input.breeder === true
        ? input.pricePerCockKobo === "" || input.pricePerCockKobo === undefined
          ? 0
          : input.pricePerCockKobo
        : 0,
    notes: typeof input.notes === "string" ? input.notes.trim() : (input.notes ?? ""),
  };
  const errors = validateBatch(values, today);
  const [field] = Object.keys(errors) as (keyof BatchInput)[];
  if (field) throw new HttpError(400, "invalid_batch", errors[field]!, field);
  return values as BatchInput;
}

export const n = (x: number) => x.toLocaleString("en-NG");

/**
 * What the person should know before placing these chicks: over capacity, a house under
 * maintenance, retired or still resting, another batch already in it, or an unusually old date.
 * They can go ahead after confirming; none of these is wrong on a real farm, just worth a look.
 */
export async function placementWarnings(
  farmId: string,
  values: Pick<BatchInput, "houseId" | "placedOn" | "delivered" | "deadOnArrival">,
  today: string,
  excludeId?: string,
): Promise<PlacementWarning[]> {
  const house = await HouseModel.findOne({ _id: values.houseId, farmId })
    .lean()
    .catch(() => null);
  if (!house)
    throw new HttpError(400, "invalid_batch", "That house doesn't exist any more. Choose another.", "houseId");

  const [others, lastClosed, settings] = await Promise.all([
    BatchModel.find({
      farmId,
      houseId: house._id,
      status: { $ne: "closed" },
      ...(excludeId && { _id: { $ne: excludeId } }),
    }).lean(),
    BatchModel.findOne({ farmId, houseId: house._id, status: "closed", closedOn: { $ne: null } })
      .sort({ closedOn: -1 })
      .lean(),
    // The settings are the business's: the farm says whose.
    businessOfFarm(farmId).then((business) => getSettings(String(business))),
  ]);

  const warnings: PlacementWarning[] = [];
  if (house.status === "retired") warnings.push({ code: "house_retired", message: `${house.name} is retired.` });
  if (house.status === "maintenance")
    warnings.push({ code: "house_maintenance", message: `${house.name} is under maintenance.` });

  if (others.length)
    warnings.push({
      code: "house_shared",
      message: `${others.map((b) => b.code).join(", ")} ${others.length === 1 ? "is" : "are"} still in ${house.name}. Mixing ages in one house works against all-in, all-out.`,
    });

  // Live birds: deaths, culls and sales in the other batches free up room.
  const othersTotals = await logTotals(
    farmId,
    others.map((b) => String(b._id)),
  );
  const occupied = others.reduce(
    (sum, b) => sum + liveBirds({ placed: placedCount(b), ...(othersTotals.get(String(b._id)) ?? NO_TOTALS) }),
    0,
  );
  const total = occupied + placedCount(values);
  if (total > house.capacity)
    warnings.push({
      code: "over_capacity",
      message: `That puts ${n(total)} birds in ${house.name}, which holds ${n(house.capacity)} (${n(total - house.capacity)} over). Crowded birds grow slower and die more in the heat.`,
    });

  if (lastClosed?.closedOn) {
    const rested = daysBetween(lastClosed.closedOn, values.placedOn);
    if (rested >= 0 && rested < settings.houseRestDays)
      warnings.push({
        code: "house_resting",
        message: `${house.name} was emptied on ${lastClosed.closedOn} and rests ${settings.houseRestDays} days for cleaning and disinfection (until ${addDays(lastClosed.closedOn, settings.houseRestDays)}).`,
      });
  }

  // Longer ago than a whole broiler cycle (8 weeks) is more likely a typo than a late record.
  const ago = daysBetween(values.placedOn, today);
  if (ago > 56)
    warnings.push({ code: "old_date", message: `That's ${ago} days ago. Fine if you're recording an earlier batch.` });
  return warnings;
}

export const needsConfirmation = (warnings: PlacementWarning[]) =>
  new HttpError(409, "needs_confirmation", "Check these before going ahead.", undefined, { warnings });

/**
 * Creates a batch with the next code for its placement year (B-2026-07). The code and the batch
 * are written in one transaction, so codes never repeat or skip. `requestId` makes a retried
 * submission (a double tap, a flaky network) return the batch it already created.
 */
export async function createBatch(
  actor: CurrentUser,
  input: Record<string, unknown>,
  { confirm = false, requestId }: { confirm?: boolean; requestId?: string } = {},
  today = lagosToday(),
): Promise<{ batch: BatchView; created: boolean }> {
  // Layer flocks are their own feature in the plan.
  if (input.type === "layer") await requireFeature("layers", actor.businessId);
  const values = clean(input, today);
  await connectDb();
  const id = requestIdOf(requestId);
  const existing = async () => {
    const found = await sentBefore(BatchModel, { farmId: actor.farmId }, id);
    return found ? { batch: (await getBatch(actor.farmId, String(found._id), today))!, created: false } : null;
  };
  const retried = await existing();
  if (retried) return retried;
  // Placed on the phone with no signal (its id made there): sent again, the batch already placed.
  const _id = clientId(input);
  const earlier = _id ? await BatchModel.findOne({ _id, farmId: actor.farmId }, { _id: 1 }).lean() : null;
  if (earlier) return { batch: (await getBatch(actor.farmId, String(earlier._id), today))!, created: false };
  // Any batch counts towards the plan's active batches.
  await requireLimit("active_batches", actor.businessId);

  const warnings = await placementWarnings(actor.farmId, values, today);
  if (warnings.length && !confirm) throw needsConfirmation(warnings);
  Object.assign(values, await resolveHatchery(actor.businessId, values));
  // The chicks become an expense with the batch: paid already, or owed to the hatchery.
  const paidBy = CHICK_PAYMENTS.includes(input.chicksPaidBy as ChickPayment)
    ? (input.chicksPaidBy as ChickPayment)
    : "later";
  // A booking: the chicks are paid for now and picked up later, so what's paid stays fixed.
  const booking = input.booking === true;
  const booked = booking ? { pickedUp: false, bookedChicks: paidCount(values) } : {};
  // Chicks hatched on the farm: their cost comes with them through stock, so no chicks expense.
  const hatchedFrom =
    typeof input.hatchedFrom === "string" && Types.ObjectId.isValid(input.hatchedFrom) ? input.hatchedFrom : null;
  const pending = hatchedFrom ? false : await chicksNeedApproval(actor, values);

  const year = Number(values.placedOn.slice(0, 4));
  try {
    const batchId = await withTransaction(async (session) => {
      const seq = await nextSequence(actor.businessId, `batch:${year}`, session);
      const [doc] = await BatchModel.create(
        [
          {
            ...(_id && { _id }),
            ...values,
            ...booked,
            farmId: actor.farmId,
            createdBy: actor.id,
            code: `B-${year}-${String(seq).padStart(2, "0")}`,
            year,
            seq,
            clientRequestId: id,
            hatchedFrom,
          },
        ],
        { session },
      );
      if (!hatchedFrom) await recordChicks(session, actor, doc, { paidBy, pending, today });
      return String(doc._id);
    });
    return { batch: (await getBatch(actor.farmId, batchId, today))!, created: true };
  } catch (error) {
    // The phone's id is another record's: refused, never shared.
    if (isIdClash(error)) throw idTaken();
    // The same request, sent twice at once: the other one won.
    if ((error as { code?: number }).code === 11000) {
      const won = await existing();
      if (won) return won;
    }
    throw error;
  }
}
