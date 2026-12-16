import "server-only";

import { Types } from "mongoose";

import { hrefOf, QUIET_MODELS, resourceOf } from "./resources";
import { fieldName, fieldValue } from "@/lib/audit/format";
import { eventLabel, WARNING_EVENTS } from "@/lib/audit/labels";
import type { CurrentUser } from "@/lib/auth/current-user";
import { connectDb } from "@/lib/db";
import { type AuditLog, AuditLogModel } from "@/models/audit-log";
import { UserModel } from "@/models/user";

/** One field that changed, ready to read: "Amount: ₦15,000.00 → ₦18,000.00". */
export type ActivityChange = { field: string; before: string; after: string };

/** One record an action touched. */
export type ActivityEntry = {
  model: string;
  noun: string;
  label: string;
  action: string;
  event: string | null;
  href: string | null;
  changes: ActivityChange[];
};

/**
 * One thing someone did, however many records it touched: "Ada added expense EXP-2026-0012". It
 * opens the record it was about (the most telling one: the expense, not its stock line).
 */
export type Activity = {
  id: string;
  at: string;
  actor: { name: string; origin: string; you: boolean };
  /** What happened, after the actor's name: "added expense EXP-2026-0012". */
  summary: string;
  href: string | null;
  tone: "neutral" | "warning";
  unread: boolean;
  entries: ActivityEntry[];
};

export type ActivityPage = { items: Activity[]; next: string | null };

type Row = AuditLog & { _id: Types.ObjectId; createdAt: Date };

const VERBS: Record<string, string> = { create: "added", update: "changed", delete: "deleted", restore: "restored" };
const HEX = /^[a-f\d]{24}$/i;

/** A value as it reads in a notification: ids and nested data say "changed" rather than show code. */
function readable(field: string, value: unknown) {
  if (typeof value === "string" && HEX.test(value)) return "another record";
  if (value !== null && typeof value === "object") return Array.isArray(value) ? `${value.length} listed` : "set";
  return fieldValue(field, value);
}

function entryOf(r: Row): ActivityEntry {
  const resource = resourceOf(r.model);
  const refs = (r.refs ?? {}) as Record<string, string>;
  return {
    model: r.model,
    noun: resource.noun,
    label: r.label ?? "",
    action: r.action,
    event: r.event ?? null,
    href: hrefOf(r.model, { docId: String(r.docId), refs, action: r.action }),
    changes:
      r.action === "update"
        ? (r.changes ?? []).map((c) => ({
            field: fieldName(c.field),
            before: readable(c.field, c.before),
            after: readable(c.field, c.after),
          }))
        : [],
  };
}

/** "added expense EXP-2026-0012", "added 3 expenses", "signed in", "tried a wrong password for Ada Owner". */
function summarise(rows: Row[]): { summary: string; lead: Row; tone: Activity["tone"] } {
  const event = rows.find((r) => r.action === "event");
  if (event) {
    const who = (event.label ?? "").replace(/ \(.*\)$/, "");
    const warning = WARNING_EVENTS.includes(event.event ?? "");
    const summary =
      event.event === "sign_in_failed"
        ? `tried a wrong password for ${who}`
        : event.event === "sign_in_locked"
          ? `paused sign-in for ${who} after too many wrong passwords`
          : event.event === "password_reset_requested"
            ? `asked for a password reset link for ${who}`
            : eventLabel(event.event).toLowerCase();
    return { summary, lead: event, tone: warning ? "warning" : "neutral" };
  }
  // The most telling record names it: the expense, not its stock line.
  const lead = [...rows].sort((a, b) => resourceOf(b.model).weight - resourceOf(a.model).weight)[0];
  const same = rows.filter((r) => r.model === lead.model && r.action === lead.action);
  const resource = resourceOf(lead.model);
  const verb = VERBS[lead.action] ?? lead.action;
  const what =
    same.length > 1
      ? `${same.length.toLocaleString("en-NG")} ${resource.plural}`
      : `${resource.noun}${lead.label ? ` ${lead.label}` : ""}`;
  const rest = rows.length - same.length;
  return {
    summary: `${verb} ${what}${rest > 0 ? `, and ${rest === 1 ? "1 more change" : `${rest} more changes`}` : ""}`,
    lead,
    tone: lead.action === "delete" ? "warning" : "neutral",
  };
}

const visible = { model: { $nin: QUIET_MODELS } };

