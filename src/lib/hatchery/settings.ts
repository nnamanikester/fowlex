import "server-only";

import { Types } from "mongoose";

import {
  type CandlingInput,
  costPerChick,
  fertility,
  hatchDayOf,
  type HatchDestination,
  type HatchInput,
  hatchRates,
  incubationDay,
  MAX_EGG_AGE_DAYS,
  type SettingInput,
  type SettingStatus,
  type TransferInput,
  validateCandling,
  validateHatch,
  validateSetting,
  validateTransfer,
} from "./rules";
import { hatcheryCosts, shareByEggDays } from "./service";
import type { CurrentUser } from "@/lib/auth/current-user";
import { HttpError } from "@/lib/auth/guard";
import { canSetEggs } from "@/lib/batches/rules";
import { addDays, today as lagosToday } from "@/lib/dates";
import { connectDb, withTransaction } from "@/lib/db";
import { createBatch } from "@/lib/batches/service";
import { monthsBetween } from "@/lib/finance/overhead";
import { chickItemId, eggItemId, eggTraysInStock } from "@/lib/inventory/movements";
import { eggTrayPrice } from "@/lib/layers/price";
import { TRAY } from "@/lib/logs/rules";
import { nextSequence } from "@/models/counter";
import { BatchModel } from "@/models/batch";
import { DailyLogModel } from "@/models/daily-log";
import { EggSettingModel } from "@/models/egg-setting";
import { IncubatorModel } from "@/models/incubator";
import { StockMovementModel } from "@/models/stock-movement";
import { WITH_DELETED } from "@/models/plugins/base";

export type SettingView = SettingInput & {
  id: string;
  version: number;
  number: string;
  flockCode: string;
  incubatorName: string;
  hatchOn: string;
  status: SettingStatus;
  /** Days since they were set: day 0 is setting day, 21 hatch day. */
  day: number;
  /** What the eggs were worth when set, at the farm's price a tray then. */
  eggValueKobo: number;
  candling: CandlingInput | null;
  transfer: (TransferInput & { hatcherName: string | null }) | null;
  /** Fertile eggs as a share of those set, once candled. */
  fertility: number | null;
  /** Eggs set less the clear and dead taken out so far. */
  eggsIn: number;
  hatch:
    | (HatchInput & {
        hatcheryKobo: number;
        costPerChickKobo: number | null;
        to: HatchDestination;
        batchId: string | null;
        batchCode: string | null;
        /** Chicks hatched less those culled. */
        good: number;
        ofSet: number | null;
        ofFertile: number | null;
      })
    | null;
};

type Doc = Omit<SettingInput, "flockId" | "incubatorId"> & {
  _id: unknown;
  __v?: number;
  number: string;
  flockId: unknown;
  incubatorId: unknown;
  hatchOn: string;
  trayValueKobo?: number;
  status: SettingStatus;
  candling?: CandlingInput | null;
  transfer?: { on: string; lateDead: number; hatcherId?: unknown } | null;
  hatch?:
    | (HatchInput & {
        hatcheryKobo: number;
        costPerChickKobo?: number | null;
        to: HatchDestination;
        batchId?: unknown;
      })
    | null;
};

function view(s: Doc, names: { flocks: Map<string, string>; incubators: Map<string, string> }, today: string) {
  return {
    id: String(s._id),
    version: s.__v ?? 0,
    number: s.number,
    flockId: String(s.flockId),
    flockCode: names.flocks.get(String(s.flockId)) ?? "?",
    incubatorId: String(s.incubatorId),
    incubatorName: names.incubators.get(String(s.incubatorId)) ?? "?",
    collectedOn: s.collectedOn,
    setOn: s.setOn,
    hatchOn: s.hatchOn,
    eggs: s.eggs,
    status: s.status,
    notes: s.notes ?? "",
    day: incubationDay(s.setOn, today),
    eggValueKobo: Math.round((s.eggs * (s.trayValueKobo ?? 0)) / TRAY),
    candling: s.candling
      ? { on: s.candling.on, clear: s.candling.clear, earlyDead: s.candling.earlyDead, clearsTo: s.candling.clearsTo }
      : null,
    transfer: s.transfer
      ? {
          on: s.transfer.on,
          lateDead: s.transfer.lateDead,
          hatcherId: s.transfer.hatcherId ? String(s.transfer.hatcherId) : null,
          hatcherName: s.transfer.hatcherId ? (names.incubators.get(String(s.transfer.hatcherId)) ?? null) : null,
        }
      : null,
    fertility: s.candling ? fertility(s.eggs, s.candling.clear) : null,
    eggsIn: eggsIn(s),
    hatch: s.hatch
      ? {
          on: s.hatch.on,
          hatched: s.hatch.hatched,
          culls: s.hatch.culls,
          deadInShell: s.hatch.deadInShell,
          hatcheryKobo: s.hatch.hatcheryKobo,
          costPerChickKobo: s.hatch.costPerChickKobo ?? null,
          to: s.hatch.to,
          batchId: s.hatch.batchId ? String(s.hatch.batchId) : null,
          batchCode: s.hatch.batchId ? (names.flocks.get(String(s.hatch.batchId)) ?? null) : null,
          good: s.hatch.hatched - s.hatch.culls,
          ...hatchRates(s.eggs, s.candling ? s.eggs - s.candling.clear : null, s.hatch.hatched),
        }
      : null,
  } satisfies SettingView;
}

