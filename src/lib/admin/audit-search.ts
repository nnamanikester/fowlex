import "server-only";

import { Types } from "mongoose";

import { LOGGED_ACTIONS } from "./labels";
import { HttpError } from "@/lib/auth/guard";
import { connectDb } from "@/lib/db";
import { AdminAuditModel } from "@/models/admin-audit";
import { BusinessModel } from "@/models/business";
import { PlatformUserModel } from "@/models/platform-user";

/** The most rows one search answers; narrow the filters to see further back. */
export const AUDIT_LIMIT = 500;

export type AuditFilters = { admin?: string; action?: string; business?: string; from?: string; to?: string };

export type AuditRow = {
  id: string;
  at: string;
  admin: { id: string | null; name: string; email: string };
  action: string;
  kind: string | null;
  target: { businessId: string | null; businessName: string | null; type: string | null; id: string | null };
  before: unknown;
  after: unknown;
  reason: string;
  ip: string | null;
  userAgent: string | null;
};

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const idOrNull = (value: string | undefined, field: string) => {
  if (!value) return null;
  if (!Types.ObjectId.isValid(value) || String(new Types.ObjectId(value)) !== value)
    throw new HttpError(400, "invalid", "That isn't an id.", field);
  return new Types.ObjectId(value);
};
/** A day's bounds in Lagos (WAT, UTC+1, no daylight saving): the console's days are Nigeria's. */
const dayBound = (day: string | undefined, end: boolean, field: string) => {
  if (!day) return null;
  if (!DAY.test(day) || Number.isNaN(Date.parse(day)))
    throw new HttpError(400, "invalid", "Use a date like 2026-12-14.", field);
  return new Date(`${day}T${end ? "23:59:59.999" : "00:00:00.000"}+01:00`);
};

/**
 * The admin audit log, newest first, filtered by staff member, action, business and days (each
 * optional), up to AUDIT_LIMIT rows, with each business's name.
 */
export async function searchAudit(filters: AuditFilters): Promise<{ rows: AuditRow[]; limited: boolean }> {
  const query: Record<string, unknown> = {};
  const admin = idOrNull(filters.admin, "admin");
  const business = idOrNull(filters.business, "business");
  if (admin) query.adminId = admin;
  if (business) query["target.businessId"] = business;
  if (filters.action) {
    if (!(LOGGED_ACTIONS as readonly string[]).includes(filters.action))
      throw new HttpError(400, "invalid", "That isn't an action in the log.", "action");
    query.action = filters.action;
  }
  const from = dayBound(filters.from, false, "from");
  const to = dayBound(filters.to, true, "to");
  if (from || to) query.at = { ...(from && { $gte: from }), ...(to && { $lte: to }) };

  await connectDb();
  const docs = await AdminAuditModel.find(query)
    .sort({ at: -1, _id: -1 })
    .limit(AUDIT_LIMIT + 1)
    .lean();
  const limited = docs.length > AUDIT_LIMIT;
  const shown = docs.slice(0, AUDIT_LIMIT);
  const ids = [
    ...new Set(
      shown
        .map((d) => d.target?.businessId)
        .filter(Boolean)
        .map(String),
    ),
  ];
  const businesses = ids.length
    ? await BusinessModel.find({ _id: { $in: ids } }, { name: 1 })
        .setOptions({ withDeleted: true })
        .lean()
    : [];
  const names = new Map(businesses.map((b) => [String(b._id), b.name]));

  return {
    limited,
    rows: shown.map((d) => {
      const businessId = d.target?.businessId ? String(d.target.businessId) : null;
      return {
        id: String(d._id),
        at: d.at.toISOString(),
        admin: { id: d.adminId ? String(d.adminId) : null, name: d.adminName, email: d.adminEmail },
        action: d.action,
        kind: d.kind ?? null,
        target: {
          businessId,
          businessName: businessId ? (names.get(businessId) ?? null) : null,
          type: d.target?.type ?? null,
          id: d.target?.id ?? null,
        },
        before: d.before ?? null,
        after: d.after ?? null,
        reason: d.reason,
        ip: d.ip ?? null,
        userAgent: d.userAgent ?? null,
      };
    }),
  };
}

/** Everyone on the staff, past and present, for the log's filter. */
export async function staffChoices() {
  await connectDb();
  const staff = await PlatformUserModel.find({}, { name: 1, email: 1 }).sort({ name: 1 }).lean();
  return staff.map((s) => ({ id: String(s._id), name: s.name, email: s.email }));
}
