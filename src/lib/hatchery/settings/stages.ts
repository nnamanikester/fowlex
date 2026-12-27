import "server-only";

import { Types } from "mongoose";

import { type CandlingInput, type TransferInput, validateCandling, validateTransfer } from "../rules";
import type { CurrentUser } from "@/lib/auth/current-user";
import { HttpError } from "@/lib/auth/guard";
import { today as lagosToday } from "@/lib/dates";
import { connectDb } from "@/lib/db";
import { eggItemId } from "@/lib/inventory/movements";
import { TRAY } from "@/lib/logs/rules";
import { EggSettingModel } from "@/models/egg-setting";
import { IncubatorModel } from "@/models/incubator";
import { StockMovementModel } from "@/models/stock-movement";

import { type SettingView, eggsIn, getSetting } from "./views";

export async function loadForUpdate(actor: CurrentUser, id: string, version: unknown) {
  await connectDb();
  const doc = Types.ObjectId.isValid(id) ? await EggSettingModel.findOne({ _id: id, farmId: actor.farmId }) : null;
  if (!doc) throw new HttpError(404, "not_found", "That setting doesn't exist any more.");
  if (typeof version !== "number" || version !== doc.__v)
    throw new HttpError(409, "stale", `Someone changed ${doc.number} while you were on it. Open it again.`);
  if (doc.status !== "incubating") throw new HttpError(409, "hatched", `${doc.number} has hatched.`);
  return doc;
}

export async function save(doc: { save: () => Promise<unknown>; number: string }) {
  try {
    await doc.save();
  } catch (error) {
    if ((error as { name?: string }).name === "VersionError")
      throw new HttpError(409, "stale", `Someone changed ${doc.number} while you were on it. Open it again.`);
    throw error;
  }
}

/**
 * Records the first candling: the clear (infertile) eggs and early dead taken out, which gives the
 * setting's fertility. Clears that are sold go back into the egg stock; thrown away, they don't.
 * Recording it again replaces it.
 */
export async function recordCandling(
  actor: CurrentUser,
  id: string,
  input: Record<string, unknown>,
  version: unknown,
  today = lagosToday(),
): Promise<SettingView> {
  const doc = await loadForUpdate(actor, id, version);
  const values = {
    on: input.on === undefined || input.on === "" ? today : input.on,
    clear: input.clear ?? 0,
    earlyDead: input.earlyDead ?? 0,
    clearsTo: input.clearsTo ?? "sold",
  };
  const errors = validateCandling(values, { setOn: doc.setOn, eggs: doc.eggs }, today);
  const [field] = Object.keys(errors) as (keyof CandlingInput)[];
  if (field) throw new HttpError(400, "invalid_candling", errors[field]!, field);
  const candling = values as CandlingInput;
  if (doc.transfer && eggsIn({ eggs: doc.eggs, candling, transfer: doc.transfer }) < 0)
    throw new HttpError(409, "too_many", "That takes out more eggs than went to the hatcher.", "clear");
  doc.set({ candling });
  await save(doc);
  // Clears sold come back into the egg stock, as trays.
  const source = {
    farmId: actor.farmId,
    "source.kind": "egg-setting" as const,
    "source.id": doc._id,
    type: "clear" as const,
  };
  const existing = await StockMovementModel.findOne(source);
  const back = candling.clearsTo === "sold" ? candling.clear : 0;
  if (!back) await existing?.softDelete();
  else if (existing) {
    existing.set({ date: candling.on, quantity: back / TRAY });
    await existing.save();
  } else
    await StockMovementModel.create({
      farmId: actor.farmId,
      createdBy: actor.id,
      itemId: await eggItemId(null, actor),
      type: "clear",
      date: candling.on,
      quantity: back / TRAY,
      unitCostKobo: null,
      batchId: doc.flockId,
      source: { kind: "egg-setting", id: doc._id },
      notes: `${doc.number}: clears from candling`,
    });
  return (await getSetting(actor.farmId, id, today))!;
}

/** Records the move to the hatcher on day 18, and the late dead taken out then. */
export async function recordTransfer(
  actor: CurrentUser,
  id: string,
  input: Record<string, unknown>,
  version: unknown,
  today = lagosToday(),
): Promise<SettingView> {
  const doc = await loadForUpdate(actor, id, version);
  const values = {
    on: input.on === undefined || input.on === "" ? today : input.on,
    lateDead: input.lateDead ?? 0,
    hatcherId: input.hatcherId === "" || input.hatcherId === undefined ? null : input.hatcherId,
  };
  const before = doc.eggs - (doc.candling ? doc.candling.clear + doc.candling.earlyDead : 0);
  const errors = validateTransfer(values, { setOn: doc.setOn, eggsIn: before }, today);
  const [field] = Object.keys(errors) as (keyof TransferInput)[];
  if (field) throw new HttpError(400, "invalid_transfer", errors[field]!, field);
  if (values.hatcherId) {
    const hatcher = await IncubatorModel.findOne({ _id: values.hatcherId, farmId: actor.farmId }).lean();
    if (!hatcher || hatcher.status !== "active" || hatcher.role === "setter")
      throw new HttpError(400, "invalid_transfer", "Choose an incubator in use that hatches.", "hatcherId");
  }
  doc.set({ transfer: values });
  await save(doc);
  return (await getSetting(actor.farmId, id, today))!;
}
