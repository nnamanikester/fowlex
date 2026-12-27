import "server-only";

import mongoose, { type ClientSession, Types } from "mongoose";

import { ownersOf } from "./dunning";
import { platformSettings } from "./platform";
import { adminAction } from "@/lib/admin/audit";
import { currentAdmin } from "@/lib/admin/context";
import { canAdmin } from "@/lib/admin/permissions";
import { HttpError } from "@/lib/auth/guard";
import { today as lagosToday } from "@/lib/dates";
import { connectDb } from "@/lib/db";
import { appOrigin, sendFowlexTemplate } from "@/lib/emails/send";
import { dataDeletionScheduled } from "@/lib/emails/templates";
import { asPlatform, ALL_BUSINESSES, inBusiness } from "@/lib/tenancy/context";
import { BusinessModel } from "@/models/business";
import { type DataDeletion, DataDeletionModel, type DeletionStatus } from "@/models/data-deletion";
import { SubscriptionModel } from "@/models/subscription";

const DAY = 86_400_000;

/**
 * Keeping, and then deleting, the data of a business that only reads (plan step 4.11).
 *
 * A business that cancelled (once its paid period is over) or didn't pay keeps every record, and
 * can read and export all of it. After PlatformSettings.retentionDays (365 by default, a year, as
 * the privacy policy says) of reading only, the daily job schedules its deletion for NOTICE_DAYS
 * later and tells the owners (they can pay, or export, before then). On that day it is `due`:
 * nothing is deleted until a member of staff with data.delete confirms it in the console, typing
 * the business's name. Never automatic.
 *
 * Staff stop a deletion (data.delete) or pause it (business.suspend), each with a reason, audited;
 * paying stops it at once (applyPaid).
 */
export const NOTICE_DAYS = 30;

/**
 * Every collection a business's records are deleted from, frozen here so a model added later is
 * a decision, not an accident (a test fails until it's on this list or KEPT_ON_DELETION).
 */
export const DELETED_COLLECTIONS = Object.freeze([
  "activitydays",
  "advances",
  "assets",
  "attendances",
  "auditlogs",
  "balanceentries",
  "batches",
  "businessnotes",
  "checkedrecords",
  "collections",
  "contractchanges",
  "contracts",
  "contracttemplates",
  "counters",
  "customers",
  "dailylogs",
  "farmdays",
  "deals",
  "eggsettings",
  "employees",
  "expensecategories",
  "expenses",
  "exportjobs",
  "farms",
  "featureoverrides",
  "featureuses",
  "forecastsnapshots",
  "healthevents",
  "houses",
  "incubators",
  "inventoryitems",
  "invites",
  "invoices",
  "onboardings",
  "payments",
  "payouts",
  "payrollruns",
  "paystackaccounts",
  "recurringexpenses",
  "salesorders",
  "scenarios",
  "settings",
  "stockcounts",
  "stockmovements",
  "subscriptions",
  "supportvisits",
  "suppliers",
  "supportrequests",
  "users",
  "walletsecurities",
  "withdrawalpins",
] as const);

/**
 * Kept when a business's data is deleted: what it paid Fowlex and Fowlex's invoices for it (Fowlex's
 * own accounts, which tax law keeps), the records of the deletion and of the request for it, and its wallet and its
 * ledger (money Fowlex holds for it, and how it got there; the platform's position counts it until
 * it's paid out or written off, and the ledger is append-only), and its withdrawals (what left it).
 */
export const KEPT_ON_DELETION = Object.freeze([
  "billingpayments",
  "billinginvoices",
  "datadeletions",
  "datarequests",
  "wallets",
  "wallettransactions",
  "withdrawals",
] as const);

/** When a subscription started reading only, or null if it doesn't. */
export function readOnlySince(
  sub: { status: string; statusChangedAt?: Date | null; currentPeriodEnd?: Date | null },
  now: Date,
) {
  if (sub.status === "read_only") return sub.statusChangedAt ?? null;
  if (sub.status !== "cancelled") return null;
  const end = sub.currentPeriodEnd ?? sub.statusChangedAt ?? null;
  return end && end <= now ? end : null;
}

type DeletionDoc = DataDeletion & { _id: Types.ObjectId; createdAt: Date };

