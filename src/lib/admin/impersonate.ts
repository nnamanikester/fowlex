import "server-only";

import { randomUUID } from "node:crypto";
import { Types } from "mongoose";

import { adminAction, REASON_MIN } from "./audit";
import { currentAdmin } from "./context";
import { canAdmin } from "./permissions";
import { HttpError } from "@/lib/auth/guard";
import { type SessionClaims, signSession, signVisitLink, verifyVisitLink } from "@/lib/auth/jwt";
import type { Role } from "@/lib/auth/permissions";
import { connectDb } from "@/lib/db";
import { appOrigin } from "@/lib/emails/send";
import { ALL_BUSINESSES, asPlatform } from "@/lib/tenancy/context";
import { AccountModel } from "@/models/account";
import { AuditLogModel } from "@/models/audit-log";
import { BusinessModel } from "@/models/business";
import { type SupportVisit, SupportVisitModel } from "@/models/support-visit";
import { UserModel } from "@/models/user";

/**
 * Looking as a business (plan step 7.4): Fowlex's support opens the app as the business's owner
 * sees it, to help.
 *
 * - It needs `impersonate` and a reason (at least ten characters). It's read-only unless the staff
 *   member also has `impersonate.write` and asks for it.
 * - It lasts an hour at most (VISIT_MINUTES): the session it opens expires then, and every request
 *   checks the visit, so ending it early (from the app's banner or the console) ends it at once.
 * - The link that opens it works once, for two minutes.
 * - Every visit is in the admin audit log (impersonate, kind read or write) and in the business's
 *   own activity log, as Fowlex's ("Opened the business to help", "Finished helping").
 * - In the app, a banner says so the whole time. A read-only visit can change nothing (the guard
 *   refuses every write); a write visit's changes are logged as the staff member's, as Fowlex.
 */

export const VISIT_MINUTES = 60;

export type VisitView = {
  id: string;
  businessId: string;
  adminName: string;
  reason: string;
  write: boolean;
  startedAt: string;
  endsAt: string;
  endedAt: string | null;
};

const viewOf = (v: SupportVisit): VisitView => ({
  id: String(v._id),
  businessId: String(v.businessId),
  adminName: v.adminName,
  reason: v.reason,
  write: v.write,
  startedAt: v.startedAt.toISOString(),
  endsAt: v.endsAt.toISOString(),
  endedAt: v.endedAt ? v.endedAt.toISOString() : null,
});

/** The visit's line in the business's own activity log: Fowlex's, with the reason. */
async function logVisit(visit: SupportVisit, event: "support_visit_started" | "support_visit_ended") {
  await AuditLogModel.insertMany([
    {
      businessId: visit.businessId,
      farmId: null,
      actorId: null,
      actorName: `${visit.adminName} (Fowlex)`,
      origin: "system",
      opId: randomUUID(),
      action: "event",
      event,
      model: "Business",
      docId: visit.businessId,
      label: `${visit.write ? "Able to change things" : "Read-only"}: ${visit.reason}`,
      refs: {},
      changes: [],
    },
  ] as never[]);
}

/**
 * Starts a visit to a business, as its owner, from the console; returns the link that opens it in
 * the app (once, within two minutes) and when it ends.
 */
