import "server-only";

import { Types } from "mongoose";

import { SLA_DEFAULTS, type Sla, slaOf, type SlaTargets } from "./sla";
import { messagesOf, type ThreadMessage } from "./support";
import { supportThread } from "./support-admin";
import { adminAction, REASON_MIN } from "@/lib/admin/audit";
import { currentAdmin } from "@/lib/admin/context";
import { type AdminRole, canAdmin } from "@/lib/admin/permissions";
import { HttpError } from "@/lib/auth/guard";
import { connectDb } from "@/lib/db";
import { PAGE_SIZE, type PageAsk, pagedOf, skipOf } from "@/lib/paging";
import { ALL_BUSINESSES, asPlatform } from "@/lib/tenancy/context";
import { BusinessModel } from "@/models/business";
import { PlatformSettingsModel } from "@/models/platform-settings";
import { PlatformUserModel } from "@/models/platform-user";
import { SubscriptionModel } from "@/models/subscription";
import { SupportMacroModel } from "@/models/support-macro";
import {
  SUPPORT_PRIORITIES,
  SUPPORT_TOPICS,
  type SupportPriority,
  SupportRequestModel,
  type SupportStatus,
  type SupportTopic,
} from "@/models/support-request";
import { UserModel } from "@/models/user";

/**
 * The console's Support inbox (the support redo), Front-like: queues with counts (unassigned,
 * mine, open, waiting on the business, resolved, all), each message's reply timer against the
 * targets set in Settings (./sla.ts), who's on it, its priority and tags, and what the person
 * wrote since each of the team last read it (unread). One message opens with the business beside
 * it. Saved replies (macros) the team manages fill in the blanks when used.
 */

const DAY = 86_400_000;

export const SUPPORT_QUEUES = ["unassigned", "mine", "open", "waiting", "resolved", "all"] as const;
export type SupportQueue = (typeof SUPPORT_QUEUES)[number];
/** Queues of what's Fowlex's to answer: worked in order of what's due first. */
const DUE_FIRST: SupportQueue[] = ["unassigned", "mine", "open"];

type Doc = {
  _id: Types.ObjectId;
  businessId: Types.ObjectId;
  number: string;
  businessName: string;
  name: string;
  email: string;
  role: string;
  plan: { key: string; name: string };
  topic: string;
  status: string;
  page: string;
  assignee: { id: Types.ObjectId; name: string } | null;
  messages: { _id: Types.ObjectId; from: string; byName: string; text: string; at: Date }[];
  notes: { _id?: Types.ObjectId; byName: string; text: string; at: Date }[];
  lastMessageAt: Date;
  createdAt: Date;
  priority?: string;
  tags?: string[];
  awaitingSince?: Date | null;
  firstResponseAt?: Date | null;
  seenBy?: { adminId: Types.ObjectId; at: Date }[];
};

export type DeskTicket = {
  id: string;
  number: string;
  businessId: string;
  businessName: string;
  name: string;
  topic: string;
  status: SupportStatus;
  priority: SupportPriority;
  tags: string[];
  assignee: { id: string; name: string } | null;
  preview: string;
  lastFrom: "person" | "staff";
  lastMessageAt: string;
  sla: Sla | null;
  /** When it became Fowlex's turn: the timer counts down from it on the page. */
  awaitingSince: string | null;
  /** The person wrote since this staff member last read it. */
  unread: boolean;
};

/** The reply targets in force: the console's, else the defaults. */
export async function slaTargets(): Promise<SlaTargets> {
  await connectDb();
  const saved = await PlatformSettingsModel.findOne({ key: "platform" }, { supportSla: 1 }).lean();
  const s = (saved?.supportSla ?? {}) as Partial<SlaTargets>;
  return Object.fromEntries(
    SUPPORT_PRIORITIES.map((p) => [p, typeof s[p] === "number" ? s[p] : SLA_DEFAULTS[p]]),
  ) as SlaTargets;
}

