import "server-only";

import { Types } from "mongoose";

import { MAX_EGG_AGE_DAYS } from "../rules";
import { addDays, today as lagosToday } from "@/lib/dates";
import { connectDb } from "@/lib/db";
import { BatchModel } from "@/models/batch";
import { DailyLogModel } from "@/models/daily-log";
import { EggSettingModel } from "@/models/egg-setting";
import { IncubatorModel } from "@/models/incubator";

import { roomIn } from "./capacity";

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