/** Eggs still in: those set, less what candling and the move to the hatcher took out. */
const eggsIn = (s: Pick<Doc, "eggs" | "candling" | "transfer">) =>
  s.eggs - (s.candling ? s.candling.clear + s.candling.earlyDead : 0) - (s.transfer?.lateDead ?? 0);

async function names(farmId: string) {
  const [flocks, incubators] = await Promise.all([
    BatchModel.find({ farmId }, { code: 1 }).setOptions(WITH_DELETED).lean(),
    IncubatorModel.find({ farmId }, { name: 1 }).setOptions(WITH_DELETED).lean(),
  ]);
  return {
    flocks: new Map(flocks.map((b) => [String(b._id), b.code])),
    incubators: new Map(incubators.map((i) => [String(i._id), i.name])),
  };
}

/** The farm's settings, hatching soonest first, then those hatched, newest first. */
export async function listSettings(farmId: string, today = lagosToday()): Promise<SettingView[]> {
  await connectDb();
  const [docs, n] = await Promise.all([
    EggSettingModel.find({ farmId }).sort({ status: -1, hatchOn: 1 }).lean(),
    names(farmId),
  ]);
  const all = docs.map((d) => view(d as unknown as Doc, n, today));
  return [
    ...all.filter((s) => s.status === "incubating"),
    ...all.filter((s) => s.status !== "incubating").sort((a, b) => b.hatchOn.localeCompare(a.hatchOn)),
  ];
}

export async function getSetting(farmId: string, id: string, today = lagosToday()) {
  await connectDb();
  if (!Types.ObjectId.isValid(id)) return null;
  const doc = await EggSettingModel.findOne({ _id: id, farmId }).lean();
  return doc ? view(doc as unknown as Doc, await names(farmId), today) : null;
}

/**
 * A breeder flock's good eggs from the log that covers `day`, less those already set from that
 * day: what's left to set. `except` leaves one setting out.
 */
export async function eggsToSet(farmId: string, flockId: string, day: string, except?: unknown) {
  await connectDb();
  const log = await DailyLogModel.findOne(
    {
      farmId,
      batchId: flockId,
      date: { $lte: day },
      $or: [{ endDate: null, date: day }, { endDate: { $gte: day } }],
    },
    { eggs: 1 },
  ).lean();
  const good = log?.eggs ? log.eggs.collected - (log.eggs.cracked ?? 0) : 0;
  const set = await EggSettingModel.aggregate<{ eggs: number }>([
    {
      $match: {
        farmId: new Types.ObjectId(farmId),
        flockId: new Types.ObjectId(flockId),
        collectedOn: day,
        deletedAt: null,
        ...(except ? { _id: { $ne: new Types.ObjectId(String(except)) } } : {}),
      },
    },
    { $group: { _id: null, eggs: { $sum: "$eggs" } } },
  ]);
  return { good, left: Math.max(0, good - (set[0]?.eggs ?? 0)) };
}

/** Eggs an incubator has room for on `day`: its capacity less the settings in it then. */
export async function roomIn(farmId: string, incubatorId: string, capacity: number, day: string) {
  const inIt = await EggSettingModel.aggregate<{ eggs: number }>([
    {
      $match: {
        farmId: new Types.ObjectId(farmId),
        incubatorId: new Types.ObjectId(incubatorId),
        status: "incubating",
        setOn: { $lte: day },
        hatchOn: { $gt: day },
        deletedAt: null,
      },
    },
    { $group: { _id: null, eggs: { $sum: "$eggs" } } },
  ]);
  return capacity - (inIt[0]?.eggs ?? 0);
}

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

export type SetChoices = {
  /** Breeder flocks on the farm, each with its days of good eggs still to set (newest first). */
  flocks: { id: string; code: string; breed: string; days: { date: string; good: number; left: number }[] }[];
  /** Incubators in use that take eggs to set, with the eggs each has room for today. */
  incubators: { id: string; name: string; capacity: number; room: number }[];
  /** Incubators in use that hatch, for the move on day 18. */
  hatchers: { id: string; name: string }[];
};

