import "server-only";

import { type ClientSession, Types } from "mongoose";

import { type AssetInput, type AssetKind, type AssetStatus, bookValue, depreciationFor, validateAsset } from "./rules";
import type { CurrentUser } from "@/lib/auth/current-user";
import { HttpError } from "@/lib/auth/guard";
import { isISODate, today as lagosToday } from "@/lib/dates";
import { connectDb } from "@/lib/db";
import { PAGE_SIZE, type PageAsk, type Paged, pagedOf, skipOf } from "@/lib/paging";
import { AssetModel } from "@/models/asset";

export type AssetView = AssetInput & {
  id: string;
  version: number;
  status: AssetStatus;
  disposedOn: string | null;
  proceedsKobo: number;
  expenseId: string | null;
  /** Worth now, and this month's depreciation. */
  bookValueKobo: number;
  monthlyKobo: number;
};

type Doc = AssetInput & {
  _id: unknown;
  __v?: number;
  status: AssetStatus;
  disposedOn?: string | null;
  proceedsKobo?: number;
  expenseId?: unknown;
};
const view = (a: Doc, today: string): AssetView => ({
  id: String(a._id),
  version: a.__v ?? 0,
  name: a.name,
  kind: a.kind,
  costKobo: a.costKobo,
  salvageKobo: a.salvageKobo ?? 0,
  purchasedOn: a.purchasedOn,
  usefulLifeMonths: a.usefulLifeMonths,
  notes: a.notes ?? "",
  status: a.status,
  disposedOn: a.disposedOn ?? null,
  proceedsKobo: a.proceedsKobo ?? 0,
  expenseId: a.expenseId ? String(a.expenseId) : null,
  bookValueKobo: a.status === "in-use" ? bookValue(a, today) : 0,
  monthlyKobo: depreciationFor(a, today.slice(0, 7)),
});

/** Newest first; the id settles equipment bought the same moment, so pages never repeat or skip one. */
const NEWEST = { purchasedOn: -1, createdAt: -1, _id: -1 } as const;

/**
 * The business's equipment (every farm's and the shared), newest first, every piece: for choices
 * (the hatchery's incubators, `kind`), not for the equipment list, which pages (`pageAssets`).
 */
export async function listAssets(businessId: string, today = lagosToday(), { kind }: { kind?: AssetKind } = {}) {
  await connectDb();
  const docs = await AssetModel.find({ businessId, ...(kind && { kind }) })
    .sort(NEWEST)
    .lean();
  return docs.map((d) => view(d as unknown as Doc, today));
}

/** One piece of equipment, as the list shows it; null when it isn't the business's. */
export async function getAsset(businessId: string, id: string, today = lagosToday()): Promise<AssetView | null> {
  await connectDb();
  if (!Types.ObjectId.isValid(id)) return null;
  const doc = await AssetModel.findOne({ _id: id, businessId }).lean();
  return doc ? view(doc as unknown as Doc, today) : null;
}

/** What all the equipment comes to (every page's): worth now, how many are in use, this month's depreciation. */
export type AssetTotals = { worthKobo: number; inUse: number; monthlyKobo: number };
export type AssetPage = Paged<AssetView> & { totals: AssetTotals };

/**
 * The equipment list, a page at a time, newest first, with how many there are and its totals,
 * worked out in the database by the same straight-line rules as `bookValue` and `depreciationFor`
 * (src/lib/assets/rules.ts), so no page needs every piece loaded.
 */
export async function pageAssets(
  businessId: string,
  ask: PageAsk = { page: 1, size: PAGE_SIZE },
  today = lagosToday(),
): Promise<AssetPage> {
  await connectDb();
  const [docs, total, [sums]] = await Promise.all([
    AssetModel.find({ businessId }).sort(NEWEST).skip(skipOf(ask)).limit(ask.size).lean(),
    AssetModel.countDocuments({ businessId }),
    AssetModel.aggregate<AssetTotals>([{ $match: { businessId: new Types.ObjectId(businessId) } }, ...totalsOf(today)]),
  ]);
  return {
    ...pagedOf(
      docs.map((d) => view(d as unknown as Doc, today)),
      total,
      ask,
    ),
    totals: { worthKobo: sums?.worthKobo ?? 0, inUse: sums?.inUse ?? 0, monthlyKobo: sums?.monthlyKobo ?? 0 },
  };
}

