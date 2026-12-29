import "server-only";

import { type ClientSession, Types } from "mongoose";

import { type LogInput } from "../rules";
import { check, clean } from "../service/checks";
import { logTotals } from "../service/totals";
import { medicineGiven, saveGiven } from "./medicine";
import { finishedUse, saveFinished } from "./store";
import { answersFor, cleanFarmDay, type FarmDayInput, type Photo, type Sign } from "./rules";
import type { CurrentUser } from "@/lib/auth/current-user";
import { HttpError } from "@/lib/auth/guard";
import { placedCount } from "@/lib/batches/rules";
import { isISODate, today as lagosToday } from "@/lib/dates";
import { connectDb, withTransaction } from "@/lib/db";
import { syncLogFeed } from "@/lib/inventory/movements";
import { requestIdOf, sentBefore } from "@/lib/offline/once";
import { BatchModel } from "@/models/batch";
import { DailyLogModel } from "@/models/daily-log";
import { FarmDayModel } from "@/models/farm-day";

/** A batch logged on its own that day (the old way): kept as it is, and shown in the farm's day. */
export type KeptLog = { batchId: string; code: string; logId: string; deaths: number; culls: number };

/** The farm's day as saved: the answers as given, each batch's own log under it, and those kept. */
export type FarmDayView = {
  id: string;
  version: number;
  date: string;
  answers: FarmDayInput;
  logs: { batchId: string; logId: string }[];
  kept: KeptLog[];
};

type DayDoc = { _id: Types.ObjectId; __v?: number; date: string; answers?: unknown };

/** Batches on the farm with birds that day, in code order, and each one's birds before the day's own log. */
async function withBirds(farmId: string, date: string, dayId: Types.ObjectId | null) {
  const open = await BatchModel.find({
    farmId,
    status: { $ne: "closed" },
    pickedUp: { $ne: false },
    placedOn: { $lte: date },
  })
    .sort({ code: 1 })
    .lean();
  if (!open.length) return [];
  const ids = open.map((b) => String(b._id));
  const totals = await logTotals(farmId, ids);
  // The farm's day already saved: its own logs don't count against the birds it's saying about.
  const own = dayId ? await DailyLogModel.find({ farmId, farmDayId: dayId }).lean() : [];
  return open
    .map((batch) => {
      const t = totals.get(String(batch._id));
      const mine = own.find((l) => String(l.batchId) === String(batch._id));
      const removed = (t ? t.deaths + t.culls + t.sold : 0) - (mine ? mine.deaths + mine.culls : 0);
      const cocks = (batch.cocks ?? 0) - (t?.cockDeaths ?? 0) + (mine?.cockDeaths ?? 0);
      return { batch, alive: placedCount(batch) - removed, cocks };
    })
    .filter((b) => b.alive > 0);
}

async function view(doc: DayDoc, farmId: string): Promise<FarmDayView> {
  const logs = await DailyLogModel.find({ farmId, farmDayId: doc._id }, { batchId: 1 }).lean();
  const kept = await keptOn(farmId, doc.date, doc._id);
  const answers = (doc.answers ?? {}) as Partial<FarmDayInput>;
  return {
    id: String(doc._id),
    version: doc.__v ?? 0,
    date: doc.date,
    answers: {
      date: doc.date,
      batches: answers.batches ?? [],
      medicine: answers.medicine ?? [],
      finished: answers.finished ?? [],
    },
    logs: logs.map((l) => ({ batchId: String(l.batchId), logId: String(l._id) })),
    kept,
  };
}

/** Logs that cover the day but aren't the farm's day's: a batch logged on its own, or a week logged together. */
async function keptOn(farmId: string, date: string, dayId: Types.ObjectId | null): Promise<KeptLog[]> {
  const logs = await DailyLogModel.find({
    farmId,
    farmDayId: { $ne: dayId },
    date: { $lte: date },
    $or: [{ date }, { endDate: { $gte: date } }],
  }).lean();
  if (!logs.length) return [];
  const codes = new Map(
    (await BatchModel.find({ farmId, _id: { $in: logs.map((l) => l.batchId) } }, { code: 1 }).lean()).map((b) => [
      String(b._id),
      b.code,
    ]),
  );
  return logs.map((l) => ({
    batchId: String(l.batchId),
    code: codes.get(String(l.batchId)) ?? "",
    logId: String(l._id),
    deaths: l.deaths,
    culls: l.culls,
  }));
}

/** The farm's day on `date`, or null when nobody has logged it yet. */
export async function farmDayOn(farmId: string, date: string): Promise<FarmDayView | null> {
  await connectDb();
  if (!isISODate(date)) throw new HttpError(400, "invalid_date", "Choose the day.", "date");
  const doc = await FarmDayModel.findOne({ farmId, date }).lean();
  return doc ? view(doc as unknown as DayDoc, farmId) : null;
}

const dayLogged = (doc: DayDoc) =>
  new HttpError(409, "day_logged", "The farm's day is already logged. Open it to change it.", "date", {
    id: String(doc._id),
    version: doc.__v ?? 0,
  });