/** A business's deletion as the console shows it: its open one, else its last; null if none. */
export async function deletionOf(businessId: string) {
  await connectDb();
  const d = await DataDeletionModel.findOne({ businessId: new Types.ObjectId(businessId) })
    .sort({ open: -1, createdAt: -1 })
    .lean<DeletionDoc>();
  return d
    ? {
        id: String(d._id),
        status: d.status as DeletionStatus,
        readOnlySince: d.readOnlySince.toISOString(),
        scheduledFor: d.scheduledFor.toISOString(),
        note: d.note,
        doneAt: d.doneAt ? d.doneAt.toISOString() : null,
        deleted: (d.deleted ?? null) as Record<string, number> | null,
      }
    : null;
}

/**
 * Daily (runBilling): a business that has read only for longer than its retention gets its deletion
 * scheduled (once for each time it went read-only; a stopped one isn't scheduled again until it
 * reads only anew) and its owners told; a scheduled one whose day has come is due, waiting for
 * staff. Returns how many were scheduled.
 */
export async function scheduleDeletions(now = new Date(), origin = appOrigin()) {
  const { retentionDays } = await platformSettings();
  const cutoff = new Date(now.getTime() - retentionDays * DAY);
  const [candidates, existing] = await asPlatform(async () => {
    await connectDb();
    return Promise.all([
      SubscriptionModel.find(
        {
          $or: [
            { status: "read_only", statusChangedAt: { $lte: cutoff } },
            { status: "cancelled", currentPeriodEnd: { $lte: cutoff } },
          ],
        },
        { businessId: 1, status: 1, statusChangedAt: 1, currentPeriodEnd: 1 },
      ).lean(),
      DataDeletionModel.find({}, { businessId: 1, readOnlySince: 1, open: 1 }).lean(),
    ]);
  });
  let scheduled = 0;
  for (const sub of candidates) {
    const since = readOnlySince(sub, now)!;
    const already = existing.some(
      (d) => String(d.businessId) === String(sub.businessId) && (d.open || d.readOnlySince >= since),
    );
    if (already) continue;
    const business = await BusinessModel.findOne({ _id: sub.businessId }, { name: 1 })
      .setOptions(ALL_BUSINESSES)
      .lean();
    const scheduledFor = new Date(now.getTime() + NOTICE_DAYS * DAY);
    try {
      await DataDeletionModel.create({
        businessId: sub.businessId!,
        businessName: business?.name ?? "",
        readOnlySince: since,
        scheduledFor,
        noticeSentAt: now,
      });
    } catch (error) {
      // Scheduled a moment ago by another run.
      if ((error as { code?: number }).code === 11000) continue;
      throw error;
    }
    scheduled++;
    await inBusiness(sub.businessId, async () => {
      for (const owner of await ownersOf(sub.businessId))
        await sendFowlexTemplate(
          owner.email,
          dataDeletionScheduled({
            name: owner.name,
            business: business?.name ?? "",
            date: lagosToday(scheduledFor),
            link: `${origin}/settings/billing`,
          }),
          { origin },
        ).catch((error) => console.error("[billing] deletion notice", String(sub.businessId), error));
    });
  }
  await DataDeletionModel.updateMany({ status: "scheduled", scheduledFor: { $lte: now } }, { $set: { status: "due" } });
  return scheduled;
}

/** Paying stops any deletion on its way (in the transaction that applies the payment). */
export async function stopDeletionOnPayment(businessId: unknown, now: Date, session: ClientSession) {
  await DataDeletionModel.updateMany(
    { businessId: new Types.ObjectId(String(businessId)), open: true },
    { $set: { status: "stopped", open: false, stoppedAt: now, note: "The business paid." } },
    { session },
  );
}

async function openDeletion(businessId: string) {
  await connectDb();
  const d = Types.ObjectId.isValid(businessId)
    ? await DataDeletionModel.findOne({ businessId: new Types.ObjectId(businessId), open: true }).lean<DeletionDoc>()
    : null;
  if (!d) throw new HttpError(404, "not_found", "This business has no deletion on its way.");
  return d;
}

const reasonOf = (input: Record<string, unknown>) => (typeof input.reason === "string" ? input.reason.trim() : "");

/**
 * What staff do with a business's deletion in the console, with a reason, audited:
 *
 * - `stop` (data.delete): it won't happen; the business keeps reading only.
 * - `pause` (business.suspend) and `resume`: held, then on its way again (due if its day passed).
 * - `confirm` (data.delete): only once it's due, typing the business's name: its data is deleted.
 */