/** A `YYYY-MM-DD` field's month as a count of months, like `monthIndex` in the rules. */
const monthOf = (field: string) => ({
  $add: [
    { $multiply: [{ $toInt: { $substrBytes: [field, 0, 4] } }, 12] },
    { $toInt: { $substrBytes: [field, 5, 2] } },
    -1,
  ],
});

/** The pipeline stages summing book value (in use), how many are in use, and this month's depreciation. */
function totalsOf(today: string) {
  const now = Number(today.slice(0, 4)) * 12 + Number(today.slice(5, 7)) - 1;
  return [
    {
      $project: {
        status: 1,
        life: "$usefulLifeMonths",
        cost: "$costKobo",
        // Months since it was bought (0 in its first month), and the month it was sold or scrapped.
        n: { $subtract: [now, monthOf("$purchasedOn")] },
        gone: { $cond: [{ $ifNull: ["$disposedOn", false] }, monthOf("$disposedOn"), null] },
        spread: { $max: [0, { $subtract: ["$costKobo", { $ifNull: ["$salvageKobo", 0] }] }] },
      },
    },
    { $addFields: { monthly: { $floor: { $divide: ["$spread", "$life"] } } } },
    {
      $addFields: {
        // This month's depreciation: none before it was bought, after its life, or after it went.
        thisMonth: {
          $cond: [
            {
              $or: [
                { $lt: ["$n", 0] },
                { $gte: ["$n", "$life"] },
                { $and: [{ $ne: ["$gone", null] }, { $gt: [now, "$gone"] }] },
              ],
            },
            0,
            {
              $cond: [
                { $eq: ["$n", { $subtract: ["$life", 1] }] },
                { $subtract: ["$spread", { $multiply: ["$monthly", { $subtract: ["$life", 1] }] }] },
                "$monthly",
              ],
            },
          ],
        },
        // Months depreciated so far, this one included; the last settles the rounding.
        done: { $min: ["$life", { $max: [0, { $add: ["$n", 1] }] }] },
      },
    },
    {
      $group: {
        _id: null,
        worthKobo: {
          $sum: {
            $cond: [
              { $eq: ["$status", "in-use"] },
              {
                $subtract: [
                  "$cost",
                  { $cond: [{ $eq: ["$done", "$life"] }, "$spread", { $multiply: ["$done", "$monthly"] }] },
                ],
              },
              0,
            ],
          },
        },
        inUse: { $sum: { $cond: [{ $eq: ["$status", "in-use"] }, 1, 0] } },
        monthlyKobo: { $sum: "$thisMonth" },
      },
    },
  ];
}

function clean(input: Record<string, unknown>, today: string): AssetInput {
  const values = {
    name: typeof input.name === "string" ? input.name.trim().replace(/\s+/g, " ") : input.name,
    kind: input.kind,
    costKobo: input.costKobo,
    salvageKobo: input.salvageKobo === undefined || input.salvageKobo === "" ? 0 : input.salvageKobo,
    purchasedOn: input.purchasedOn === undefined || input.purchasedOn === "" ? today : input.purchasedOn,
    usefulLifeMonths: input.usefulLifeMonths,
    notes: typeof input.notes === "string" ? input.notes.trim() : (input.notes ?? ""),
  };
  const errors = validateAsset(values, { today });
  const [field] = Object.keys(errors) as (keyof AssetInput)[];
  if (field) throw new HttpError(400, "invalid_asset", errors[field]!, field);
  return values as AssetInput;
}

/** Adds equipment the farm already has (bought before Fowlex, or paid for elsewhere). */
export async function createAsset(actor: CurrentUser, input: Record<string, unknown>, today = lagosToday()) {
  const values = clean(input, today);
  await connectDb();
  const doc = await AssetModel.create({
    ...values,
    farmId: actor.farmId,
    businessId: actor.businessId,
    createdBy: actor.id,
  });
  return view(doc.toObject() as unknown as Doc, today);
}