/** Saves the reply targets, in hours per priority (support.reply, a reason, audited). */
export async function saveSlaTargets(input: Record<string, unknown>) {
  const reason = typeof input.reason === "string" ? input.reason.trim() : "";
  if (reason.length < REASON_MIN)
    throw new HttpError(400, "reason_required", `Say why, in at least ${REASON_MIN} characters.`, "reason");
  const next = {} as SlaTargets;
  for (const p of SUPPORT_PRIORITIES) {
    const v = input[p];
    if (typeof v !== "number" || !Number.isFinite(v) || v < 0.25 || v > 720)
      throw new HttpError(400, "invalid", "Enter hours from 0.25 to 720.", p);
    next[p] = Math.round(v * 4) / 4;
  }
  if (!(next.urgent <= next.high && next.high <= next.normal && next.normal <= next.low))
    throw new HttpError(400, "invalid", "A higher priority needs an answer at least as soon as a lower one.", "urgent");
  const before = await slaTargets();
  await adminAction(
    { action: "support.reply", kind: "sla", target: { type: "platform_settings" }, reason, before, after: next },
    (session) =>
      PlatformSettingsModel.updateOne({ key: "platform" }, { $set: { supportSla: next } }, { upsert: true, session }),
  );
  return next;
}

function rowOf(r: Doc, me: string | null, targets: SlaTargets, now: Date): DeskTicket {
  const last = r.messages[r.messages.length - 1];
  const priority = (r.priority ?? "normal") as SupportPriority;
  const seen = r.seenBy?.find((s) => String(s.adminId) === me)?.at ?? null;
  const lastPerson = [...r.messages].reverse().find((m) => m.from === "person")?.at ?? null;
  return {
    id: String(r._id),
    number: r.number,
    businessId: String(r.businessId),
    businessName: r.businessName,
    name: r.name,
    topic: SUPPORT_TOPICS[r.topic as SupportTopic] ?? r.topic,
    status: r.status as SupportStatus,
    priority,
    tags: r.tags ?? [],
    assignee: r.assignee ? { id: String(r.assignee.id), name: r.assignee.name } : null,
    preview: last.text.slice(0, 160),
    lastFrom: last.from as DeskTicket["lastFrom"],
    lastMessageAt: r.lastMessageAt.toISOString(),
    sla: slaOf({ priority, awaitingSince: r.awaitingSince ?? null, status: r.status }, targets, now),
    awaitingSince: r.awaitingSince ? r.awaitingSince.toISOString() : null,
    unread: !!lastPerson && (!seen || lastPerson > seen),
  };
}

const LIST = {
  businessId: 1,
  number: 1,
  businessName: 1,
  name: 1,
  topic: 1,
  status: 1,
  priority: 1,
  tags: 1,
  assignee: 1,
  messages: { $slice: -12 },
  lastMessageAt: 1,
  awaitingSince: 1,
  seenBy: 1,
} as const;

function queueFilter(queue: SupportQueue, me: string | null): Record<string, unknown> {
  switch (queue) {
    case "unassigned":
      return { status: { $ne: "resolved" }, assignee: null };
    case "mine":
      // Nobody signed in has nothing of their own (a null id would match every unassigned one).
      return me ? { status: { $ne: "resolved" }, "assignee.id": new Types.ObjectId(me) } : { _id: null };
    case "open":
      return { status: "open" };
    case "waiting":
      return { status: "waiting" };
    case "resolved":
      return { status: "resolved" };
    default:
      return {};
  }
}

/**
 * One page of a queue, matching `q` (number, business, person, words), `priority` and `tag`; the
 * counts of every queue; and the strip: open, late, due within the hour, unassigned, resolved
 * today. Fowlex's own queues come in the order they're due; the rest newest first.
 */
