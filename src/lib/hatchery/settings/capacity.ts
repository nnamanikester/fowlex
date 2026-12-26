import "server-only";

import { Types } from "mongoose";

import { connectDb } from "@/lib/db";
import { DailyLogModel } from "@/models/daily-log";
import { EggSettingModel } from "@/models/egg-setting";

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