/**
 * Equipment bought through Spend money: made with the expense, in its transaction. Its cost and day
 * are the expense's. Checked first (without saving) by `checkAssetFromExpense`.
 */
export function checkAssetFromExpense(input: unknown, expense: { amountKobo: number; date: string }, today: string) {
  const a = (input ?? {}) as Record<string, unknown>;
  try {
    return clean({ ...a, costKobo: expense.amountKobo, purchasedOn: expense.date }, today);
  } catch (error) {
    const e = error as HttpError;
    throw new HttpError(400, e.code, e.message, `asset.${e.field}`);
  }
}

export async function createAssetFromExpense(
  session: ClientSession,
  actor: CurrentUser,
  values: AssetInput,
  expenseId: Types.ObjectId,
  farmId: Types.ObjectId | string | null = actor.farmId,
) {
  await AssetModel.create([{ ...values, expenseId, farmId, businessId: actor.businessId, createdBy: actor.id }], {
    session,
  });
}

async function load(actor: CurrentUser, id: string) {
  await connectDb();
  const doc = Types.ObjectId.isValid(id) ? await AssetModel.findOne({ _id: id, businessId: actor.businessId }) : null;
  if (!doc) throw new HttpError(404, "not_found", "That equipment doesn't exist any more.");
  return doc;
}

const stale = () =>
  new HttpError(409, "stale", "Someone changed this equipment while you were editing. Open it again.");

/** Saves equipment from a form no older than the last save. Bought through an expense, its cost and day stay the expense's. */
export async function updateAsset(
  actor: CurrentUser,
  id: string,
  input: Record<string, unknown>,
  version: unknown,
  today = lagosToday(),
) {
  const doc = await load(actor, id);
  if (typeof version !== "number" || version !== doc.__v) throw stale();
  const values = clean(
    doc.expenseId ? { ...input, costKobo: doc.costKobo, purchasedOn: doc.purchasedOn } : input,
    today,
  );
  doc.set(values);
  try {
    await doc.save();
  } catch (error) {
    if ((error as { name?: string }).name === "VersionError") throw stale();
    throw error;
  }
  return view(doc.toObject() as unknown as Doc, today);
}

/** Records equipment sold (for how much) or scrapped: it stops depreciating after that month. */
export async function disposeAsset(
  actor: CurrentUser,
  id: string,
  input: Record<string, unknown>,
  today = lagosToday(),
) {
  const doc = await load(actor, id);
  if (doc.status !== "in-use") throw new HttpError(409, "disposed", `${doc.name} is already ${doc.status}.`);
  const status = input.status;
  if (status !== "sold" && status !== "scrapped")
    throw new HttpError(400, "invalid_asset", "Choose sold or scrapped.", "status");
  const on = input.disposedOn === undefined || input.disposedOn === "" ? today : input.disposedOn;
  if (typeof on !== "string" || !isISODate(on) || on > today || on < doc.purchasedOn)
    throw new HttpError(400, "invalid_asset", "Choose a day from when it was bought to today.", "disposedOn");
  const proceeds = status === "sold" ? (input.proceedsKobo ?? 0) : 0;
  if (typeof proceeds !== "number" || !Number.isInteger(proceeds) || proceeds < 0)
    throw new HttpError(400, "invalid_asset", "Enter what it sold for.", "proceedsKobo");
  doc.set({ status, disposedOn: on, proceedsKobo: proceeds });
  await doc.save();
  return view(doc.toObject() as unknown as Doc, today);
}

/** Removes equipment added by hand. One bought through an expense goes when the expense is deleted. */
export async function deleteAsset(actor: CurrentUser, id: string) {
  const doc = await load(actor, id);
  if (doc.expenseId)
    throw new HttpError(
      409,
      "has_expense",
      "This came with an expense. Delete the expense, or mark it sold or scrapped.",
    );
  await doc.softDelete();
}