/** What the Set eggs sheet offers: breeder flocks' eggs from the last 14 days, and incubators' room. */
export async function setChoices(farmId: string, today = lagosToday()): Promise<SetChoices> {
  await connectDb();
  const [flocks, incubators, hatchers] = await Promise.all([
    BatchModel.find({ farmId, type: "layer", breeder: true, status: { $ne: "closed" } }, { code: 1, breed: 1 })
      .sort({ code: 1 })
      .lean(),
    IncubatorModel.find({ farmId, status: "active", role: { $ne: "hatcher" } })
      .collation({ locale: "en", numericOrdering: true })
      .sort({ name: 1 })
      .lean(),
    IncubatorModel.find({ farmId, status: "active", role: { $ne: "setter" } }, { name: 1 })
      .collation({ locale: "en", numericOrdering: true })
      .sort({ name: 1 })
      .lean(),
  ]);
  const ids = flocks.map((f) => f._id);
  const [logs, set] = await Promise.all([
    DailyLogModel.find(
      { farmId, batchId: { $in: ids }, date: { $gte: addDays(today, -MAX_EGG_AGE_DAYS) }, eggs: { $ne: null } },
      { batchId: 1, date: 1, eggs: 1 },
    )
      .sort({ date: -1 })
      .lean(),
    EggSettingModel.aggregate<{ _id: { flockId: Types.ObjectId; day: string }; eggs: number }>([
      { $match: { farmId: new Types.ObjectId(farmId), flockId: { $in: ids }, deletedAt: null } },
      { $group: { _id: { flockId: "$flockId", day: "$collectedOn" }, eggs: { $sum: "$eggs" } } },
    ]),
  ]);
  const used = new Map(set.map((s) => [`${String(s._id.flockId)}|${s._id.day}`, s.eggs]));
  return {
    flocks: flocks.map((f) => ({
      id: String(f._id),
      code: f.code,
      breed: f.breed ?? "",
      days: logs
        .filter((l) => String(l.batchId) === String(f._id))
        .map((l) => {
          const good = l.eggs!.collected - (l.eggs!.cracked ?? 0);
          return { date: l.date, good, left: Math.max(0, good - (used.get(`${String(f._id)}|${l.date}`) ?? 0)) };
        }),
    })),
    incubators: await Promise.all(
      incubators.map(async (i) => ({
        id: String(i._id),
        name: i.name,
        capacity: i.capacity,
        room: await roomIn(farmId, String(i._id), i.capacity, today),
      })),
    ),
    hatchers: hatchers.map((h) => ({ id: String(h._id), name: h.name })),
  };
}

async function loadForUpdate(actor: CurrentUser, id: string, version: unknown) {
  await connectDb();
  const doc = Types.ObjectId.isValid(id) ? await EggSettingModel.findOne({ _id: id, farmId: actor.farmId }) : null;
  if (!doc) throw new HttpError(404, "not_found", "That setting doesn't exist any more.");
  if (typeof version !== "number" || version !== doc.__v)
    throw new HttpError(409, "stale", `Someone changed ${doc.number} while you were on it. Open it again.`);
  if (doc.status !== "incubating") throw new HttpError(409, "hatched", `${doc.number} has hatched.`);
  return doc;
}

