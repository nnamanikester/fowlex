import "server-only";

import { Types } from "mongoose";

import { EGG_SIZES, spanLabel, type LogInput, validateLog } from "../rules";
import { HttpError } from "@/lib/auth/guard";
import { BatchModel } from "@/models/batch";
import { DailyLogModel } from "@/models/daily-log";

export function clean(input: Record<string, unknown>) {
  const num = (v: unknown, empty: number | null) => (v === "" || v === undefined || v === null ? empty : v);
  const bags = input.feedSource === "bags";
  return {
    batchId: input.batchId,
    date: input.date,
    // A span of one day is just a day.
    endDate: input.endDate === "" || input.endDate === undefined || input.endDate === input.date ? null : input.endDate,
    deaths: num(input.deaths, 0),
    sick: num(input.sick, 0),
    culls: num(input.culls, 0),
    cockDeaths: num(input.cockDeaths, 0),
    feedSource: input.feedSource ?? "kg",
    // Worked out from the bags on the server (withFeed); a typed figure is ignored.
    feedKg: bags ? 0 : num(input.feedKg, 0),
    feedBags: bags ? num(input.feedBags, 0) : null,
    bagLeftBefore: bags ? input.bagLeftBefore : null,
    bagLeft: bags ? input.bagLeft : null,
    entry: input.entry ?? "detailed",
    feedType: typeof input.feedType === "string" ? input.feedType.trim() : (input.feedType ?? ""),
    feedItemId: input.feedItemId === "" || input.feedItemId === undefined ? null : input.feedItemId,
    waterLitres: num(input.waterLitres, null),
    avgWeightGrams: num(input.avgWeightGrams, null),
    notes: typeof input.notes === "string" ? input.notes.trim() : (input.notes ?? ""),
    supplies: Array.isArray(input.supplies)
      ? (input.supplies as Record<string, unknown>[])
          .filter((s) => s && s.itemId !== "" && s.quantity !== "" && s.quantity !== null && s.quantity !== undefined)
          .map((s) => ({ itemId: s.itemId, quantity: s.quantity }))
      : (input.supplies ?? []),
    eggs: cleanEggs(input.eggs),
  } as Record<keyof LogInput, unknown>;
}

/** Eggs as sent: empty counts are 0, no sizes is null, and nothing collected or cracked is no eggs. */
function cleanEggs(raw: unknown) {
  if (raw === null || raw === undefined || raw === "") return null;
  if (typeof raw !== "object") return raw;
  const e = raw as Record<string, unknown>;
  const n = (v: unknown) => (v === "" || v === undefined || v === null ? 0 : v);
  const sizes =
    e.sizes && typeof e.sizes === "object"
      ? Object.fromEntries(EGG_SIZES.map((k) => [k, n((e.sizes as Record<string, unknown>)[k])]))
      : null;
  const graded = sizes && Object.values(sizes).some((v) => v !== 0);
  return { collected: n(e.collected), cracked: n(e.cracked), sizes: graded ? sizes : null };
}

export async function openBatch(farmId: string, batchId: unknown) {
  const batch =
    typeof batchId === "string" && Types.ObjectId.isValid(batchId)
      ? await BatchModel.findOne({ _id: batchId, farmId }).lean()
      : null;
  if (!batch) throw new HttpError(400, "invalid_log", "Choose a batch on the farm.", "batchId");
  if (batch.status === "closed")
    throw new HttpError(409, "closed", `${batch.code} is closed, so its logs can't change.`);
  if (batch.pickedUp === false)
    throw new HttpError(409, "not_picked_up", `${batch.code}'s chicks haven't been picked up yet.`);
  return batch;
}

export function check(values: Record<keyof LogInput, unknown>, context: Parameters<typeof validateLog>[1]) {
  const errors = validateLog(values, context);
  const [field] = Object.keys(errors) as (keyof LogInput)[];
  if (field) throw new HttpError(400, "invalid_log", errors[field]!, field);
  return values as unknown as LogInput;
}

/** What a phone is told about the log already saved for those days, to show beside its own (docs/offline.md). */
export type SavedLog = {
  id: string;
  version: number;
  date: string;
  endDate: string | null;
  deaths: number;
  sick: number;
  culls: number;
  cockDeaths: number;
  feedKg: number;
  eggs: number | null;
};

type Saved = {
  _id: unknown;
  __v?: number;
  date: string;
  endDate?: string | null;
  deaths?: number;
  sick?: number;
  culls?: number;
  cockDeaths?: number;
  feedKg?: number;
  eggs?: { collected?: number } | null;
};

/** The saved log, as `already_logged` carries it. */
export const savedLog = (doc: Saved): SavedLog => ({
  id: String(doc._id),
  version: doc.__v ?? 0,
  date: doc.date,
  endDate: doc.endDate ?? null,
  deaths: doc.deaths ?? 0,
  sick: doc.sick ?? 0,
  culls: doc.culls ?? 0,
  cockDeaths: doc.cockDeaths ?? 0,
  feedKg: doc.feedKg ?? 0,
  eggs: doc.eggs ? (doc.eggs.collected ?? 0) : null,
});

/** Those days already have a log (from another phone, say): refused, with the saved one to show beside. */
export const alreadyLogged = (log: { date: string; endDate?: string | null }, saved: Saved | null) =>
  new HttpError(
    409,
    "already_logged",
    `This batch already has a log for ${log.endDate ? `some of ${spanLabel(log.date, log.endDate)}` : log.date}. Open it to make changes.`,
    "date",
    saved ? { id: String(saved._id), saved: savedLog(saved) } : { id: "" },
  );

/** A log of the batch that covers any of these days (other than `except`). */
export const overlapping = (
  farmId: string,
  batchId: Types.ObjectId,
  from: string,
  to: string | null,
  except?: Types.ObjectId,
) =>
  DailyLogModel.findOne({
    farmId,
    batchId,
    date: { $lte: to ?? from },
    $or: [{ endDate: { $gte: from } }, { endDate: null, date: { $gte: from } }],
    ...(except ? { _id: { $ne: except } } : {}),
  }).lean();
