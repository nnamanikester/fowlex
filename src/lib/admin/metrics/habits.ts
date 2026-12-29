import "server-only";

import { Types } from "mongoose";

import { addDays, today as lagosToday } from "@/lib/dates";
import { connectDb } from "@/lib/db";
import { STEADY_LOG_DAYS, STEADY_OPEN_DAYS } from "@/lib/admin/dashboard-keys";
import { asPlatform } from "@/lib/tenancy/context";
import { ActivityDayModel } from "@/models/activity-day";
import { BatchModel } from "@/models/batch";
import { BusinessModel } from "@/models/business";
import { DailyLogModel } from "@/models/daily-log";
import { FarmModel } from "@/models/farm";
import { UserModel } from "@/models/user";

import { DAY_MS } from "./keys";

// ---------------------------------------------------------------------------------------------
// How often farms use Fowlex (plan step 12.5)

/**
 * To see the daily reminders work: how many days each farm was logged, and how many days its owners
 * opened Fowlex, in the last 7 and 28 Lagos days (today and the days before it).
 *
 * - **Days logged:** a day counts when any log on the farm covers it (a day's log, or a week's or a
 *   month's from its first day to its last). Worked out from the logs themselves.
 * - **Days opened:** the days an owner opened Fowlex in the business (ActivityDay, written once a day
 *   per person, never on Fowlex's support visits).
 * - **Logging steadily:** a farm with birds logged on 6 or more of the last 7 days.
 * - **Opening steadily:** an owner who opened Fowlex on 3 or more of the last 7 days.
 * - **Going quiet:** a farm with birds not logged lately, the longest without a log first; 3 days
 *   or more is worth a call.
 */
export const WEEK_DAYS = 7;
export const MONTH_DAYS = 28;
/** How many quiet farms the dashboard lists. */
export const QUIET_LISTED = 20;
/** A month's log covers at most this many days before its first: how far back to look for one. */
const LONGEST_LOG_DAYS = 31;

export type FarmHabit = {
  farmId: string;
  farmName: string;
  businessId: string;
  businessName: string;
  /** A batch with birds on it now. */
  birds: boolean;
  /** Days logged in the last 7 and the last 28. */
  week: number;
  month: number;
  /** The last day a log covers, or null if it was never logged. */
  lastLogged: string | null;
  /** Days since its last log (since its birds came, never logged); null with no birds and no log. */
  quietDays: number | null;
};

export type OwnerHabit = { accountId: string; name: string; week: number; month: number; lastOpened: string | null };

export type BusinessHabits = { today: string; farms: FarmHabit[]; owners: OwnerHabit[] };

export type FowlexHabits = {
  today: string;
  /** Farms with birds, and how many of them logged on 6 or more of the last 7 days. */
  farms: { steady: number; of: number };
  /** Owners of active businesses, and how many opened Fowlex on 3 or more of the last 7 days. */
  owners: { steady: number; of: number };
  /** Farms going quiet, the longest without a log first. */
  quiet: FarmHabit[];
  /** Quiet farms beyond those listed. */
  moreQuiet: number;
};

const daysFrom = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / DAY_MS);

type FarmRow = { _id: Types.ObjectId; name: string; businessId: Types.ObjectId };

/** Each farm's days logged and last log, as of the Lagos day `day`. */
async function habitsOfFarms(farms: FarmRow[], names: Map<string, string>, day: string): Promise<FarmHabit[]> {
  if (!farms.length) return [];
  const farmIds = farms.map((f) => f._id);
  const monthFrom = addDays(day, -(MONTH_DAYS - 1));
  const weekFrom = addDays(day, -(WEEK_DAYS - 1));
  const [batches, logs] = await Promise.all([
    BatchModel.find(
      { farmId: { $in: farmIds }, status: { $ne: "closed" }, placedOn: { $lte: day } },
      { farmId: 1, placedOn: 1 },
    ).lean(),
    DailyLogModel.find(
      { farmId: { $in: farmIds }, date: { $gte: addDays(monthFrom, -LONGEST_LOG_DAYS), $lte: day } },
      { farmId: 1, date: 1, endDate: 1 },
    ).lean(),
  ]);
  const covered = new Map<string, Set<string>>();
  const last = new Map<string, string>();
  for (const log of logs) {
    const key = String(log.farmId);
    const end = log.endDate ? (log.endDate < day ? log.endDate : day) : log.date;
    if (end > (last.get(key) ?? "")) last.set(key, end);
    const days = covered.get(key) ?? new Set<string>();
    for (let d = log.date < monthFrom ? monthFrom : log.date; d <= end; d = addDays(d, 1)) days.add(d);
    covered.set(key, days);
  }
  // Farms with nothing lately: their last log, from further back.
  const silent = farmIds.filter((id) => !last.has(String(id)));
  if (silent.length) {
    const older = await DailyLogModel.aggregate<{ _id: Types.ObjectId; last: string }>([
      { $match: { farmId: { $in: silent }, date: { $lte: day } } },
      { $group: { _id: "$farmId", last: { $max: { $ifNull: ["$endDate", "$date"] } } } },
    ]);
    for (const o of older) last.set(String(o._id), o.last > day ? day : o.last);
  }
  const placed = new Map<string, string>();
  for (const b of batches) {
    const key = String(b.farmId);
    if (!placed.has(key) || b.placedOn < placed.get(key)!) placed.set(key, b.placedOn);
  }
  return farms.map((f) => {
    const key = String(f._id);
    const days = [...(covered.get(key) ?? [])];
    const lastLogged = last.get(key) ?? null;
    const birds = placed.has(key);
    return {
      farmId: key,
      farmName: f.name,
      businessId: String(f.businessId),
      businessName: names.get(String(f.businessId)) ?? "",
      birds,
      week: days.filter((d) => d >= weekFrom).length,
      month: days.length,
      lastLogged,
      quietDays: lastLogged ? daysFrom(lastLogged, day) : birds ? daysFrom(placed.get(key)!, day) : null,
    };
  });
}

