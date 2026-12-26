import "server-only";

import { Types } from "mongoose";

import {
  type CandlingInput,
  fertility,
  type HatchDestination,
  type HatchInput,
  hatchRates,
  incubationDay,
  type SettingInput,
  type SettingStatus,
  type TransferInput,
} from "../rules";
import { today as lagosToday } from "@/lib/dates";
import { connectDb } from "@/lib/db";
import { TRAY } from "@/lib/logs/rules";
import { BatchModel } from "@/models/batch";
import { EggSettingModel } from "@/models/egg-setting";
import { IncubatorModel } from "@/models/incubator";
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

export type Doc = Omit<SettingInput, "flockId" | "incubatorId"> & {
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
export const eggsIn = (s: Pick<Doc, "eggs" | "candling" | "transfer">) =>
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
