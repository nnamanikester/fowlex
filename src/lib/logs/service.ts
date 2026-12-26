import "server-only";

import { Types } from "mongoose";

import {
  BAG_KG,
  bagsUsed,
  EGG_SIZES,
  type EggSize,
  kgFromBags,
  spanLabel,
  SUPPLY_CATEGORIES,
  type LogInput,
  validateLog,
} from "./rules";
import type { CurrentUser } from "@/lib/auth/current-user";
import { HttpError } from "@/lib/auth/guard";
import { placedCount } from "@/lib/batches/rules";
import { today as lagosToday } from "@/lib/dates";
import { connectDb, withTransaction } from "@/lib/db";
import { scheduleFor, vaccineFor } from "@/lib/health/rules";
import { createHealthEvent } from "@/lib/health/service";
import { mongoSort, type PageAsk, type Paged, pagedOf, skipOf, sortAsk, type SortAsk } from "@/lib/paging";
import { dropLogFeed, stockItem, syncLogFeed } from "@/lib/inventory/movements";
import { type Category, USE_OF } from "@/lib/inventory/rules";
import { InventoryItemModel } from "@/models/inventory-item";
import { BatchModel } from "@/models/batch";
import { DailyLogModel } from "@/models/daily-log";
import { SalesOrderModel } from "@/models/sales-order";

/** A saved log. `sold` is only on logs from before Sales kept the birds sold; it's 0 on new ones. */
export type LogView = LogInput & { id: string; version: number; sold: number };