/** Quietest first: the longest without a log, then the fewest days logged this week, then by name. */
const quietestFirst = (a: FarmHabit, b: FarmHabit) =>
  (b.quietDays ?? -1) - (a.quietDays ?? -1) ||
  a.week - b.week ||
  a.businessName.localeCompare(b.businessName) ||
  a.farmName.localeCompare(b.farmName);

/** One business's farms (quietest first) and owners: for its page in the console. */
export async function businessHabits(businessId: string, now: Date = new Date()): Promise<BusinessHabits> {
  await connectDb();
  return asPlatform(async () => {
    const day = lagosToday(now);
    const id = new Types.ObjectId(businessId);
    const [business, farms, owners] = await Promise.all([
      BusinessModel.findOne({ _id: id }, { name: 1 }).lean(),
      FarmModel.find({ businessId: id, status: "active" }, { name: 1, businessId: 1 }).lean<FarmRow[]>(),
      UserModel.find({ businessId: id, role: "owner", status: "active" }, { accountId: 1, name: 1 })
        .sort({ createdAt: 1 })
        .lean(),
    ]);
    const names = new Map([[businessId, business?.name ?? ""]]);
    const [habits, opened] = await Promise.all([
      habitsOfFarms(farms, names, day),
      ActivityDayModel.find(
        {
          businessId: id,
          accountId: { $in: owners.map((o) => o.accountId) },
          day: { $gte: addDays(day, -(MONTH_DAYS - 1)), $lte: day },
        },
        { accountId: 1, day: 1 },
      ).lean(),
    ]);
    const weekFrom = addDays(day, -(WEEK_DAYS - 1));
    return {
      today: day,
      farms: habits.sort(quietestFirst),
      owners: owners.map((o) => {
        const days = opened.filter((a) => String(a.accountId) === String(o.accountId)).map((a) => a.day);
        return {
          accountId: String(o.accountId),
          name: o.name,
          week: days.filter((d) => d >= weekFrom).length,
          month: days.length,
          lastOpened: days.length ? days.reduce((a, b) => (a > b ? a : b)) : null,
        };
      }),
    };
  });
}

/** Across Fowlex: farms logging steadily, owners coming back steadily, and the farms going quiet. */
export async function fowlexHabits(now: Date = new Date()): Promise<FowlexHabits> {
  await connectDb();
  return asPlatform(async () => {
    const day = lagosToday(now);
    const businesses = await BusinessModel.find({ status: "active" }, { name: 1 }).lean();
    const ids = businesses.map((b) => b._id);
    const names = new Map(businesses.map((b) => [String(b._id), b.name as string]));
    const [farms, owners, opened] = await Promise.all([
      FarmModel.find({ businessId: { $in: ids }, status: "active" }, { name: 1, businessId: 1 }).lean<FarmRow[]>(),
      UserModel.find(
        { businessId: { $in: ids }, role: "owner", status: "active" },
        { accountId: 1, businessId: 1 },
      ).lean(),
      ActivityDayModel.aggregate<{ _id: { businessId: Types.ObjectId; accountId: Types.ObjectId }; days: number }>([
        { $match: { businessId: { $in: ids }, day: { $gte: addDays(day, -(WEEK_DAYS - 1)), $lte: day } } },
        { $group: { _id: { businessId: "$businessId", accountId: "$accountId" }, days: { $sum: 1 } } },
      ]),
    ]);
    const withBirds = (await habitsOfFarms(farms, names, day)).filter((f) => f.birds);
    const daysOpened = new Map(opened.map((o) => [`${o._id.businessId}:${o._id.accountId}`, o.days]));
    // Not logged yesterday or before, or not most days this week.
    const quiet = withBirds.filter((f) => (f.quietDays ?? 0) >= 2 || f.week < STEADY_LOG_DAYS).sort(quietestFirst);
    return {
      today: day,
      farms: { steady: withBirds.filter((f) => f.week >= STEADY_LOG_DAYS).length, of: withBirds.length },
      owners: {
        steady: owners.filter((o) => (daysOpened.get(`${o.businessId}:${o.accountId}`) ?? 0) >= STEADY_OPEN_DAYS)
          .length,
        of: owners.length,
      },
      quiet: quiet.slice(0, QUIET_LISTED),
      moreQuiet: Math.max(0, quiet.length - QUIET_LISTED),
    };
  });
}
