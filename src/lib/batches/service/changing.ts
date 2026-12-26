import "server-only";

import { placedCount } from "../rules";
import { removedBirds } from "../bird-count";
import type { CurrentUser } from "@/lib/auth/current-user";
import { HttpError } from "@/lib/auth/guard";
import { today as lagosToday } from "@/lib/dates";
import { connectDb, withTransaction } from "@/lib/db";
import {
  assertChicksRemovable,
  CHICK_PAYMENTS,
  type ChickPayment,
  chickExpenseOf,
  chicksNeedApproval,
  dropChicks,
  recordChicks,
  resolveHatchery,
  syncChicks,
} from "@/lib/expenses/chicks";
import { logTotals, NO_TOTALS } from "@/lib/logs/service";
import { BatchModel } from "@/models/batch";
import { SalesOrderModel } from "@/models/sales-order";

import { clean, n, needsConfirmation, placementWarnings } from "./making";
import { getBatch } from "./views";

export async function load(actor: CurrentUser, id: string) {
  await connectDb();
  const batch = await BatchModel.findOne({ _id: id, farmId: actor.farmId }).catch(() => null);
  if (!batch) throw new HttpError(404, "not_found", "That batch doesn't exist any more.");
  return batch;
}

export const stale = () =>
  new HttpError(409, "stale", "Someone changed this batch while you were editing. Close and open it again.");

/**
 * Saves changes to a batch. Refused for a closed batch, or a form older than the last save. A new
 * house, date or count is checked like a new placement.
 */
export async function updateBatch(
  actor: CurrentUser,
  id: string,
  input: Record<string, unknown>,
  { version, confirm = false }: { version: unknown; confirm?: boolean },
  today = lagosToday(),
) {
  const values = clean(input, today);
  const batch = await load(actor, id);
  if (batch.status === "closed") throw new HttpError(409, "closed", "A closed batch can't be changed.");
  if (typeof version !== "number" || version !== batch.__v) throw stale();
  const removed = removedBirds((await logTotals(actor.farmId, [id])).get(id) ?? NO_TOTALS);
  if (placedCount(values) < removed)
    throw new HttpError(
      400,
      "invalid_batch",
      `The daily logs already account for ${n(removed)} birds, more than the ${n(placedCount(values))} this would place.`,
      "delivered",
    );

  const moved =
    String(batch.houseId) !== values.houseId ||
    batch.placedOn !== values.placedOn ||
    placedCount(values) > placedCount(batch);
  if (moved) {
    const warnings = await placementWarnings(actor.farmId, values, today, id);
    if (warnings.length && !confirm) throw needsConfirmation(warnings);
  }
  Object.assign(values, await resolveHatchery(actor.businessId, values));
  batch.set(values);
  // Until picked up, a booking's paid-for count follows its edits.
  if (batch.pickedUp === false) batch.bookedChicks = values.delivered - values.freeExtras;
  try {
    // The chicks expense follows the batch: count, price, hatchery and day.
    await withTransaction(async (session) => {
      batch.$session(session);
      await batch.save();
      await syncChicks(session, batch, today);
    });
  } catch (error) {
    if ((error as { name?: string }).name === "VersionError") throw stale();
    throw error;
  }
  return (await getBatch(actor.farmId, id, today))!;
}

/**
 * Sets what a breeder flock's cocks cost, after it was placed: the chicks expense grows by them, or
 * one is recorded (paid as said) if the batch had none.
 */
export async function priceCocks(
  actor: CurrentUser,
  id: string,
  priceKobo: unknown,
  paidBy: unknown,
  today = lagosToday(),
) {
  const batch = await load(actor, id);
  if (!batch.breeder || !batch.cocks)
    throw new HttpError(409, "no_cocks", `${batch.code} isn't a breeder flock with cocks.`);
  if (typeof priceKobo !== "number" || !Number.isSafeInteger(priceKobo) || priceKobo <= 0)
    throw new HttpError(400, "invalid_batch", "Enter what one cock cost.", "pricePerCockKobo");
  batch.pricePerCockKobo = priceKobo;
  const how = CHICK_PAYMENTS.includes(paidBy as ChickPayment) ? (paidBy as ChickPayment) : "later";
  const had = !!(await chickExpenseOf(batch._id));
  const pending = had ? false : await chicksNeedApproval(actor, batch);
  await withTransaction(async (session) => {
    batch.$session(session);
    await batch.save();
    if (had) await syncChicks(session, batch, today);
    else await recordChicks(session, actor, batch, { paidBy: how, pending, today });
  });
  return (await getBatch(actor.farmId, id, today))!;
}

/**
 * Records the chicks of a batch placed before Fowlex did it by itself, as an expense charged to it.
 * Refused if it already has one.
 */
export async function recordBatchChicks(actor: CurrentUser, id: string, paidBy: unknown, today = lagosToday()) {
  const batch = await load(actor, id);
  if (await chickExpenseOf(batch._id))
    throw new HttpError(409, "recorded", `${batch.code}'s chicks are already recorded.`);
  const how = CHICK_PAYMENTS.includes(paidBy as ChickPayment) ? (paidBy as ChickPayment) : "later";
  const pending = await chicksNeedApproval(actor, batch);
  await withTransaction((session) => recordChicks(session, actor, batch, { paidBy: how, pending, today }));
  return (await getBatch(actor.farmId, id, today))!;
}

/** Starts selling, or goes back to growing. Closing is `closeBatch`, once every bird is accounted for. */
export async function setBatchStatus(actor: CurrentUser, id: string, status: unknown, today = lagosToday()) {
  if (status !== "active" && status !== "selling")
    throw new HttpError(400, "invalid_status", "Choose growing or selling.");
  const batch = await load(actor, id);
  if (batch.status === "closed") throw new HttpError(409, "closed", "A closed batch can't be changed.");
  if (status === "selling" && batch.placedOn > today)
    throw new HttpError(409, "not_placed", "These chicks haven't been placed yet.");
  batch.status = status;
  await batch.save();
  return (await getBatch(actor.farmId, id, today))!;
}

/** Deletes a batch (kept, hidden and audited), only while nothing has been logged against it. */
export async function deleteBatch(actor: CurrentUser, id: string) {
  const batch = await load(actor, id);
  const days = (await logTotals(actor.farmId, [id])).get(id)?.days ?? 0;
  if (days)
    throw new HttpError(
      409,
      "has_logs",
      `${batch.code} has ${days} day${days === 1 ? "" : "s"} of logs. Delete those first, or close the batch instead.`,
    );
  const orders = await SalesOrderModel.countDocuments({ "lines.batchId": batch._id, status: { $ne: "cancelled" } });
  if (orders)
    throw new HttpError(
      409,
      "has_orders",
      `${batch.code} is on ${orders} sales order${orders === 1 ? "" : "s"}, so it stays.`,
    );
  await assertChicksRemovable(batch._id, batch.code);
  await withTransaction(async (session) => {
    batch.$session(session);
    await batch.softDelete();
    await dropChicks(session, batch._id);
  });
}