type Doc = Omit<LogInput, "batchId" | "feedItemId" | "supplies"> & {
  sold?: number;
  _id: unknown;
  __v?: number;
  batchId: unknown;
  feedItemId?: unknown;
  supplies?: { itemId: unknown; quantity: number }[];
  eggs?: { collected: number; cracked?: number; sizes?: Record<EggSize, number> | null } | null;
};
const view = (l: Doc): LogView => ({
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

export type LogTotals = {
  deaths: number;
  /** Birds that fell sick, over all the logs (a bird sick twice counts twice). */
  sick: number;
  culls: number;
  sold: number;
  /** A breeder flock's cocks that died. */
  cockDeaths: number;
  feedKg: number;
  days: number;
  /** The latest weighing, if any. */
  lastWeight: { date: string; grams: number } | null;
  /** Layers: eggs collected (cracked ones too) and cracked. */
  eggs: { collected: number; cracked: number };
};
export const NO_TOTALS: LogTotals = {
  deaths: 0,
  sick: 0,
  culls: 0,
  sold: 0,
  cockDeaths: 0,
  feedKg: 0,
  days: 0,
  lastWeight: null,
  eggs: { collected: 0, cracked: 0 },
};

/**
 * Each batch's totals from its logs, in one aggregation. Birds sold count both the birds logged
 * as taken and those delivered on sales orders, so the live count follows every sale. `excludeLogId`
 * leaves one log out.
 */
export async function logTotals(
  /** The batches' farm, or farms (a business's batches). */
  farmId: string | Types.ObjectId[],
  batchIds: string[],
  excludeLogId?: string,
) {
  await connectDb();
  const ids = batchIds.filter((id) => Types.ObjectId.isValid(id)).map((id) => new Types.ObjectId(id));
  const rows = await DailyLogModel.aggregate<
    Omit<LogTotals, "eggs"> & {
      _id: Types.ObjectId;
      weights: { date: string; grams: number }[];
      eggsCollected: number;
      eggsCracked: number;
    }
  >([
    {
      $match: {
        farmId: typeof farmId === "string" ? new Types.ObjectId(farmId) : { $in: farmId },
        batchId: { $in: ids },
        ...(excludeLogId && Types.ObjectId.isValid(excludeLogId) && { _id: { $ne: new Types.ObjectId(excludeLogId) } }),
      },
    },
    { $sort: { date: 1 } },
    {
      $group: {
        _id: "$batchId",
        deaths: { $sum: "$deaths" },
        sick: { $sum: { $ifNull: ["$sick", 0] } },
        culls: { $sum: "$culls" },
        sold: { $sum: "$sold" },
        cockDeaths: { $sum: { $ifNull: ["$cockDeaths", 0] } },
        feedKg: { $sum: "$feedKg" },
        eggsCollected: { $sum: { $ifNull: ["$eggs.collected", 0] } },
        eggsCracked: { $sum: { $ifNull: ["$eggs.cracked", 0] } },
        // A week's or month's log counts every day it covers.
        days: {
          $sum: {
            $cond: [
              { $gt: ["$endDate", null] },
              {
                $add: [
                  1,
                  {
                    $dateDiff: {
                      startDate: { $dateFromString: { dateString: "$date" } },
                      endDate: { $dateFromString: { dateString: "$endDate" } },
                      unit: "day",
                    },
                  },
                ],
              },
              1,
            ],
          },
        },
        weights: {
          $push: { $cond: [{ $gt: ["$avgWeightGrams", 0] }, { date: "$date", grams: "$avgWeightGrams" }, "$$REMOVE"] },
        },
      },
    },
  ]);
  const totals = new Map(
    rows.map((r) => [
      String(r._id),
      {
        deaths: r.deaths,
        sick: r.sick,
        culls: r.culls,
        sold: r.sold,
        cockDeaths: r.cockDeaths,
        feedKg: Math.round(r.feedKg * 10) / 10,
        days: r.days,
        lastWeight: r.weights.at(-1) ?? null,
        eggs: { collected: r.eggsCollected, cracked: r.eggsCracked },
      } satisfies LogTotals,
    ]),
  );
  for (const [batchId, birds] of await deliveredBirds(ids)) {
    const t = totals.get(batchId) ?? { ...NO_TOTALS };
    totals.set(batchId, { ...t, sold: t.sold + birds });
  }
  return totals;
}

/** Birds each batch has delivered on sales orders (delivered or since invoiced). */
async function deliveredBirds(ids: Types.ObjectId[]) {
  if (!ids.length) return [];
  // Orders are the business's; the batches pin which of them count.
  const rows = await SalesOrderModel.aggregate<{ _id: Types.ObjectId; birds: number }>([
    { $match: { "lines.batchId": { $in: ids }, status: { $in: ["delivered", "invoiced"] } } },
    { $unwind: "$lines" },
    { $match: { "lines.batchId": { $in: ids } } },
    { $group: { _id: "$lines.batchId", birds: { $sum: "$lines.birds" } } },
  ]);
  return rows.map((r) => [String(r._id), r.birds] as const);
}

function clean(input: Record<string, unknown>) {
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

async function openBatch(farmId: string, batchId: unknown) {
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

function check(values: Record<keyof LogInput, unknown>, context: Parameters<typeof validateLog>[1]) {
  const errors = validateLog(values, context);
  const [field] = Object.keys(errors) as (keyof LogInput)[];
  if (field) throw new HttpError(400, "invalid_log", errors[field]!, field);
  return values as unknown as LogInput;
}

const alreadyLogged = (log: { date: string; endDate?: string | null }, id: string) =>
  new HttpError(
    409,
    "already_logged",
    `This batch already has a log for ${log.endDate ? `some of ${spanLabel(log.date, log.endDate)}` : log.date}. Open it to make changes.`,
    "date",
    { id },
  );

/** A log of the batch that covers any of these days (other than `except`). */
const overlapping = (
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

/**
 * Records a batch's day. One log per batch per day: a second is refused with the existing log's id
 * so the phone can open it. `requestId` makes a resent log (from a phone that was offline) return
 * the one already saved instead of failing.
 */
export async function createLog(
  actor: CurrentUser,
  input: Record<string, unknown>,
  { requestId }: { requestId?: string } = {},
  today = lagosToday(),
): Promise<{ log: LogView; created: boolean }> {
  await connectDb();
  const id = typeof requestId === "string" && /^[\w-]{8,64}$/.test(requestId) ? requestId : null;
  if (id) {
    const sent = await DailyLogModel.findOne({ farmId: actor.farmId, clientRequestId: id }).lean();
    if (sent) return { log: view(sent as unknown as Doc), created: false };
  }
  const values = clean(input);
  const batch = await openBatch(actor.farmId, values.batchId);
  const totals = (await logTotals(actor.farmId, [String(batch._id)])).get(String(batch._id));
  const removed = totals ? totals.deaths + totals.culls + totals.sold : 0;
  const log = check(values, {
    today,
    placedOn: batch.placedOn,
    aliveBefore: placedCount(batch) - removed,
    layer: batch.type === "layer",
    breeder: !!batch.breeder,
    cocksBefore: (batch.cocks ?? 0) - (totals?.cockDeaths ?? 0),
  });

  const existing = await overlapping(actor.farmId, batch._id, log.date, log.endDate);
  if (existing) {
    // The same log, sent again while the first copy was being saved.
    if (id && existing.clientRequestId === id) return { log: view(existing as unknown as Doc), created: false };
    throw alreadyLogged(log, String(existing._id));
  }
  await withFeed(actor, log);
  try {
    const saved = await withTransaction(async (session) => {
      const [doc] = await DailyLogModel.create(
        [{ ...log, farmId: actor.farmId, createdBy: actor.id, clientRequestId: id }],
        { session },
      );
      await syncLogFeed(session, actor, { ...log, id: String(doc._id) });
      return doc;
    });
    await recordVaccines(actor, batch, log, input.vaccines, today);
    return { log: view(saved.toObject() as unknown as Doc), created: true };
  } catch (error) {
    if ((error as { code?: number }).code !== 11000) throw error;
    // Sent twice at once, or another phone logged the same day a moment earlier.
    const sent = id ? await DailyLogModel.findOne({ farmId: actor.farmId, clientRequestId: id }).lean() : null;
    if (sent) return { log: view(sent as unknown as Doc), created: false };
    const other = await overlapping(actor.farmId, batch._id, log.date, log.endDate);
    throw alreadyLogged(log, String(other?._id ?? ""));
  }
}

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
async function recordVaccines(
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

/**
 * Checks the chosen feed is a feed item on the farm and names the log's feed after it, and works
 * out the kg from bags when feed was counted that way.
 */
async function withFeed(actor: CurrentUser, log: LogInput, before: string[] = []) {
  const farmId = actor.farmId;
  // Everything else used must be on the farm's stock list, and not feed (that has its own field).
  // Drugs and vaccines go on the batch's health record; one already on a log from before stays, so
  // the log can still be changed.
  if (log.supplies.length) {
    const ids = log.supplies.map((s) => s.itemId);
    const items = await InventoryItemModel.find({ farmId, _id: { $in: ids } }, { _id: 1, category: 1 }).lean();
    const given = items.find((i) => USE_OF[i.category as Category] === "batch" && !before.includes(String(i._id)));
    if (given)
      throw new HttpError(
        400,
        "invalid_log",
        "Drugs and vaccines go on the batch's health record, so the dose and the days before sale are kept.",
        "supplies",
      );
    const usable = items.filter(
      (i) => (SUPPLY_CATEGORIES as readonly string[]).includes(i.category) || before.includes(String(i._id)),
    );
    if (usable.length !== new Set(ids).size)
      throw new HttpError(400, "invalid_log", "Choose things from your stock (feed goes in its own box).", "supplies");
  }
  const item = log.feedItemId
    ? await InventoryItemModel.findOne({ _id: log.feedItemId, farmId, category: "feed" }).lean()
    : null;
  if (log.feedItemId && !item) throw new HttpError(400, "invalid_log", "Choose a feed from your stock.", "feedItemId");
  if (item) log.feedType = item.name.slice(0, 40);
  // Counted by bags: the kg those bags held (the item's bag size, else 25 kg).
  if (log.feedSource === "bags") {
    const used = bagsUsed({ before: log.bagLeftBefore!, opened: log.feedBags!, after: log.bagLeft! });
    log.feedKg = kgFromBags(used, item?.unit === "bag" && item.unitKg ? item.unitKg : BAG_KG);
  }
  // Feed eaten that isn't in the store: it comes off a feed item made for it, which then asks for
  // its purchase, so the feed is counted and its cost isn't lost.
  if (!item && log.feedKg > 0) {
    const made = await stockItem(null, actor, {
      name: !log.feedType ? "Feed" : /feed/i.test(log.feedType) ? log.feedType : `${log.feedType} feed`,
      category: "feed",
      unit: "bag",
      unitKg: BAG_KG,
      // Made by a log: the farm logs this feed every day, until it chooses to count it instead.
      logDaily: true,
    });
    log.feedItemId = String(made._id);
    log.feedType = made.name.slice(0, 40);
  }
}

/** The farm's vaccine item for a scheduled dose, if it has one. */
async function vaccineItem(farmId: string, dose: { vaccine: string; disease: string }) {
  const items = await InventoryItemModel.find({ farmId, category: "vaccine", archived: { $ne: true } })
    .sort({ _id: 1 })
    .lean();
  return vaccineFor(items, dose);
}
