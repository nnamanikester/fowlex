import "server-only";

import { Types } from "mongoose";

import { RISKY } from "./audit";
import { ADMIN_EVENTS, LOGGED_ACTIONS } from "./labels";
import { HttpError } from "@/lib/auth/guard";
import { connectDb } from "@/lib/db";
import { ALL_BUSINESSES } from "@/lib/tenancy/context";
import { AdminAuditModel } from "@/models/admin-audit";
import { AuditLogModel } from "@/models/audit-log";
import { BusinessModel } from "@/models/business";
import { PlatformUserModel } from "@/models/platform-user";

/** Rows a page holds unless asked otherwise, and the most it may. */
export const AUDIT_PAGE = 50;
export const AUDIT_PAGE_MAX = 200;

/** The log's views: everything, changes made, sign-ins and the like, and the risky changes. */
export const AUDIT_VIEWS = ["all", "changes", "sign_ins", "risky"] as const;
export type AuditView = (typeof AUDIT_VIEWS)[number];

const VIEW_QUERIES: Record<AuditView, Record<string, unknown>> = {
  all: {},
  changes: { action: { $nin: [...ADMIN_EVENTS] } },
  sign_ins: { action: { $in: [...ADMIN_EVENTS] } },
  risky: {
    $or: RISKY.map((r) => {
      const [action, kind] = r.split(":");
      return kind ? { action, kind } : { action };
    }),
  },
};

export type AuditFilters = {
  view?: string;
  /** A staff member's id. */
  admin?: string;
  action?: string;
  business?: string;
  /** A record: its type, and (optionally) its id. */
  type?: string;
  record?: string;
  /** Every row one request wrote. */
  request?: string;
  /** Words to find in the name, email, reason, kind, record or address. */
  q?: string;
  from?: string;
  to?: string;
  /** Where the page starts (the last page's `next`); else `page` counts from 1. */
  cursor?: string;
  page?: number;
  size?: number;
};

export type AuditRow = {
  id: string;
  at: string;
  admin: { id: string | null; name: string; email: string };
  action: string;
  kind: string | null;
  target: { businessId: string | null; businessName: string | null; type: string | null; id: string | null };
  /** Whether it kept values before or after: the panel shows them. */
  changed: boolean;
  reason: string;
  ip: string | null;
  userAgent: string | null;
  requestId: string | null;
};

