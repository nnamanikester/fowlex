import "server-only";

import { Types } from "mongoose";

import { EGG_SIZES, type EggSize, type LogInput } from "../rules";
import { HttpError } from "@/lib/auth/guard";
import { connectDb } from "@/lib/db";
import { mongoSort, type PageAsk, type Paged, pagedOf, skipOf, sortAsk, type SortAsk } from "@/lib/paging";
import { DailyLogModel } from "@/models/daily-log";

/** A saved log. `sold` is only on logs from before Sales kept the birds sold; it's 0 on new ones. */
export type LogView = LogInput & {
  id: string;
  version: number;
  sold: number;
  /** What was seen when the birds weren't alright, and its photo (the farm's day). */
  signs: string[];
  photo: { url: string; name: string } | null;
};

export type Doc = Omit<LogInput, "batchId" | "feedItemId" | "supplies"> & {
  sold?: number;
  _id: unknown;
  __v?: number;
  batchId: unknown;
  feedItemId?: unknown;
  supplies?: { itemId: unknown; quantity: number }[];
  eggs?: { collected: number; cracked?: number; sizes?: Record<EggSize, number> | null } | null;
  signs?: string[];
  photo?: { url: string; name?: string } | null;
};
export const view = (l: Doc): LogView => ({
  id: String(l._id),
  version: l.__v ?? 0,
  batchId: String(l.batchId),
  date: l.date,
  endDate: l.endDate ?? null,
  deaths: l.deaths,
  sick: l.sick ?? 0,
  culls: l.culls,
  sold: l.sold ?? 0,
  cockDeaths: l.cockDeaths ?? 0,
  feedKg: l.feedKg,
  feedSource: l.feedSource ?? "kg",
  feedBags: l.feedBags ?? null,
  bagLeftBefore: l.bagLeftBefore ?? null,
  bagLeft: l.bagLeft ?? null,
  entry: l.entry ?? "detailed",
  feedType: l.feedType ?? "",
  feedItemId: l.feedItemId ? String(l.feedItemId) : null,
  waterLitres: l.waterLitres ?? null,
  avgWeightGrams: l.avgWeightGrams ?? null,
  notes: l.notes ?? "",
  signs: l.signs ?? [],
  photo: l.photo ? { url: l.photo.url, name: l.photo.name ?? "" } : null,
  supplies: (l.supplies ?? []).map((s) => ({ itemId: String(s.itemId), quantity: s.quantity })),
  eggs: l.eggs
    ? {
        collected: l.eggs.collected,
        cracked: l.eggs.cracked ?? 0,
        sizes: l.eggs.sizes
          ? (Object.fromEntries(EGG_SIZES.map((k) => [k, l.eggs!.sizes![k] ?? 0])) as Record<EggSize, number>)
          : null,
      }
    : null,
});

/** A batch's logs, newest day first. */
export async function listLogs(farmId: string, batchId: string): Promise<LogView[]> {
  await connectDb();
  if (!Types.ObjectId.isValid(batchId)) return [];
  const logs = await DailyLogModel.find({ farmId, batchId }).sort({ date: -1 }).lean();
  return logs.map((l) => view(l as unknown as Doc));
}

/** What a batch's logs can be ordered by, in the database. */
export const LOG_SORTS = ["date", "deaths", "feed"] as const;
export type LogSort = (typeof LOG_SORTS)[number];
const LOG_SORT_FIELDS: Record<LogSort, string | string[]> = {
  date: "date",
  deaths: ["deaths", "date"],
  feed: ["feedKg", "date"],
};

/** A batch's logs' filters and order from an address; 400 on a day or order that can't be. */
export function logFilters(params: URLSearchParams) {
  const date = params.get("date") || undefined;
  if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date))
    throw new HttpError(400, "invalid", "Ask for a day as YYYY-MM-DD.", "date");
  return { batchId: params.get("batchId") ?? "", date, sort: sortAsk(params, LOG_SORTS) };
}

/**
 * A page of a batch's logs, newest day first (or in the order asked for), with how many there
 * are: with `date`, only the log that covers that day (its own day, or the week's or month's it
 * falls in), found in the database.
 */
export async function pageLogs(
  farmId: string,
  batchId: string,
  { date, sort }: { date?: string; sort?: SortAsk<LogSort> },
  ask: PageAsk,
): Promise<Paged<LogView>> {
  await connectDb();
  if (!Types.ObjectId.isValid(batchId)) return pagedOf([], 0, ask);
  const query = {
    farmId,
    batchId,
    ...(date && { date: { $lte: date }, $or: [{ endDate: { $gte: date } }, { endDate: null, date }] }),
  };
  const [logs, total] = await Promise.all([
    DailyLogModel.find(query)
      .sort(mongoSort(sort, LOG_SORT_FIELDS, { date: -1, _id: -1 }))
      .skip(skipOf(ask))
      .limit(ask.size)
      .lean(),
    DailyLogModel.countDocuments(query),
  ]);
  return pagedOf(
    logs.map((l) => view(l as unknown as Doc)),
    total,
    ask,
  );
}
