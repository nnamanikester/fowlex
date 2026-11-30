import "server-only";

import { Types } from "mongoose";

import { eggDays, type EggSpell, type IncubatorInput, validateIncubator } from "./rules";
import { depreciationFor } from "@/lib/assets/rules";
import type { CurrentUser } from "@/lib/auth/current-user";
import { HttpError } from "@/lib/auth/guard";
import { connectDb } from "@/lib/db";
import { COST_OF_EXPENSE } from "@/lib/finance/batch-costs";
import { monthBounds, splitByBirdDays } from "@/lib/finance/overhead";
import { nameKey, tidyName } from "@/lib/houses/rules";
import { AssetModel } from "@/models/asset";
import { ExpenseModel } from "@/models/expense";
import { IncubatorModel } from "@/models/incubator";

export type IncubatorView = IncubatorInput & {
  id: string;
  version: number;
  /** The equipment it is, by name, when linked. */
  assetName: string | null;
};

type Doc = Omit<IncubatorInput, "assetId"> & { _id: unknown; __v?: number; assetId?: unknown };
const view = (i: Doc, assets: Map<string, string>): IncubatorView => ({
  id: String(i._id),
  version: i.__v ?? 0,
  name: i.name,
  capacity: i.capacity,
  role: i.role,
  assetId: i.assetId ? String(i.assetId) : null,
  assetName: i.assetId ? (assets.get(String(i.assetId)) ?? null) : null,
  status: i.status,
  notes: i.notes ?? "",
});

async function assetNames(farmId: string) {
  const assets = await AssetModel.find({ farmId }, { name: 1 }).lean();
  return new Map(assets.map((a) => [String(a._id), a.name]));
}

/** The farm's incubators, in use first, then by name (Incubator 2 before Incubator 10). */
export async function listIncubators(farmId: string): Promise<IncubatorView[]> {
  await connectDb();
  const [docs, assets] = await Promise.all([
    IncubatorModel.find({ farmId })
      .collation({ locale: "en", numericOrdering: true })
      .sort({ status: 1, name: 1 })
      .lean(),
    assetNames(farmId),
  ]);
  return docs.map((d) => view(d as unknown as Doc, assets));
}

function clean(input: Record<string, unknown>): IncubatorInput {
  const values = {
    name: typeof input.name === "string" ? tidyName(input.name) : input.name,
    capacity: input.capacity,
    role: input.role ?? "both",
    assetId: input.assetId === "" || input.assetId === undefined ? null : input.assetId,
    status: input.status ?? "active",
    notes: typeof input.notes === "string" ? input.notes.trim() : (input.notes ?? ""),
  };
  const errors = validateIncubator(values);
  const [field] = Object.keys(errors) as (keyof IncubatorInput)[];
  if (field) throw new HttpError(400, "invalid_incubator", errors[field]!, field);
  return values as IncubatorInput;
}

async function checkAsset(farmId: string, assetId: string | null) {
  if (assetId && !(await AssetModel.exists({ _id: assetId, farmId })))
    throw new HttpError(400, "invalid_incubator", "Choose equipment on the farm.", "assetId");
}

const duplicate = (name: string) =>
  new HttpError(409, "duplicate_name", `There's already an incubator called ${name}. Use another name.`, "name");

export async function createIncubator(actor: CurrentUser, input: Record<string, unknown>): Promise<IncubatorView> {
  const values = clean(input);
  await connectDb();
  await checkAsset(actor.farmId, values.assetId);
  try {
    const doc = await IncubatorModel.create({
      ...values,
      nameKey: nameKey(values.name),
      farmId: actor.farmId,
      createdBy: actor.id,
    });
    return view(doc.toObject() as unknown as Doc, await assetNames(actor.farmId));
  } catch (error) {
    if ((error as { code?: number }).code === 11000) throw duplicate(values.name);
    throw error;
  }
}

const stale = () =>
  new HttpError(409, "stale", "Someone changed this incubator while you were editing. Close and open it again.");

/** Saves an incubator, from a form no older than the last save. */
export async function updateIncubator(
  actor: CurrentUser,
  id: string,
  input: Record<string, unknown>,
  version: unknown,
): Promise<IncubatorView> {
  const values = clean(input);
  await connectDb();
  const doc = Types.ObjectId.isValid(id) ? await IncubatorModel.findOne({ _id: id, farmId: actor.farmId }) : null;
  if (!doc) throw new HttpError(404, "not_found", "That incubator doesn't exist any more.");
  if (typeof version !== "number" || version !== doc.__v) throw stale();
  await checkAsset(actor.farmId, values.assetId);
  doc.set({ ...values, nameKey: nameKey(values.name) });
  try {
    await doc.save();
  } catch (error) {
    if ((error as { code?: number }).code === 11000) throw duplicate(values.name);
    if ((error as { name?: string }).name === "VersionError") throw stale();
    throw error;
  }
  return view(doc.toObject() as unknown as Doc, await assetNames(actor.farmId));
}

/** Removes an incubator. (Once eggs are set in incubators, one that has held eggs is retired instead.) */
export async function deleteIncubator(actor: CurrentUser, id: string) {
  await connectDb();
  const doc = Types.ObjectId.isValid(id) ? await IncubatorModel.findOne({ _id: id, farmId: actor.farmId }) : null;
  if (!doc) throw new HttpError(404, "not_found", "That incubator doesn't exist any more.");
  await doc.softDelete();
}

export type HatcheryCosts = {
  month: string;
  /** Approved expenses charged to the hatchery that month (power, fuel for the incubators…). */
  expensesKobo: number;
  /** The incubators' depreciation that month. */
  depreciationKobo: number;
  totalKobo: number;
};

/** What running the hatchery cost in a month (`2026-11`): its expenses and its incubators' depreciation. */
export async function hatcheryCosts(farmId: string, month: string): Promise<HatcheryCosts> {
  await connectDb();
  const bounds = monthBounds(month);
  const [expenses, assets] = await Promise.all([
    ExpenseModel.aggregate<{ kobo: number }>([
      {
        $match: {
          farmId: new Types.ObjectId(farmId),
          hatchery: true,
          batchId: null,
          approval: { $in: ["approved", null] },
          capital: { $ne: true },
          deletedAt: null,
          date: { $gte: bounds.from, $lte: bounds.to },
        },
      },
      { $group: { _id: null, kobo: { $sum: COST_OF_EXPENSE } } },
    ]),
    AssetModel.find(
      { farmId, kind: "incubator" },
      { costKobo: 1, salvageKobo: 1, purchasedOn: 1, usefulLifeMonths: 1, disposedOn: 1 },
    ).lean(),
  ]);
  const expensesKobo = expenses[0]?.kobo ?? 0;
  const depreciationKobo = assets.reduce((n, a) => n + depreciationFor(a, month), 0);
  return { month, expensesKobo, depreciationKobo, totalKobo: expensesKobo + depreciationKobo };
}

/**
 * The month's hatchery costs shared by the eggs in the incubators: each setting's share is its
 * egg-days over all of theirs. Shares are whole kobo and add up to the total.
 */
export function shareByEggDays(totalKobo: number, month: string, spells: Map<string, EggSpell>) {
  const { from, to } = monthBounds(month);
  return splitByBirdDays(totalKobo, new Map([...spells].map(([id, s]) => [id, eggDays(s, from, to)])));
}
