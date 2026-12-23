import "server-only";

import { Types } from "mongoose";

import { today } from "@/lib/dates";
import { connectDb } from "@/lib/db";
import { ALL_BUSINESSES } from "@/lib/tenancy/context";
import { ActivityDayModel } from "@/models/activity-day";

/**
 * The days people open Fowlex (plan step 12.5): the first time a day that someone's session is read
 * in a business (a page in the app, or one of its APIs), one ActivityDay row is upserted for their
 * account, the business and the Lagos day. Each server remembers who it has already written today,
 * so a person costs one write a day, not one a request. Never for Fowlex's support visits, nor a
 * customer's portal.
 */

/** Who this server has written today: `business:account` → the Lagos day. */
const written = new Map<string, string>();
/** Past this many people, the memory starts again (a few repeated upserts are harmless). */
const REMEMBER_AT_MOST = 20_000;

/** Forgets who was written: for tests, whose database is wiped between them. */
export function forgetOpened() {
  written.clear();
}

type Who = { accountId: string; businessId: string; role: string; visit?: unknown };

/**
 * Notes that `who` opened Fowlex today. Returns the write to hand to waitUntil, or null when there's
 * nothing to write (already written today, a support visit, a customer). Never throws.
 */
export function noteOpened(who: Who, now = new Date()): Promise<void> | null {
  if (who.visit || who.role === "customer") return null;
  if (!Types.ObjectId.isValid(who.accountId) || !Types.ObjectId.isValid(who.businessId)) return null;
  const day = today(now);
  const key = `${who.businessId}:${who.accountId}`;
  if (written.get(key) === day) return null;
  if (written.size >= REMEMBER_AT_MOST) written.clear();
  written.set(key, day);
  return (async () => {
    try {
      await connectDb();
      await ActivityDayModel.updateOne(
        {
          businessId: new Types.ObjectId(who.businessId),
          accountId: new Types.ObjectId(who.accountId),
          day,
        },
        { $setOnInsert: { at: now } },
        { upsert: true, ...ALL_BUSINESSES },
      );
    } catch (error) {
      // Tried again on their next request.
      if (written.get(key) === day) written.delete(key);
      console.error("[usage] noting a day opened", error);
    }
  })();
}