export type AuditDetail = AuditRow & {
  before: unknown;
  after: unknown;
  /** Other rows the same request wrote. */
  sameRequest: number;
  /** What the same request changed in the business's own records (its activity log). */
  records: { id: string; model: string; label: string; action: string; fields: string[]; at: string }[];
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
const escape = (words: string) => words.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** A cursor: the last row's time and id, so the next page starts just after it however rows arrive. */
const cursorOf = (at: Date, id: Types.ObjectId) => Buffer.from(`${at.getTime()}.${String(id)}`).toString("base64url");
function readCursor(cursor: string) {
  const [ms, id] = Buffer.from(cursor, "base64url").toString().split(".");
  const at = new Date(Number(ms));
  if (!id || Number.isNaN(at.getTime()) || !Types.ObjectId.isValid(id))
    throw new HttpError(400, "invalid", "That page has gone: start again.", "cursor");
  return { at, id: new Types.ObjectId(id) };
}

/** The filters as a query (400 on the first that can't be right). */
function queryOf(filters: AuditFilters) {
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
  if (filters.type) query["target.type"] = filters.type.slice(0, 60);
  if (filters.record) query["target.id"] = filters.record.slice(0, 100);
  if (filters.request) query.requestId = filters.request.slice(0, 100);
  const from = dayBound(filters.from, false, "from");
  const to = dayBound(filters.to, true, "to");
  if (from || to) query.at = { ...(from && { $gte: from }), ...(to && { $lte: to }) };
  const words = filters.q?.trim().slice(0, 100);
  if (words) {
    const like = { $regex: escape(words), $options: "i" };
    query.$or = ["adminName", "adminEmail", "reason", "kind", "target.type", "target.id", "ip", "requestId"].map(
      (field) => ({ [field]: like }),
    );
  }
  return query;
}

type Doc = {
  _id: Types.ObjectId;
  at: Date;
  adminId?: Types.ObjectId | null;
  adminName: string;
  adminEmail: string;
  action: string;
  kind?: string | null;
  target?: { businessId?: Types.ObjectId | null; type?: string | null; id?: string | null } | null;
  before?: unknown;
  after?: unknown;
  reason: string;
  ip?: string | null;
  userAgent?: string | null;
  requestId?: string | null;
};

async function businessNames(docs: Doc[]) {
  const ids = [
    ...new Set(
      docs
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
  return new Map(businesses.map((b) => [String(b._id), b.name]));
}

const rowOf = (d: Doc, names: Map<string, string>): AuditRow => {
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
    changed: (d.before ?? null) !== null || (d.after ?? null) !== null,
    reason: d.reason,
    ip: d.ip ?? null,
    userAgent: d.userAgent ?? null,
    requestId: d.requestId ?? null,
  };
};

/**
 * The admin audit log, newest first, filtered (each optional) and a page at a time: from a
 * cursor (the last page's `next`, steady while new rows arrive) or a page number, with the total
 * the filters match.
 */
export async function searchAudit(filters: AuditFilters): Promise<{
  rows: AuditRow[];
  total: number;
  size: number;
  page: number;
  next: string | null;
  counts: Record<AuditView, number>;
}> {
  const filtered = queryOf(filters);
  const view: AuditView = (AUDIT_VIEWS as readonly string[]).includes(filters.view ?? "")
    ? (filters.view as AuditView)
    : "all";
  const within = (v: AuditView) => (v === "all" ? filtered : { $and: [filtered, VIEW_QUERIES[v]] });
  const query = within(view);
  const size = Math.min(AUDIT_PAGE_MAX, Math.max(1, Math.floor(filters.size ?? AUDIT_PAGE) || AUDIT_PAGE));
  const page = Math.max(1, Math.floor(filters.page ?? 1) || 1);
  const after = filters.cursor ? readCursor(filters.cursor) : null;
  const paged = after
    ? { $and: [query, { $or: [{ at: { $lt: after.at } }, { at: after.at, _id: { $lt: after.id } }] }] }
    : query;

  await connectDb();
  const [docs, total, ...counts] = await Promise.all([
    AdminAuditModel.find(paged, { before: 0, after: 0 })
      .sort({ at: -1, _id: -1 })
      .skip(after ? 0 : (page - 1) * size)
      .limit(size + 1)
      .lean<Doc[]>(),
    AdminAuditModel.countDocuments(query),
    ...AUDIT_VIEWS.map((v) => AdminAuditModel.countDocuments(within(v))),
  ]);
  const shown = docs.slice(0, size);
  const last = shown.at(-1);
  // `before`/`after` aren't read for the list: whether a row has them is asked separately, cheaply.
  const withValues = new Set(
    shown.length
      ? (
          await AdminAuditModel.find(
            { _id: { $in: shown.map((d) => d._id) }, $or: [{ before: { $ne: null } }, { after: { $ne: null } }] },
            { _id: 1 },
          ).lean()
        ).map((d) => String(d._id))
      : [],
  );
  const names = await businessNames(shown);
  return {
    rows: shown.map((d) => ({ ...rowOf(d, names), changed: withValues.has(String(d._id)) })),
    total,
    size,
    page,
    next: docs.length > size && last ? cursorOf(last.at, last._id) : null,
    counts: Object.fromEntries(AUDIT_VIEWS.map((v, i) => [v, counts[i]])) as Record<AuditView, number>,
  };
}

/** One row in full for its panel: the values before and after, and what else its request did. */
export async function auditDetail(id: string): Promise<AuditDetail> {
  await connectDb();
  const d = Types.ObjectId.isValid(id) ? await AdminAuditModel.findById(id).lean<Doc>() : null;
  if (!d) throw new HttpError(404, "not_found", "That row isn't in the log.");
  const [names, sameRequest, records] = await Promise.all([
    businessNames([d]),
    d.requestId ? AdminAuditModel.countDocuments({ requestId: d.requestId, _id: { $ne: d._id } }) : 0,
    d.requestId
      ? AuditLogModel.find({ opId: d.requestId }, { model: 1, label: 1, action: 1, changes: 1, createdAt: 1 })
          .setOptions(ALL_BUSINESSES)
          .sort({ createdAt: 1 })
          .limit(50)
          .lean()
      : [],
  ]);
  return {
    ...rowOf(d, names),
    before: d.before ?? null,
    after: d.after ?? null,
    sameRequest,
    records: records.map((r) => ({
      id: String(r._id),
      model: r.model,
      label: r.label ?? "",
      action: r.action,
      fields: (r.changes ?? []).map((c) => c.field),
      at: r.createdAt.toISOString(),
    })),
  };
}

/** Everyone on the staff, past and present, for the log's filter. */
export async function staffChoices() {
  await connectDb();
  const staff = await PlatformUserModel.find({}, { name: 1, email: 1 }).sort({ name: 1 }).lean();
  return staff.map((s) => ({ id: String(s._id), name: s.name, email: s.email }));
}