/**
 * Records the farm's day: one save, every batch with birds. Each batch gets its own day's log under
 * it (deaths, culls, eggs, a weight), in one transaction, so batch pages, costs and profit read as
 * before; a batch not named had a fine day. One a farm a day: sent twice with the same `requestId`
 * (the outbox), it's saved once; saved again with the `version` it was opened at, it changes. A
 * batch already logged on its own that day is kept as it is (`kept`).
 */
export async function saveFarmDay(
  actor: CurrentUser,
  input: Record<string, unknown>,
  { requestId, version }: { requestId?: string; version?: unknown } = {},
  today = lagosToday(),
): Promise<{ day: FarmDayView; created: boolean }> {
  await connectDb();
  const farmId = actor.farmId;
  const id = requestIdOf(requestId);
  const sent = await sentBefore(FarmDayModel, { farmId }, id);
  if (sent) return { day: await view(sent as unknown as DayDoc, farmId), created: false };

  const answers = cleanFarmDay(input);
  if (!isISODate(answers.date)) throw new HttpError(400, "invalid_log", "Choose the day.", "date");
  if (answers.date > today)
    throw new HttpError(400, "invalid_log", "Log today or an earlier day, not the future.", "date");

  const existing = await FarmDayModel.findOne({ farmId, date: answers.date });
  if (existing && version === undefined) throw dayLogged(existing.toObject() as unknown as DayDoc);
  if (existing && version !== existing.__v)
    throw new HttpError(409, "stale", "Someone changed the farm's day while you were on it. Open it again.");
  if (!existing && version !== undefined)
    throw new HttpError(404, "not_found", "That day isn't logged any more. Log it again.");

  const dayId = existing?._id ?? new Types.ObjectId();
  const batches = await withBirds(farmId, answers.date, existing?._id ?? null);
  const kept = new Set((await keptOn(farmId, answers.date, dayId)).map((k) => k.batchId));
  // Each batch's day, checked before anything is saved: one mistake saves nothing.
  const logs = batches
    .filter(({ batch }) => !kept.has(String(batch._id)))
    .map(({ batch, alive, cocks }) => {
      const said = answersFor(answers, String(batch._id));
      const values = clean({
        ...said,
        batchId: String(batch._id),
        date: answers.date,
        endDate: null,
        sick: 0,
        feedSource: "kg",
        feedKg: 0,
        entry: "farm",
      });
      try {
        const log = check(values, {
          today,
          placedOn: batch.placedOn,
          aliveBefore: alive,
          layer: batch.type === "layer",
          breeder: !!batch.breeder,
          cocksBefore: cocks,
        });
        return { log, signs: said.signs, photo: said.photo };
      } catch (error) {
        const e = error as HttpError;
        throw new HttpError(e.status, e.code, `${batch.code}: ${e.message}`, `${String(batch._id)}.${e.field}`);
      }
    });

  const given = await medicineGiven(
    farmId,
    answers.date,
    answers.medicine,
    batches.map((b) => b.batch),
    existing?._id ?? null,
  );

  const finished = await finishedUse(farmId, answers.date, answers.finished);

  try {
    const saved = await withTransaction(async (session) => {
      const doc = existing ?? new FarmDayModel({ _id: dayId, farmId, createdBy: actor.id, clientRequestId: id });
      doc.set({
        date: answers.date,
        answers: { batches: answers.batches, medicine: answers.medicine, finished: answers.finished },
      });
      doc.markModified("answers");
      doc.$session(session);
      await doc.save();
      for (const day of logs) await saveBatchDay(session, actor, dayId, day);
      await saveGiven(session, actor, dayId, answers.date, given);
      await saveFinished(session, actor, dayId, answers.date, finished);
      return doc;
    });
    return { day: await view(saved.toObject() as unknown as DayDoc, farmId), created: !existing };
  } catch (error) {
    if ((error as { name?: string }).name === "VersionError")
      throw new HttpError(409, "stale", "Someone changed the farm's day while you were on it. Open it again.");
    if ((error as { code?: number }).code !== 11000) throw error;
    // Sent twice at once, or another phone logged the farm's day a moment earlier.
    const again = await sentBefore(FarmDayModel, { farmId }, id);
    if (again) return { day: await view(again as unknown as DayDoc, farmId), created: false };
    const other = await FarmDayModel.findOne({ farmId, date: answers.date }).lean();
    if (other) throw dayLogged(other as unknown as DayDoc);
    throw new HttpError(409, "already_logged", "A batch was logged on its own a moment ago. Open the day again.");
  }
}

/** One batch's log under the farm's day: made the first time, changed after. */
async function saveBatchDay(
  session: ClientSession,
  actor: CurrentUser,
  dayId: Types.ObjectId,
  { log, signs, photo }: { log: LogInput; signs: Sign[]; photo: Photo | null },
) {
  const doc =
    (await DailyLogModel.findOne({ farmId: actor.farmId, farmDayId: dayId, batchId: log.batchId }).session(session)) ??
    new DailyLogModel({ farmId: actor.farmId, farmDayId: dayId, createdBy: actor.id });
  doc.set({ ...log, signs, photo, batchId: new Types.ObjectId(log.batchId) });
  doc.$session(session);
  await doc.save();
  await syncLogFeed(session, actor, { ...log, id: String(doc._id) });
}