async function save(doc: { save: () => Promise<unknown>; number: string }) {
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

/**
 * A setting's share of running the hatchery, from the day it was set to the day before `outOn`:
 * each month's costs shared by every setting's egg-days in that month.
 */
export async function hatcheryShare(farmId: string, settingId: string, setOn: string, outOn: string) {
  const months = monthsBetween(setOn, addDays(outOn, -1));
  const others = await EggSettingModel.find(
    { farmId, setOn: { $lte: addDays(outOn, -1) }, hatchOn: { $gte: `${months[0]}-01` } },
    { eggs: 1, setOn: 1, hatch: 1 },
  ).lean();
  let total = 0;
  for (const month of months) {
    const { totalKobo } = await hatcheryCosts(farmId, month);
    if (!totalKobo) continue;
    const spells = new Map(
      others.map((o) => [
        String(o._id),
        { eggs: o.eggs, setOn: o.setOn, outOn: String(o._id) === settingId ? outOn : (o.hatch?.on ?? null) },
      ]),
    );
    total += shareByEggDays(totalKobo, month, spells).get(settingId) ?? 0;
  }
  return total;
}

/** What hatching `id` on `on` would cost so far: the eggs' value and its share of the hatchery. */
export async function hatchCostSoFar(farmId: string, id: string, on: string) {
  if (!Types.ObjectId.isValid(id)) return null;
  const doc = await EggSettingModel.findOne({ _id: id, farmId }, { eggs: 1, setOn: 1, trayValueKobo: 1 }).lean();
  if (!doc) return null;
  const eggValueKobo = Math.round((doc.eggs * (doc.trayValueKobo ?? 0)) / TRAY);
  return {
    eggValueKobo,
    hatcheryKobo: await hatcheryShare(farmId, id, doc.setOn, on > doc.setOn ? on : addDays(doc.setOn, 1)),
  };
}

/**
 * Records hatch day: chicks hatched, culled and dead in shell, and what each good chick cost.
 * Good chicks come into stock as day-old chicks at that cost; placed in a new batch (`to: "batch"`
 * with the batch's type, house and breed), they leave stock for it, so the batch's chicks cost
 * what they cost to hatch, with no chicks expense. `confirm` places despite house warnings.
 */
export async function recordHatch(
  actor: CurrentUser,
  id: string,
  input: Record<string, unknown>,
  version: unknown,
  { confirm = false }: { confirm?: boolean } = {},
  today = lagosToday(),
): Promise<SettingView> {
  const doc = await loadForUpdate(actor, id, version);
  const values = {
    on: input.on === undefined || input.on === "" ? today : input.on,
    hatched: input.hatched,
    culls: input.culls ?? 0,
    deadInShell: input.deadInShell ?? 0,
  };
  const errors = validateHatch(values, { setOn: doc.setOn, eggsIn: eggsIn(doc as unknown as Doc) }, today);
  const [field] = Object.keys(errors) as (keyof HatchInput)[];
  if (field) throw new HttpError(400, "invalid_hatch", errors[field]!, field);
  const hatch = values as HatchInput;
  const to: HatchDestination = input.to === "batch" ? "batch" : "stock";
  const good = hatch.hatched - hatch.culls;
  if (to === "batch" && good < 1)
    throw new HttpError(400, "invalid_hatch", "There are no good chicks to place.", "hatched");

  const eggValueKobo = Math.round((doc.eggs * (doc.trayValueKobo ?? 0)) / TRAY);
  const hatcheryKobo = await hatcheryShare(actor.farmId, id, doc.setOn, hatch.on);
  const cost = costPerChick(eggValueKobo, hatcheryKobo, good);

  // Placing them first: a house warning stops everything before anything is recorded.
  let batchId: string | null = null;
  if (to === "batch") {
    const raw = (input.batch ?? {}) as Record<string, unknown>;
    const flock = await BatchModel.findById(doc.flockId, { breed: 1 }).lean();
    const { batch } = await createBatch(
      actor,
      {
        type: raw.type ?? "broiler",
        houseId: raw.houseId,
        placedOn: hatch.on,
        breed: typeof raw.breed === "string" && raw.breed.trim() ? raw.breed : (flock?.breed ?? ""),
        delivered: good,
        deadOnArrival: 0,
        freeExtras: 0,
        pricePerChickKobo: cost ?? 0,
        supplierName: "Own hatchery",
        supplierId: null,
        ageAtPlacementDays: 0,
        targetSellAgeDays: raw.targetSellAgeDays ?? 42,
        targetWeightGrams: raw.targetWeightGrams ?? 2200,
        pointOfLayAgeDays: raw.pointOfLayAgeDays ?? 126,
        layWeeks: raw.layWeeks ?? 52,
        notes: `Hatched on the farm: ${doc.number}.`,
        hatchedFrom: id,
      },
      { confirm },
      today,
    );
    batchId = batch.id;
  }

  const itemId = good > 0 ? await chickItemId(null, actor) : "";
  const movement = (over: {
    type: "hatched" | "usage";
    quantity: number;
    unitCostKobo: number | null;
    notes: string;
    batchId?: string;
  }) => ({
    farmId: actor.farmId,
    createdBy: actor.id,
    itemId,
    date: hatch.on,
    source: { kind: "egg-setting" as const, id: doc._id },
    ...over,
  });
  if (good > 0) {
    await StockMovementModel.create(
      movement({ type: "hatched", quantity: good, unitCostKobo: cost, notes: `${doc.number}: hatched` }),
    );
    if (batchId)
      await StockMovementModel.create(
        movement({ type: "usage", quantity: -good, unitCostKobo: null, batchId, notes: `${doc.number}: placed` }),
      );
  }
  doc.set({ hatch: { ...hatch, hatcheryKobo, costPerChickKobo: cost, to, batchId }, status: "hatched" });
  await save(doc);
  return (await getSetting(actor.farmId, id, today))!;
}
