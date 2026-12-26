import "server-only";

import { Types } from "mongoose";

import { hatchDayOf, type SettingInput, validateSetting } from "../rules";
import type { CurrentUser } from "@/lib/auth/current-user";
import { HttpError } from "@/lib/auth/guard";
import { canSetEggs } from "@/lib/batches/rules";
import { today as lagosToday } from "@/lib/dates";
import { connectDb, withTransaction } from "@/lib/db";
import { eggItemId, eggTraysInStock } from "@/lib/inventory/movements";
import { eggTrayPrice } from "@/lib/layers/price";
import { TRAY } from "@/lib/logs/rules";
import { nextSequence } from "@/models/counter";
import { BatchModel } from "@/models/batch";
import { EggSettingModel } from "@/models/egg-setting";
import { IncubatorModel } from "@/models/incubator";
import { StockMovementModel } from "@/models/stock-movement";

import { eggsToSet, roomIn } from "./capacity";
import { type SettingView, getSetting } from "./views";

function clean(input: Record<string, unknown>, today: string): SettingInput {
  const values = {
    flockId: input.flockId,
    incubatorId: input.incubatorId,
    collectedOn: input.collectedOn,
    setOn: input.setOn === undefined || input.setOn === "" ? today : input.setOn,
    eggs: input.eggs,
    notes: typeof input.notes === "string" ? input.notes.trim() : (input.notes ?? ""),
  };
  const errors = validateSetting(values, today);
  const [field] = Object.keys(errors) as (keyof SettingInput)[];
  if (field) throw new HttpError(400, "invalid_setting", errors[field]!, field);
  return values as SettingInput;
}

const n = (x: number) => x.toLocaleString("en-NG");

/**
 * Sets a breeder flock's eggs in an incubator: they leave the egg stock as Set (valued at the
 * farm's price a tray), and hatch 21 days on. Refused for an ordinary flock's eggs, for more than
 * the incubator has room for, and for more than the stock or that day's log has.
 */
export async function createSetting(
  actor: CurrentUser,
  input: Record<string, unknown>,
  today = lagosToday(),
): Promise<SettingView> {
  const values = clean(input, today);
  await connectDb();
  const [flock, incubator] = await Promise.all([
    BatchModel.findOne({ _id: values.flockId, farmId: actor.farmId }).lean(),
    IncubatorModel.findOne({ _id: values.incubatorId, farmId: actor.farmId }).lean(),
  ]);
  if (!flock) throw new HttpError(400, "invalid_setting", "Choose a flock on the farm.", "flockId");
  if (!canSetEggs({ type: flock.type ?? "broiler", breeder: flock.breeder ?? false }))
    throw new HttpError(
      400,
      "not_breeder",
      `Only a breeder flock's eggs hatch: ${flock.code} has no cocks. Mark it as a breeder flock first.`,
      "flockId",
    );
  if (!incubator || incubator.status !== "active")
    throw new HttpError(400, "invalid_setting", "Choose an incubator in use.", "incubatorId");
  if (incubator.role === "hatcher")
    throw new HttpError(
      400,
      "hatcher",
      `${incubator.name} only hatches: set the eggs in a setter, and move them on day 18.`,
      "incubatorId",
    );
  const room = await roomIn(actor.farmId, String(incubator._id), incubator.capacity, values.setOn);
  if (values.eggs > room)
    throw new HttpError(
      409,
      "incubator_full",
      room > 0
        ? `${incubator.name} has room for ${n(room)} more eggs; this is ${n(values.eggs)}.`
        : `${incubator.name} is full.`,
      "eggs",
    );
  const { good, left } = await eggsToSet(actor.farmId, values.flockId, values.collectedOn);
  if (values.eggs > left)
    throw new HttpError(
      409,
      "not_enough_eggs",
      !good
        ? `${flock.code} has no good eggs logged that day.`
        : `${flock.code}'s log has ${n(left)} good eggs left to set from that day.`,
      "eggs",
    );
  const inStock = Math.floor((await eggTraysInStock(actor.farmId)) * TRAY);
  if (values.eggs > inStock)
    throw new HttpError(409, "not_enough_eggs", `Only ${n(Math.max(0, inStock))} eggs are in stock.`, "eggs");
  const trayValueKobo = (await eggTrayPrice(actor.businessId, values.setOn)) ?? 0;

  const year = Number(values.setOn.slice(0, 4));
  const id = await withTransaction(async (session) => {
    const seq = await nextSequence(actor.businessId, `setting:${year}`, session);
    const [doc] = await EggSettingModel.create(
      [
        {
          ...values,
          number: `S-${year}-${String(seq).padStart(2, "0")}`,
          year,
          seq,
          hatchOn: hatchDayOf(values.setOn),
          trayValueKobo,
          farmId: actor.farmId,
          createdBy: actor.id,
        },
      ],
      { session },
    );
    await StockMovementModel.create(
      [
        {
          farmId: actor.farmId,
          createdBy: actor.id,
          itemId: await eggItemId(session, actor),
          type: "set",
          date: values.setOn,
          quantity: -values.eggs / TRAY,
          unitCostKobo: null,
          batchId: values.flockId,
          source: { kind: "egg-setting", id: doc._id },
          notes: `${doc.number} in ${incubator.name}`,
        },
      ],
      { session },
    );
    return String(doc._id);
  });
  return (await getSetting(actor.farmId, id, today))!;
}

/** Takes back a setting made by mistake: its eggs go back into the egg stock. */
export async function deleteSetting(actor: CurrentUser, id: string) {
  await connectDb();
  const doc = Types.ObjectId.isValid(id) ? await EggSettingModel.findOne({ _id: id, farmId: actor.farmId }) : null;
  if (!doc) throw new HttpError(404, "not_found", "That setting doesn't exist any more.");
  if (doc.status !== "incubating")
    throw new HttpError(409, "hatched", `${doc.number} has hatched: its chicks are on the farm.`);
  const moves = await StockMovementModel.find({
    farmId: actor.farmId,
    "source.kind": "egg-setting",
    "source.id": doc._id,
  });
  for (const m of moves) await m.softDelete();
  await doc.softDelete();
}
