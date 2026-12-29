import "server-only";

import type { Types } from "mongoose";

import { minutesIn, minutesOf } from "./quiet";
import { notify } from "./send";
import { can, type Role } from "@/lib/auth/permissions";
import { connectDb } from "@/lib/db";
import { DEFAULT_LOG_TIME } from "@/lib/farms/rules";
import { currentBusiness } from "@/lib/tenancy/context";
import { everyBusiness } from "@/lib/tenancy/jobs";
import { worksOn } from "@/lib/users/on-farm";
import { BatchModel } from "@/models/batch";
import { BusinessModel } from "@/models/business";
import { DailyLogModel } from "@/models/daily-log";
import { FarmModel } from "@/models/farm";
import { FarmDayModel } from "@/models/farm-day";
import { ReminderSentModel } from "@/models/reminder-sent";
import { UserModel } from "@/models/user";

/**
 * Who is reminded when, each day the farm's day isn't logged: whoever logs it at the farm's
 * own time, then its managers, then its owners. Times are the business's.
 */
export const STAGES = [
  { key: "log", at: null },
  { key: "manager", at: "16:00" },
  { key: "owner", at: "19:00" },
] as const;
export type Stage = (typeof STAGES)[number]["key"];

/** The calendar day at `now` in `timeZone`, "yyyy-mm-dd". */
export function dayIn(now: Date, timeZone: string) {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

/** The stage due now: the last one whose time has come, or null before the farm's logging time. */
export function stageDue(minutes: number, logTime: string): Stage | null {
  const start = minutesOf(logTime) ?? minutesOf(DEFAULT_LOG_TIME)!;
  let due: Stage | null = null;
  for (const s of STAGES) if (minutes >= Math.max(start, s.at ? minutesOf(s.at)! : start)) due = s.key;
  return due;
}

type Person = { accountId: unknown; role: Role };

/** Who a stage reminds: whoever logs (staff, else managers, else owners), then managers, then owners. */
export function recipients(stage: Stage, people: Person[]) {
  const byRole = (role: Role) => people.filter((p) => p.role === role);
  if (stage === "manager") return byRole("manager");
  if (stage === "owner") return byRole("owner");
  const loggers = people.filter((p) => can(p.role, "log.write"));
  for (const role of ["staff", "manager", "owner"] as const) {
    const some = loggers.filter((p) => p.role === role);
    if (some.length) return some;
  }
  // Anyone else who may log (a role that logs but none of the above).
  return loggers;
}

/**
 * Whether the farm's day still isn't logged: it has batches with birds, and one of them has no log
 * covering `day` (the farm's day gives every batch its log; a batch logged on its own counts too).
 */
async function notLogged(farmId: Types.ObjectId, day: string) {
  const batches = await BatchModel.find(
    { farmId, status: { $ne: "closed" }, pickedUp: { $ne: false }, placedOn: { $lte: day } },
    { _id: 1 },
  ).lean();
  if (!batches.length) return false;
  if (await FarmDayModel.exists({ farmId, date: day })) return false;
  const logged = new Set(
    (
      await DailyLogModel.find(
        {
          farmId,
          batchId: { $in: batches.map((b) => b._id) },
          date: { $lte: day },
          $or: [{ date: day }, { endDate: { $gte: day } }],
        },
        { batchId: 1 },
      ).lean()
    ).map((l) => String(l.batchId)),
  );
  return batches.some((b) => !logged.has(String(b._id)));
}

/** Claims a farm's stage for the day; false when another run already has. */
async function claim(farmId: unknown, day: string, stage: Stage, now: Date) {
  try {
    await ReminderSentModel.create({ _id: `log:${farmId}:${day}:${stage}`, sentAt: now });
    return true;
  } catch (error) {
    if ((error as { code?: number }).code === 11000) return false;
    throw error;
  }
}

/**
 * Hourly: for every farm with a house not yet logged today, the reminder that's due goes to the
 * phones of those it's for, once per stage a day. A run that comes late sends only the latest stage
 * due (the ones it skipped are marked sent). Nothing by email. Returns how many people were reached.
 */
export async function sendLogReminders(now = new Date()) {
  return everyBusiness(
    async () => {
      await connectDb();
      const business = await BusinessModel.findOne({ _id: currentBusiness() }, { timezone: 1 }).lean();
      const timeZone = business?.timezone ?? "Africa/Lagos";
      const day = dayIn(now, timeZone);
      const minutes = minutesIn(now, timeZone);
      let reached = 0;
      for (const farm of await FarmModel.find({ status: "active" }, { name: 1, logTime: 1, businessId: 1 }).lean()) {
        const stage = stageDue(minutes, farm.logTime ?? DEFAULT_LOG_TIME);
        if (!stage) continue;
        if (!(await notLogged(farm._id, day))) continue;
        // Earlier stages it came too late for are marked, never sent after a later one.
        for (const s of STAGES.slice(
          0,
          STAGES.findIndex((x) => x.key === stage),
        ))
          await claim(farm._id, day, s.key, now);
        if (!(await claim(farm._id, day, stage, now))) continue;

        const people = await UserModel.find(
          { businessId: farm.businessId, status: "active", accountId: { $exists: true }, ...worksOn(farm._id) },
          { accountId: 1, role: 1 },
        ).lean();
        // The farm's day, once: never a batch or a house at a time.
        const message = {
          kind: "log" as const,
          title: stage === "log" ? `Time to log ${farm.name}` : `${farm.name} still isn't logged`,
          body:
            stage === "log"
              ? "Is everything alright on the farm today? One tap if it is."
              : "Today's log isn't in yet. One tap if all is well.",
          url: "/log",
          tag: `log-${farm._id}`,
        };
        for (const person of recipients(stage, people as Person[])) {
          const { sent } = await notify(String(person.accountId), message, { timeZone, now });
          if (sent) reached++;
        }
      }
      return reached;
    },
    { writes: true },
  );
}