/** Notifications start from when someone first looks: their whole history isn't "new". */
async function seenAt(actor: CurrentUser) {
  const user = await UserModel.findById(actor.id, { activitySeenAt: 1 }).lean();
  if (user?.activitySeenAt) return user.activitySeenAt;
  const now = new Date();
  // Fowlex's support looking (a visit) reads without leaving a mark: the person's own first look starts it.
  if (!actor.visit) await UserModel.updateOne({ _id: actor.id }, { $set: { activitySeenAt: now } });
  return now;
}

/** The farm's own rows and the whole business's (its customers, invoices, staff…), not another farm's. */
const ownRows = (actor: CurrentUser) => ({ businessId: actor.businessId, farmId: { $in: [actor.farmId, null] } });

const isOthers = (r: Pick<Row, "actorId">, actor: CurrentUser) => String(r.actorId ?? "") !== actor.id;

/**
 * Everything done on the farm, newest first, one item per action, `limit` at a time: before
 * `before` (an ISO time from the last page's `next`). Each opens the record it was about.
 */
export async function listActivity(
  actor: CurrentUser,
  { before, limit = 20 }: { before?: string | null; limit?: number } = {},
): Promise<ActivityPage> {
  await connectDb();
  const seen = await seenAt(actor);
  const take = Math.min(Math.max(1, limit), 50);
  const until = before && !Number.isNaN(Date.parse(before)) ? new Date(before) : null;
  // Enough rows to fill a page of actions; each action's other rows are fetched after.
  const recent = (await AuditLogModel.find({
    ...ownRows(actor),
    ...visible,
    ...(until && { createdAt: { $lt: until } }),
  })
    .sort({ createdAt: -1, _id: -1 })
    .limit(take * 8)
    .lean()) as Row[];
  const order: string[] = [];
  for (const r of recent) {
    const op = r.opId ?? String(r._id);
    if (!order.includes(op)) order.push(op);
    if (order.length === take) break;
  }
  // Rows from before actions had ids stand alone; the rest bring every row of their action.
  const opIds = order.filter((op) => recent.some((r) => r.opId === op));
  const whole = opIds.length
    ? ((await AuditLogModel.find({ ...ownRows(actor), ...visible, opId: { $in: opIds } }).lean()) as Row[])
    : [];
  const byOp = new Map<string, Map<string, Row>>();
  for (const r of [...whole, ...recent]) {
    const op = r.opId ?? String(r._id);
    if (!order.includes(op)) continue;
    if (!byOp.has(op)) byOp.set(op, new Map());
    byOp.get(op)!.set(String(r._id), r);
  }
  const rowsOf = (op: string) => [...(byOp.get(op)?.values() ?? [])];

  const items = order
    .map(rowsOf)
    .filter((rows) => rows.length > 0)
    .map((rows) => {
      rows.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || String(a._id).localeCompare(String(b._id)));
      const newest = rows[rows.length - 1];
      const { summary, lead, tone } = summarise(rows);
      return {
        id: rows[0].opId ?? String(rows[0]._id),
        at: newest.createdAt.toISOString(),
        actor: {
          name: lead.actorName ?? "System",
          origin: lead.origin ?? (lead.actorId ? "person" : "system"),
          you: String(lead.actorId ?? "") === actor.id,
        },
        summary,
        href: entryOf(lead).href,
        tone,
        unread: newest.createdAt > seen && isOthers(lead, actor),
        entries: rows.map(entryOf),
      } satisfies Activity;
    });
  // The next page starts before the oldest row shown, so no action is shown twice.
  const oldest = items.length
    ? Math.min(...items.flatMap((i) => rowsOf(i.id).map((r) => r.createdAt.getTime())))
    : null;
  return { items, next: items.length === take && oldest !== null ? new Date(oldest).toISOString() : null };
}

/** How many actions by others are new since they last looked (99 at most: "99+"). */
export async function unreadCount(actor: CurrentUser): Promise<number> {
  await connectDb();
  const seen = await seenAt(actor);
  const [result] = await AuditLogModel.aggregate<{ n: number }>([
    {
      $match: {
        businessId: new Types.ObjectId(actor.businessId),
        farmId: { $in: [new Types.ObjectId(actor.farmId), null] },
        createdAt: { $gt: seen },
        actorId: { $ne: new Types.ObjectId(actor.id) },
        ...visible,
      },
    },
    { $group: { _id: { $ifNull: ["$opId", "$_id"] } } },
    { $limit: 100 },
    { $count: "n" },
  ]);
  return Math.min(result?.n ?? 0, 99);
}

/** They've looked: everything up to now is no longer new. */
export async function markSeen(actor: CurrentUser, at = new Date()) {
  await connectDb();
  await UserModel.updateOne({ _id: actor.id }, { $set: { activitySeenAt: at } });
}