export async function supportDesk(
  {
    queue = "open",
    q = "",
    priority = "",
    tag = "",
    page = 1,
    size = 50,
  }: { queue?: string; q?: string; priority?: string; tag?: string; page?: number; size?: number } = {},
  now = new Date(),
) {
  await connectDb();
  const me = currentAdmin()?.id ?? null;
  const chosen: SupportQueue = (SUPPORT_QUEUES as readonly string[]).includes(queue) ? (queue as SupportQueue) : "open";
  const pageSize = Math.min(100, Math.max(5, Math.floor(size) || 50));
  const at = Math.max(1, Math.floor(page) || 1);
  return asPlatform(async () => {
    const targets = await slaTargets();
    const narrow: Record<string, unknown> = {};
    const words = q.trim();
    if (words) {
      const like = new RegExp(words.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
      narrow.$or = [
        { number: like },
        { businessName: like },
        { name: like },
        { email: like },
        { "messages.text": like },
      ];
    }
    if ((SUPPORT_PRIORITIES as readonly string[]).includes(priority)) narrow.priority = priority;
    if (tag) narrow.tags = tag.toLowerCase();
    const filter = { ...queueFilter(chosen, me), ...narrow };
    const startOfDay = new Date(now.getTime() + 3_600_000);
    startOfDay.setUTCHours(0, 0, 0, 0);
    const lagosDay = new Date(startOfDay.getTime() - 3_600_000);

    const [counts, total, tags, openRows, resolvedToday] = await Promise.all([
      Promise.all(SUPPORT_QUEUES.map((k) => SupportRequestModel.countDocuments({ ...queueFilter(k, me), ...narrow }))),
      SupportRequestModel.countDocuments(filter),
      SupportRequestModel.distinct("tags"),
      SupportRequestModel.find({ status: "open" }, { priority: 1, awaitingSince: 1, status: 1 }).lean<Doc[]>(),
      SupportRequestModel.countDocuments({ status: "resolved", resolvedAt: { $gte: lagosDay } }),
    ]);
    let rows: DeskTicket[];
    if (DUE_FIRST.includes(chosen)) {
      // What's due first, then what's waiting on nobody's clock, newest first.
      const all = (await SupportRequestModel.find(filter, LIST).limit(2000).lean<Doc[]>()).map((r) =>
        rowOf(r, me, targets, now),
      );
      all.sort(
        (a, b) =>
          (a.sla ? Date.parse(a.sla.dueAt) : Infinity) - (b.sla ? Date.parse(b.sla.dueAt) : Infinity) ||
          b.lastMessageAt.localeCompare(a.lastMessageAt),
      );
      rows = all.slice((at - 1) * pageSize, at * pageSize);
    } else
      rows = (
        await SupportRequestModel.find(filter, LIST)
          .sort({ lastMessageAt: -1, _id: -1 })
          .skip((at - 1) * pageSize)
          .limit(pageSize)
          .lean<Doc[]>()
      ).map((r) => rowOf(r, me, targets, now));
    const timers = openRows.map((r) =>
      slaOf(
        {
          priority: (r.priority ?? "normal") as SupportPriority,
          awaitingSince: r.awaitingSince ?? null,
          status: r.status,
        },
        targets,
        now,
      ),
    );
    return {
      rows,
      page: at,
      size: pageSize,
      total,
      counts: Object.fromEntries(SUPPORT_QUEUES.map((k, i) => [k, counts[i]])) as Record<SupportQueue, number>,
      tags: (tags as string[]).filter(Boolean).sort(),
      targets,
      strip: {
        open: openRows.length,
        late: timers.filter((t) => t?.state === "breached").length,
        dueSoon: timers.filter((t) => t && t.state !== "breached" && t.minutesLeft <= 60).length,
        unassigned: counts[0],
        resolvedToday,
      },
    };
  });
}

/** Everything on one message's timeline, in order: the person, Fowlex's replies, and notes only staff see. */
export type TicketEvent =
  (ThreadMessage & { kind: "message" }) | { kind: "note"; id: string; byName: string; text: string; at: string };

/**
 * One message in full for the inbox: the conversation and the team's notes on one timeline, who's
 * on it, its timer, the business beside it (plan, subscription, its owner to look as, its other
 * messages), and who on the team can take it. Opening it marks it read for this staff member.
 */
export async function supportTicket(id: string, now = new Date()) {
  await connectDb();
  const thread = await supportThread(id);
  const me = currentAdmin()?.id ?? null;
  return asPlatform(async () => {
    const [doc, targets, business, subscription, owner, others, staff] = await Promise.all([
      SupportRequestModel.findOne({ _id: id }).setOptions(ALL_BUSINESSES).lean<Doc>(),
      slaTargets(),
      BusinessModel.findOne({ _id: thread.businessId }, { name: 1, status: 1, createdAt: 1 })
        .setOptions(ALL_BUSINESSES)
        .lean(),
      SubscriptionModel.findOne({ businessId: thread.businessId }, { status: 1, interval: 1, trialEndsAt: 1 })
        .setOptions(ALL_BUSINESSES)
        .lean(),
      UserModel.findOne({ businessId: thread.businessId, role: "owner" }, { name: 1, email: 1 })
        .setOptions(ALL_BUSINESSES)
        .sort({ createdAt: 1 })
        .lean(),
      SupportRequestModel.find(
        { businessId: thread.businessId, _id: { $ne: new Types.ObjectId(id) } },
        { number: 1, topic: 1, status: 1, lastMessageAt: 1 },
      )
        .setOptions(ALL_BUSINESSES)
        .sort({ lastMessageAt: -1 })
        .limit(5)
        .lean(),
      PlatformUserModel.find({ status: "active" }, { name: 1, role: 1 }).sort({ name: 1 }).lean(),
    ]);
    const d = doc!;
    if (me) {
      // Read now by this staff member: their earlier mark replaced.
      const adminId = new Types.ObjectId(me);
      await SupportRequestModel.updateOne({ _id: d._id }, { $pull: { seenBy: { adminId } } }).setOptions(
        ALL_BUSINESSES,
      );
      await SupportRequestModel.updateOne({ _id: d._id }, { $push: { seenBy: { adminId, at: now } } }).setOptions(
        ALL_BUSINESSES,
      );
    }
    const events: TicketEvent[] = [
      ...messagesOf(d).map((m) => ({ ...m, kind: "message" as const })),
      ...d.notes.map((n, i) => ({
        kind: "note" as const,
        id: n._id ? String(n._id) : `note-${i}`,
        byName: n.byName,
        text: n.text,
        at: new Date(n.at).toISOString(),
      })),
    ].sort((a, b) => a.at.localeCompare(b.at));
    const row = rowOf(d, me, targets, now);
    return {
      ...thread,
      priority: row.priority,
      tags: row.tags,
      sla: row.sla,
      firstResponseAt: d.firstResponseAt ? d.firstResponseAt.toISOString() : null,
      events,
      context: {
        business: business
          ? {
              id: String(business._id),
              name: business.name,
              status: business.status as string,
              joinedAt: business.createdAt ? new Date(business.createdAt).toISOString() : null,
            }
          : null,
        subscription: subscription
          ? { status: subscription.status as string, interval: subscription.interval as string }
          : null,
        owner: owner ? { name: owner.name, email: owner.email } : null,
        others: others.map((o) => ({
          id: String(o._id),
          number: o.number,
          topic: SUPPORT_TOPICS[o.topic as SupportTopic] ?? o.topic,
          status: o.status as SupportStatus,
          lastMessageAt: new Date(o.lastMessageAt).toISOString(),
        })),
      },
      team: staff
        .filter((s) => canAdmin(s.role as AdminRole, "support.reply"))
        .map((s) => ({ id: String(s._id), name: s.name, isYou: String(s._id) === me })),
    };
  });
}

// ——— Saved replies ———

export type Macro = { id: string; title: string; body: string; uses: number; updatedByName: string; updatedAt: string };

const macroOf = (m: {
  _id: unknown;
  title: string;
  body: string;
  uses?: number;
  updatedByName?: string;
  updatedAt?: Date;
}): Macro => ({
  id: String(m._id),
  title: m.title,
  body: m.body,
  uses: m.uses ?? 0,
  updatedByName: m.updatedByName ?? "",
  updatedAt: m.updatedAt ? new Date(m.updatedAt).toISOString() : "",
});

/** A page of the saved replies, the most used first, matching `q` (in the title), with the total. */
export async function listMacros({ q = "", ...ask }: Partial<PageAsk> & { q?: string } = {}) {
  await connectDb();
  const want = { page: ask.page ?? 1, size: ask.size ?? PAGE_SIZE };
  const words = q.trim();
  const filter = words ? { title: new RegExp(words.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i") } : {};
  const [rows, total] = await Promise.all([
    SupportMacroModel.find(filter).sort({ uses: -1, title: 1 }).skip(skipOf(want)).limit(want.size).lean(),
    SupportMacroModel.countDocuments(filter),
  ]);
  return pagedOf(rows.map(macroOf), total, want);
}

function macroInput(input: Record<string, unknown>) {
  const title = typeof input.title === "string" ? input.title.trim() : "";
  const body = typeof input.body === "string" ? input.body.trim() : "";
  if (!title || title.length > 80) throw new HttpError(400, "invalid", "Give it a short title.", "title");
  if (!body || body.length > 4000)
    throw new HttpError(400, "invalid", "Write the reply, under 4,000 characters.", "body");
  return { title, body };
}

const taken = (e: unknown) => {
  if ((e as { code?: number }).code === 11000)
    throw new HttpError(409, "taken", "A saved reply has that title already.", "title");
  throw e;
};

/** Adds a saved reply (support.reply, audited). */
export async function createMacro(input: Record<string, unknown>) {
  const values = macroInput(input);
  await connectDb();
  // adminAction below refuses anyone not signed in, so there is a staff member here.
  const admin = currentAdmin()!;
  return adminAction(
    { action: "support.reply", kind: "macro_create", target: { type: "support_macro" }, after: values },
    async (session) => {
      const [m] = await SupportMacroModel.create(
        [{ ...values, createdByName: admin.name, updatedByName: admin.name }],
        { session },
      ).catch(taken);
      return macroOf(m.toObject());
    },
  );
}

async function macroOrNotFound(id: string) {
  await connectDb();
  const m = Types.ObjectId.isValid(id) ? await SupportMacroModel.findById(id).lean() : null;
  if (!m) throw new HttpError(404, "not_found", "That saved reply isn't here.");
  return m;
}

/** Changes a saved reply (support.reply, audited with what it was). */
export async function updateMacro(id: string, input: Record<string, unknown>) {
  const before = await macroOrNotFound(id);
  const values = macroInput(input);
  const admin = currentAdmin()!;
  return adminAction(
    {
      action: "support.reply",
      kind: "macro_update",
      target: { type: "support_macro", id },
      before: { title: before.title, body: before.body },
      after: values,
    },
    async (session) =>
      macroOf(
        (await SupportMacroModel.findOneAndUpdate(
          { _id: id },
          { $set: { ...values, updatedByName: admin.name } },
          { session, returnDocument: "after" },
        )
          .lean()
          .catch(taken))!,
      ),
  );
}

/** Removes a saved reply (support.reply, audited with what it said). */
export async function deleteMacro(id: string) {
  const before = await macroOrNotFound(id);
  await adminAction(
    {
      action: "support.reply",
      kind: "macro_delete",
      target: { type: "support_macro", id },
      before: { title: before.title, body: before.body },
    },
    (session) => SupportMacroModel.deleteOne({ _id: id }, { session }),
  );
}

/**
 * A saved reply filled in for one message: {{name}} (the person's first name), {{business}},
 * {{number}} and {{agent}} (who's writing). Counted as used.
 */
export async function useMacro(id: string, ticketId: string) {
  const m = await macroOrNotFound(id);
  const t = await supportThread(ticketId);
  const admin = currentAdmin();
  await SupportMacroModel.updateOne({ _id: m._id }, { $inc: { uses: 1 } });
  const fill: Record<string, string> = {
    name: t.name.split(/\s+/)[0] || "there",
    business: t.businessName,
    number: t.number,
    agent: admin?.name ?? "Fowlex",
  };
  return { text: m.body.replace(/\{\{\s*(\w+)\s*\}\}/g, (all, k: string) => fill[k] ?? all) };
}

/** Days the person has waited, rounded: for the inbox's words ("3 days"). */
export const daysSince = (iso: string, now = new Date()) => Math.floor((now.getTime() - Date.parse(iso)) / DAY);
