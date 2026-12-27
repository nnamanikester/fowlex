import "server-only";

import { dayIn, recipients } from "./log-reminders";
import { minutesIn, minutesOf } from "./quiet";
import { notify } from "./send";
import type { Role } from "@/lib/auth/permissions";
import { addDays } from "@/lib/dates";
import { connectDb } from "@/lib/db";
import { DEFAULT_LOG_TIME } from "@/lib/farms/rules";
import { DEFAULT_COUNT_DAY, weekdayOf } from "@/lib/inventory/count-left";
import { COUNTED_CATEGORIES } from "@/lib/inventory/rules";
import { currentBusiness } from "@/lib/tenancy/context";
import { everyBusiness } from "@/lib/tenancy/jobs";
import { worksOn } from "@/lib/users/on-farm";
import { BusinessModel } from "@/models/business";
import { FarmModel } from "@/models/farm";
import { InventoryItemModel } from "@/models/inventory-item";
import { ReminderSentModel } from "@/models/reminder-sent";
import { StockCountModel } from "@/models/stock-count";
import { StockMovementModel } from "@/models/stock-movement";
import { UserModel } from "@/models/user";

/**
 * Once a week (Phase 14.2): on the farm's chosen day (Sunday unless it chose another), from its
 * logging time, a phone reminder asks whoever logs the farm to count what's left, when the farm
 * keeps counted things (feed, shavings, charcoal…) and nobody counted them in the 7 days to today.
 * Since the farm's day says when a bag finishes (Phase 20), the count is the check: it's asked for
 * only when nothing was said to finish for a while (`QUIET_DAYS`). Once a farm a day, whichever
 * hourly run gets there first. Returns how many people were reached.
 */
/** Days with nothing said to finish on the farm's day before the store count is asked for. */
export const QUIET_DAYS = 14;

export async function sendCountReminders(now = new Date()) {
  return everyBusiness(async () => {
    await connectDb();
    const business = await BusinessModel.findOne({ _id: currentBusiness() }, { timezone: 1 }).lean();
    const timeZone = business?.timezone ?? "Africa/Lagos";
    const day = dayIn(now, timeZone);
    const minutes = minutesIn(now, timeZone);
    let reached = 0;
    const farms = await FarmModel.find(
      { status: "active" },
      { name: 1, logTime: 1, countDay: 1, businessId: 1 },
    ).lean();
    for (const farm of farms) {
      if (weekdayOf(day) !== (farm.countDay ?? DEFAULT_COUNT_DAY)) continue;
      if (minutes < minutesOf(farm.logTime ?? DEFAULT_LOG_TIME)!) continue;
      const counts = await InventoryItemModel.exists({
        farmId: farm._id,
        archived: { $ne: true },
        category: { $in: COUNTED_CATEGORIES },
      });
      if (!counts) continue;
      const counted = await StockCountModel.exists({
        farmId: farm._id,
        status: { $ne: "discarded" },
        date: { $gte: addDays(day, -6), $lte: day },
      });
      if (counted) continue;
      const finished = await StockMovementModel.exists({
        farmId: farm._id,
        "source.kind": "farm-day",
        date: { $gte: addDays(day, -(QUIET_DAYS - 1)), $lte: day },
      });
      if (finished) continue;
      try {
        await ReminderSentModel.create({ _id: `count:${farm._id}:${day}`, sentAt: now });
      } catch (error) {
        if ((error as { code?: number }).code === 11000) continue;
        throw error;
      }
      const people = await UserModel.find(
        { businessId: farm.businessId, status: "active", accountId: { $exists: true }, ...worksOn(farm._id) },
        { accountId: 1, role: 1 },
      ).lean();
      const message = {
        kind: "log" as const,
        title: `Count the store at ${farm.name}`,
        body: "Say what's left of the feed, shavings and charcoal. It takes a minute.",
        url: "/inventory/count",
        tag: `count-${farm._id}`,
      };
      for (const person of recipients("log", people as { accountId: unknown; role: Role }[])) {
        const { sent } = await notify(String(person.accountId), message, { timeZone, now });
        if (sent) reached++;
      }
    }
    return reached;
  });
}
