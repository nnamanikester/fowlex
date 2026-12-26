import "server-only";

import { Types } from "mongoose";

import { type LogInput } from "../rules";
import type { CurrentUser } from "@/lib/auth/current-user";
import { HttpError } from "@/lib/auth/guard";
import { placedCount } from "@/lib/batches/rules";
import { today as lagosToday } from "@/lib/dates";
import { connectDb, withTransaction } from "@/lib/db";
import { scheduleFor } from "@/lib/health/rules";
import { createHealthEvent } from "@/lib/health/service";
import { dropLogFeed, stockItem, syncLogFeed } from "@/lib/inventory/movements";
import { InventoryItemModel } from "@/models/inventory-item";
import { DailyLogModel } from "@/models/daily-log";

import { alreadyLogged, check, clean, openBatch, overlapping } from "./checks";
import { vaccineItem, withFeed } from "./feed";
import { logTotals } from "./totals";
import { type Doc, type LogView, view } from "./views";

async function load(actor: CurrentUser, id: string) {
  await connectDb();
  const log = Types.ObjectId.isValid(id) ? await DailyLogModel.findOne({ _id: id, farmId: actor.farmId }) : null;
  if (!log) throw new HttpError(404, "not_found", "That log doesn't exist any more.");
  return log;
}

/**
 * The vaccines and medicine given that day (or week): doses ticked from the schedule, and any
 * other vaccine or medicine typed by name. Each goes on the batch's health record like one entered
 * there, and comes off stock: the item chosen, else the farm's vaccine for that dose, else an item
 * made for it, which then asks for its purchase. A scheduled dose already recorded is left as it is.
 */
export async function recordVaccines(
  actor: CurrentUser,
  batch: { _id: unknown; breed: string },
  log: LogInput,
  given: unknown,
  today: string,
) {
  if (!Array.isArray(given)) return;
  const schedule = scheduleFor(batch.breed);
  for (const raw of given as Record<string, unknown>[]) {
    // A dose from the schedule, or any vaccine or medicine typed by name.
    const dose = schedule.find((d) => d.key === raw?.scheduleKey);
    const product = typeof raw?.product === "string" ? raw.product.trim() : "";
    if (!dose && !product) continue;
    const kind = dose ? "vaccination" : raw.kind === "medication" ? "medication" : "vaccination";
    // Always from stock: the item chosen, else the farm's vaccine for this dose, else one made for
    // it (empty, so it asks for its purchase). One bottle unless the log says how many.
    const item =
      typeof raw.itemId === "string" && Types.ObjectId.isValid(raw.itemId)
        ? raw.itemId
        : String(
            (dose && (await vaccineItem(actor.farmId, dose)))?._id ??
              (
                await stockItem(null, actor, {
                  name: dose ? dose.vaccine : product,
                  category: kind === "medication" ? "medication" : "vaccine",
                  unit: kind === "medication" ? "bottle" : "vial",
                })
              )._id,
          );
    const used = typeof raw.quantity === "number" && raw.quantity > 0 ? raw.quantity : 1;
    // The days before birds can go for meat: the drug's own, set once on its item.
    const withdrawalDays =
      (await InventoryItemModel.findOne({ _id: item, farmId: actor.farmId }, { withdrawalDays: 1 }).lean())
        ?.withdrawalDays ?? 0;
    try {
      await createHealthEvent(
        actor,
        {
          batchId: String(batch._id),
          date: log.endDate ?? log.date,
          kind,
          product: dose ? dose.vaccine : product,
          scheduleKey: dose ? dose.key : null,
          route: dose ? dose.route : "",
          dose: "",
          givenBy: actor.name,
          costKobo: 0,
          itemId: item,
          quantity: used,
          withdrawalDays,
          notes: "From the daily log",
        },
        {},
        today,
      );
    } catch (error) {
      if ((error as { code?: string }).code !== "already_given") throw error;
    }
  }
}

/** Changes a log, from a form no older than the last save. The batch can't change; the day can. */
export async function updateLog(
  actor: CurrentUser,
  id: string,
  input: Record<string, unknown>,
  version: unknown,
  today = lagosToday(),
): Promise<LogView> {
  const doc = await load(actor, id);
  const values = clean({ ...input, batchId: String(doc.batchId) });
  const batch = await openBatch(actor.farmId, values.batchId);
  if (typeof version !== "number" || version !== doc.__v)
    throw new HttpError(409, "stale", "Someone changed this log while you were editing. Open it again.");
  const totals = (await logTotals(actor.farmId, [String(batch._id)], id)).get(String(batch._id));
  // Birds an older log recorded as taken for sale stay gone: that figure can't be edited any more.
  const removed = (totals ? totals.deaths + totals.culls + totals.sold : 0) + (doc.sold ?? 0);
  const log = check(values, {
    today,
    placedOn: batch.placedOn,
    aliveBefore: placedCount(batch) - removed,
    layer: batch.type === "layer",
    breeder: !!batch.breeder,
    cocksBefore: (batch.cocks ?? 0) - (totals?.cockDeaths ?? 0),
  });

  const clash = await overlapping(actor.farmId, batch._id, log.date, log.endDate, doc._id);
  if (clash) throw alreadyLogged(log, String(clash._id));
  await withFeed(
    actor,
    log,
    (doc.supplies ?? []).map((s) => String(s.itemId)),
  );
  doc.set({ ...log, batchId: batch._id });
  try {
    await withTransaction(async (session) => {
      doc.$session(session);
      await doc.save();
      await syncLogFeed(session, actor, { ...log, id });
    });
  } catch (error) {
    if ((error as { name?: string }).name === "VersionError")
      throw new HttpError(409, "stale", "Someone changed this log while you were editing. Open it again.");
    throw error;
  }
  await recordVaccines(actor, batch, log, input.vaccines, today);
  return view(doc.toObject() as unknown as Doc);
}

/** Removes a log (kept, hidden and audited). Not on a closed batch. */
export async function deleteLog(actor: CurrentUser, id: string) {
  const doc = await load(actor, id);
  await openBatch(actor.farmId, String(doc.batchId));
  await withTransaction(async (session) => {
    doc.$session(session);
    await doc.softDelete();
    await dropLogFeed(session, actor, id);
  });
}