export async function startVisit(businessId: string, input: Record<string, unknown>, now = new Date()) {
  // The route signed them in (requireAdminPermission), so someone is.
  const admin = currentAdmin()!;
  const write = input.write === true;
  if (write && !canAdmin(admin.role, "impersonate.write"))
    throw new HttpError(403, "forbidden", "Changing things while looking as a business needs a second permission.");
  const reason = typeof input.reason === "string" ? input.reason.trim() : "";
  if (reason.length < REASON_MIN)
    throw new HttpError(400, "reason_required", `Say why, in at least ${REASON_MIN} characters.`, "reason");
  await connectDb();
  return asPlatform(async () => {
    const business = Types.ObjectId.isValid(businessId)
      ? await BusinessModel.findOne({ _id: businessId }, { name: 1 }).lean()
      : null;
    if (!business) throw new HttpError(404, "not_found", "That business doesn't exist.");
    const owner = await UserModel.findOne({ businessId, role: "owner", status: "active" }, { _id: 1 })
      .setOptions(ALL_BUSINESSES)
      .sort({ createdAt: 1 })
      .lean();
    if (!owner) throw new HttpError(409, "no_owner", "This business has no owner to look as.");
    const endsAt = new Date(now.getTime() + VISIT_MINUTES * 60_000);
    const visit = await adminAction(
      {
        action: "impersonate",
        kind: write ? "write" : "read",
        target: { businessId, type: "visit" },
        reason,
        after: (v: SupportVisit) => ({ visitId: String(v._id), write, endsAt: endsAt.toISOString() }),
      },
      async (session) => {
        const [v] = await SupportVisitModel.create(
          [
            {
              businessId,
              userId: owner._id,
              adminId: admin.id,
              adminName: admin.name,
              reason,
              write,
              startedAt: now,
              endsAt,
            },
          ],
          { session },
        );
        return v.toObject() as SupportVisit;
      },
    );
    await logVisit(visit, "support_visit_started");
    const link = `${appOrigin()}/api/auth/visit?token=${await signVisitLink(String(visit._id))}`;
    return { visit: viewOf(visit), link, businessName: business.name };
  });
}

/**
 * Opens a visit from its link, in the app: the session (as the owner, marked as the visit, ending
 * with it) to set as the cookie. A link that's expired, used, or for a visit that's over opens nothing.
 */
export async function openVisit(token: string | null, now = new Date()) {
  const id = await verifyVisitLink(token);
  if (!id || !Types.ObjectId.isValid(id)) return null;
  await connectDb();
  // Claimed once: a second click (or a copied link) finds it opened.
  const visit = await SupportVisitModel.findOneAndUpdate(
    { _id: id, openedAt: null, endedAt: null, endsAt: { $gt: now } },
    { $set: { openedAt: now } },
    { returnDocument: "after" },
  ).lean<SupportVisit>();
  if (!visit) return null;
  const member = await UserModel.findOne({ _id: visit.userId }, { accountId: 1, sessionVersion: 1, role: 1 })
    .setOptions(ALL_BUSINESSES)
    .lean();
  const account = member ? await AccountModel.findById(member.accountId, { sessionVersion: 1 }).lean() : null;
  if (!member || !account) return null;
  const claims: SessionClaims = {
    userId: String(member._id),
    accountId: String(account._id),
    sessionVersion: account.sessionVersion,
    memberVersion: member.sessionVersion,
    role: member.role as Role,
    visit: { id: String(visit._id), readOnly: !visit.write },
  };
  return { token: await signSession(claims, { expiresAt: visit.endsAt }), endsAt: visit.endsAt };
}

/** Ends a visit (from the app's banner, or the console), once; logged in the business's activity. */
export async function endVisit(id: string, by: string, now = new Date()) {
  if (!Types.ObjectId.isValid(id)) return null;
  await connectDb();
  const visit = await SupportVisitModel.findOneAndUpdate(
    { _id: id, endedAt: null },
    { $set: { endedAt: now, endedBy: by } },
    { returnDocument: "after" },
  ).lean<SupportVisit>();
  if (visit) await logVisit(visit, "support_visit_ended");
  return visit ? viewOf(visit) : null;
}

/** A business's visits, newest first, for the console (on, ended or run out). */
export async function visitsOf(businessId: string, limit = 20) {
  if (!Types.ObjectId.isValid(businessId)) return [];
  await connectDb();
  const visits = await SupportVisitModel.find({ businessId })
    .sort({ startedAt: -1 })
    .limit(limit)
    .lean<SupportVisit[]>();
  return visits.map(viewOf);
}

/** Ends every visit still on for a business, from the console. */
export async function endVisitsOf(businessId: string, by: string, now = new Date()) {
  const on = (await visitsOf(businessId, 50)).filter((v) => !v.endedAt && Date.parse(v.endsAt) > now.getTime());
  for (const v of on) await endVisit(v.id, by, now);
  return on.length;
}
