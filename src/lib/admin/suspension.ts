import "server-only";

import { Types } from "mongoose";

import { adminAction, REASON_MIN } from "./audit";
import { currentAdmin } from "./context";
import { HttpError } from "@/lib/auth/guard";
import { NOTICE_DAYS } from "@/lib/billing/retention";
import { connectDb } from "@/lib/db";
import { ALL_BUSINESSES, asPlatform } from "@/lib/tenancy/context";
import { BusinessModel } from "@/models/business";
import { DataDeletionModel } from "@/models/data-deletion";
import { SubscriptionModel } from "@/models/subscription";
import { UserModel } from "@/models/user";

/**
 * Suspending, restoring and deleting a business from the console (plan step 7.5).
 *
 * - Suspend (business.suspend, a reason): for fraud or abuse. Nobody can sign in to it, sessions
 *   already open end, its customers see it's unavailable, and scheduled jobs leave it be
 *   (src/lib/businesses/standing.ts). Nothing of it changes: every record stays as it was.
 * - Restore (business.suspend, a reason): open again, exactly as it was. Suspended time is free:
 *   its subscription's dates move on by the time spent suspended.
 * - Delete (data.delete, a reason and the business's name typed): schedules its data's deletion
 *   NOTICE_DAYS (30) on, the waiting period; on that day it's due, and only a second, typed
 *   confirmation deletes it (changeDeletion). It can be stopped or paused before then.
 */

const DAY = 86_400_000;

const reasonOf = (input: Record<string, unknown>) => {
  const reason = typeof input.reason === "string" ? input.reason.trim() : "";
  if (reason.length < REASON_MIN)
    throw new HttpError(400, "reason_required", `Say why, in at least ${REASON_MIN} characters.`, "reason");
  return reason;
};

async function businessOf(id: string) {
  const business = Types.ObjectId.isValid(id)
    ? await BusinessModel.findOne({ _id: id }, { name: 1, status: 1, suspension: 1 }).setOptions(ALL_BUSINESSES).lean()
    : null;
  if (!business) throw new HttpError(404, "not_found", "That business doesn't exist.");
  return business;
}

/** Suspends a business, with a reason; everyone in it is signed out at once. */
export async function suspendBusiness(id: string, input: Record<string, unknown>, now = new Date()) {
  const reason = reasonOf(input);
  await connectDb();
  return asPlatform(async () => {
    const business = await businessOf(id);
    if (business.status !== "active")
      throw new HttpError(
        409,
        "not_active",
        business.status === "suspended" ? "It's suspended already." : "It's closed.",
      );
    // adminAction has checked someone is signed in, with the permission.
    const admin = currentAdmin()!;
    const suspension = { at: now, byName: admin.name, reason };
    await adminAction(
      {
        action: "business.suspend",
        kind: "suspend",
        target: { businessId: id, type: "business", id },
        reason,
        before: { status: "active" },
        after: { status: "suspended" },
      },
      async (session) => {
        await BusinessModel.updateOne(
          { _id: id },
          { $set: { status: "suspended", suspension } },
          { session },
        ).setOptions(ALL_BUSINESSES);
        // Sessions already open end now, not when they next check.
        await UserModel.updateMany({ businessId: id }, { $inc: { sessionVersion: 1 } }, { session }).setOptions(
          ALL_BUSINESSES,
        );
      },
    );
    return { status: "suspended" as const, suspension: { ...suspension, at: now.toISOString() } };
  });
}

/** The subscription's dates that move on by the time spent suspended (when set). */
const MOVED_DATES = ["currentPeriodEnd", "nextChargeAt", "trialEndsAt", "nextRetryAt", "graceEndsAt"] as const;

/**
 * Restores a suspended business, with a reason: open again, as it was. Suspended time is free, as
 * a pause is: its subscription's period (and next charge, trial end, or any retry and grace days)
 * moves on by exactly the time it spent suspended, and nothing is charged for it.
 */
export async function restoreBusiness(id: string, input: Record<string, unknown>, now = new Date()) {
  const reason = reasonOf(input);
  await connectDb();
  return asPlatform(async () => {
    const business = await businessOf(id);
    if (business.status !== "suspended") throw new HttpError(409, "not_suspended", "It isn't suspended.");
    await adminAction(
      {
        action: "business.suspend",
        kind: "restore",
        target: { businessId: id, type: "business", id },
        reason,
        before: { status: "suspended", suspension: business.suspension },
        after: { status: "active" },
      },
      async (session) => {
        await BusinessModel.updateOne(
          { _id: id },
          { $set: { status: "active", suspension: null } },
          { session },
        ).setOptions(ALL_BUSINESSES);
        const sub = await SubscriptionModel.findOne({ businessId: id }, MOVED_DATES.join(" ")).session(session).lean();
        const away = business.suspension ? now.getTime() - new Date(business.suspension.at).getTime() : 0;
        if (!sub || away <= 0) return;
        const moved: Record<string, Date> = {};
        for (const field of MOVED_DATES) {
          const at = sub[field] as Date | null | undefined;
          if (at) moved[field] = new Date(at.getTime() + away);
        }
        if (Object.keys(moved).length)
          await SubscriptionModel.updateOne({ _id: sub._id, businessId: id }, { $set: moved }, { session });
      },
    );
    return { status: "active" as const };
  });
}

/**
 * Schedules a business's data for deletion, on request (the owner asked, or a closed fraud case):
 * a reason, and its name typed exactly. It waits NOTICE_DAYS, then a second confirmation deletes it.
 */
export async function requestDeletion(id: string, input: Record<string, unknown>, now = new Date()) {
  const reason = reasonOf(input);
  await connectDb();
  return asPlatform(async () => {
    const business = await businessOf(id);
    if (typeof input.confirmName !== "string" || input.confirmName.trim() !== business.name)
      throw new HttpError(400, "invalid", "Type the business's name exactly, to confirm.", "confirmName");
    if (await DataDeletionModel.exists({ businessId: id, open: true }))
      throw new HttpError(409, "already_scheduled", "Its deletion is scheduled already.");
    const scheduledFor = new Date(now.getTime() + NOTICE_DAYS * DAY);
    await adminAction(
      {
        action: "data.delete",
        kind: "request",
        target: { businessId: id, type: "data_deletion" },
        reason,
        after: { status: "scheduled", scheduledFor: scheduledFor.toISOString() },
      },
      async (session) => {
        await DataDeletionModel.create(
          [{ businessId: id, businessName: business.name, readOnlySince: now, scheduledFor, note: reason }],
          { session },
        );
      },
    );
    return { status: "scheduled" as const, scheduledFor: scheduledFor.toISOString() };
  });
}
