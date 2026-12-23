import "server-only";

import { isValidObjectId, Types } from "mongoose";

import { DEFAULT_LOG_TIME, type FarmInput, tidy, validateFarm } from "./rules";
import type { CurrentUser } from "@/lib/auth/current-user";
import { HttpError } from "@/lib/auth/guard";
import { requireLimit } from "@/lib/plans/guard";
import { liveBirds } from "@/lib/batches/bird-count";
import { placedCount } from "@/lib/batches/rules";
import { createFarm } from "@/lib/businesses/service";
import { connectDb } from "@/lib/db";
import { logTotals, NO_TOTALS } from "@/lib/logs/service";
import { BatchModel } from "@/models/batch";
import { FarmModel } from "@/models/farm";
import { HouseModel } from "@/models/house";

/** A farm as the Farms page shows it. */
export type FarmView = FarmInput & {
  id: string;
  logTime: string;
  status: "active" | "closed";
  /** Houses on it. */
  houses: number;
  /** Birds on it now: the live birds of its batches that aren't closed. */
  liveBirds: number;
};

type Owner = Pick<CurrentUser, "businessId">;
type FarmDoc = {
  _id: unknown;
  name: string;
  state?: string | null;
  address?: string | null;
  status?: string | null;
  logTime?: string | null;
};

const view = (f: FarmDoc, houses = 0, birds = 0): FarmView => ({
  id: String(f._id),
  name: f.name,
  state: f.state ?? "",
  address: f.address ?? "",
  logTime: f.logTime ?? DEFAULT_LOG_TIME,
  status: f.status === "closed" ? "closed" : "active",
  houses,
  liveBirds: birds,
});

/**
 * Whether the business may have one more working farm: its plan's farm limit (with any override).
 * Throws limit_reached, with what to tell the owner, when it may not.
 */
export async function assertCanAddFarm(actor: Owner): Promise<void> {
  await requireLimit("farms", actor.businessId);
}

/** Live birds on each of the business's farms, by farm id. Farms with none aren't listed. */
async function birdsByFarm(businessId: string, farmId?: string) {
  const batches = await BatchModel.find(
    { businessId, ...(farmId && { farmId }), status: { $ne: "closed" } },
    { farmId: 1, delivered: 1, deadOnArrival: 1 },
  ).lean();
  const farms = [...new Set(batches.map((b) => String(b.farmId)))].map((id) => new Types.ObjectId(id));
  const totals = farms.length
    ? await logTotals(
        farms,
        batches.map((b) => String(b._id)),
      )
    : new Map();
  const birds = new Map<string, number>();
  for (const b of batches) {
    const live = liveBirds({ placed: placedCount(b), ...(totals.get(String(b._id)) ?? NO_TOTALS) });
    birds.set(String(b.farmId), (birds.get(String(b.farmId)) ?? 0) + live);
  }
  return birds;
}

/** Every farm of the business, working ones first, each oldest first. */
export async function listFarms(businessId: string): Promise<FarmView[]> {
  await connectDb();
  const [farms, houses, birds] = await Promise.all([
    FarmModel.find({ businessId }).sort({ _id: 1 }).lean(),
    HouseModel.find({ businessId }, { farmId: 1 }).lean(),
    birdsByFarm(businessId),
  ]);
  const housesOf = new Map<string, number>();
  for (const h of houses) housesOf.set(String(h.farmId), (housesOf.get(String(h.farmId)) ?? 0) + 1);
  return farms
    .map((f) => view(f, housesOf.get(String(f._id)), birds.get(String(f._id))))
    .sort((a, b) => Number(a.status === "closed") - Number(b.status === "closed"));
}

function clean(input: Record<string, unknown>): FarmInput {
  const values = {
    name: typeof input.name === "string" ? tidy(input.name) : input.name,
    state: typeof input.state === "string" ? tidy(input.state) : (input.state ?? ""),
    address: typeof input.address === "string" ? input.address.trim() : (input.address ?? ""),
    ...(input.logTime !== undefined && { logTime: input.logTime }),
  };
  const errors = validateFarm(values);
  const [field] = Object.keys(errors) as (keyof FarmInput)[];
  if (field) throw new HttpError(400, "invalid_farm", errors[field]!, field);
  return values as FarmInput;
}

/** Refuses a name another of the business's farms already has, ignoring case. */
async function assertNewName(businessId: string, name: string, except?: unknown) {
  const taken = await FarmModel.findOne(
    { businessId, name, ...(except != null && { _id: { $ne: except } }) },
    { _id: 1 },
  )
    .collation({ locale: "en", strength: 2 })
    .lean();
  if (taken)
    throw new HttpError(409, "duplicate_name", `There's already a farm called ${name}. Use another name.`, "name");
}

/** One of the business's farms, or a 404 (another business's farm is never found). */
async function farmOf(actor: Owner, id: string) {
  await connectDb();
  const farm = isValidObjectId(id) ? await FarmModel.findOne({ _id: id, businessId: actor.businessId }) : null;
  if (!farm) throw new HttpError(404, "not_found", "That farm isn't one of yours.");
  return farm;
}

/** A farm as the page shows it, after a change. */
const shown = async (actor: Owner, id: unknown) =>
  (await listFarms(actor.businessId)).find((f) => f.id === String(id))!;

/** A new working farm for the business. */
export async function addFarm(actor: Owner, input: Record<string, unknown>): Promise<FarmView> {
  const values = clean(input);
  await connectDb();
  await assertCanAddFarm(actor);
  await assertNewName(actor.businessId, values.name);
  return view(await createFarm(actor.businessId, values));
}

/** Saves a farm's name, state, address and logging time. */
export async function updateFarm(actor: Owner, id: string, input: Record<string, unknown>): Promise<FarmView> {
  const values = clean(input);
  const farm = await farmOf(actor, id);
  await assertNewName(actor.businessId, values.name, farm._id);
  farm.set(values);
  await farm.save();
  return shown(actor, farm._id);
}

/**
 * Closes a farm: it keeps its history but leaves the switcher, and nothing new happens on it.
 * Refused while birds are still on it, and for the business's last working farm.
 */
export async function closeFarm(actor: Owner, id: string): Promise<FarmView> {
  const farm = await farmOf(actor, id);
  if (farm.status === "closed") return shown(actor, farm._id);
  const birds = (await birdsByFarm(actor.businessId, String(farm._id))).get(String(farm._id)) ?? 0;
  if (birds > 0)
    throw new HttpError(
      409,
      "has_birds",
      `${farm.name} still has ${birds.toLocaleString("en-NG")} live birds. Sell or close its batches first.`,
    );
  const working = await FarmModel.countDocuments({ businessId: actor.businessId, status: { $ne: "closed" } });
  if (working < 2) throw new HttpError(409, "last_farm", `${farm.name} is your only working farm, so it stays open.`);
  farm.set({ status: "closed" });
  await farm.save();
  return shown(actor, farm._id);
}

/** Opens a closed farm again: it's back in the switcher. */
export async function reopenFarm(actor: Owner, id: string): Promise<FarmView> {
  const farm = await farmOf(actor, id);
  if (farm.status !== "closed") return shown(actor, farm._id);
  await assertCanAddFarm(actor);
  farm.set({ status: "active" });
  await farm.save();
  return shown(actor, farm._id);
}