export async function changeDeletion(businessId: string, input: Record<string, unknown>, now = new Date()) {
  // Who may, first: a role without the permission learns nothing more.
  const needs = input.action === "pause" || input.action === "resume" ? "business.suspend" : "data.delete";
  const admin = currentAdmin();
  if (!admin || !canAdmin(admin.role, needs)) throw new HttpError(403, "forbidden", "Your role can't do this.");
  const d = await openDeletion(businessId);
  const reason = reasonOf(input);
  const target = { businessId, type: "data_deletion", id: d._id };
  const set = (fields: Partial<DataDeletion>) => async (session: ClientSession) => {
    await DataDeletionModel.updateOne({ _id: d._id, open: true }, { $set: fields }, { session });
    return fields;
  };
  switch (input.action) {
    case "stop":
      return adminAction(
        {
          action: "data.delete",
          kind: "stop",
          target,
          reason,
          before: { status: d.status },
          after: { status: "stopped" },
        },
        set({ status: "stopped", open: false, stoppedAt: now, note: reason }),
      );
    case "pause":
      if (d.status === "paused") throw new HttpError(409, "paused", "It's paused already.");
      return adminAction(
        {
          action: "business.suspend",
          kind: "pause_deletion",
          target,
          reason,
          before: { status: d.status },
          after: { status: "paused" },
        },
        set({ status: "paused", pausedAt: now, note: reason }),
      );
    case "resume": {
      if (d.status !== "paused") throw new HttpError(409, "not_paused", "Only a paused deletion can go on.");
      const status = d.scheduledFor <= now ? "due" : "scheduled";
      return adminAction(
        {
          action: "business.suspend",
          kind: "resume_deletion",
          target,
          reason,
          before: { status: d.status },
          after: { status },
        },
        set({ status, pausedAt: null, note: reason }),
      );
    }
    case "confirm":
      return confirmDeletion(d, input, now);
    default:
      throw new HttpError(400, "invalid", "Choose stop, pause, resume or confirm.", "action");
  }
}

async function confirmDeletion(d: DeletionDoc, input: Record<string, unknown>, now: Date) {
  if (d.status !== "due" || d.scheduledFor > now)
    throw new HttpError(409, "not_due", `It can be confirmed from ${lagosToday(d.scheduledFor)}, not before.`);
  if (typeof input.confirmName !== "string" || input.confirmName.trim() !== d.businessName)
    throw new HttpError(400, "invalid", "Type the business's name exactly, to confirm.", "confirmName");
  const admin = currentAdmin();
  const businessId = String(d.businessId);
  // Claimed and audited first: two confirmations at once delete once.
  await adminAction(
    {
      action: "data.delete",
      kind: "confirm",
      target: { businessId, type: "data_deletion", id: d._id },
      reason: reasonOf(input),
      before: { status: d.status },
      after: { status: "done" },
    },
    async (session) => {
      const claimed = await DataDeletionModel.updateOne(
        { _id: d._id, status: "due" },
        { $set: { confirmedAt: now, confirmedBy: admin ? new Types.ObjectId(admin.id) : null } },
        { session },
      );
      if (!claimed.modifiedCount) throw new HttpError(409, "not_due", "It changed a moment ago. Open it again.");
    },
  );
  const deleted = await deleteBusinessData(businessId, now);
  await DataDeletionModel.updateOne(
    { _id: d._id },
    { $set: { status: "done", open: false, doneAt: new Date(), deleted } },
  );
  return { status: "done" as const, deleted };
}

/**
 * Deletes every record of one business from DELETED_COLLECTIONS, for good (not the soft delete
 * people's deletes use), and marks the business closed and deleted. What's kept is
 * KEPT_ON_DELETION; files in the upload store (receipts) are left to its own clean-up. Returns
 * how many records went from each collection. Only ever called by a confirmed deletion.
 */
export async function deleteBusinessData(businessId: string, now = new Date()) {
  await connectDb();
  const db = mongoose.connection.db!;
  const id = new Types.ObjectId(businessId);
  const deleted: Record<string, number> = {};
  for (const name of DELETED_COLLECTIONS) {
    const { deletedCount } = await db.collection(name).deleteMany({ businessId: id });
    if (deletedCount) deleted[name] = deletedCount;
  }
  await db.collection("businesses").updateOne({ _id: id }, { $set: { status: "closed", deletedAt: now } });
  return deleted;
}
