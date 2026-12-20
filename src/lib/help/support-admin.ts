import "server-only";

import { Types } from "mongoose";

import { MESSAGE_MAX, messagesOf, type ThreadMessage } from "./support";
import { adminAction } from "@/lib/admin/audit";
import { currentAdmin } from "@/lib/admin/context";
import { HttpError } from "@/lib/auth/guard";
import { type AdminRole, canAdmin } from "@/lib/admin/permissions";
import { ROLE_LABELS, type Role } from "@/lib/auth/permissions";
import { connectDb } from "@/lib/db";
import { appOrigin, sendFowlexTemplate } from "@/lib/emails/send";
import { supportReplied } from "@/lib/emails/templates";
import { readUpload } from "@/lib/uploads";
import { PlatformUserModel } from "@/models/platform-user";
import {
  SUPPORT_PRIORITIES,
  SUPPORT_STATUSES,
  SUPPORT_TOPICS,
  type SupportStatus,
  type SupportTopic,
  SupportRequestModel,
} from "@/models/support-request";

/** A message in the console's Support inbox. */
export type InboxRow = {
  id: string;
  number: string;
  businessId: string;
  businessName: string;
  name: string;
  email: string;
  role: string;
  plan: string;
  topic: string;
  status: SupportStatus;
  page: string;
  assignee: string;
  /** The last message, short, and who wrote it. */
  preview: string;
  lastFrom: "person" | "staff";
  lastMessageAt: string;
  createdAt: string;
};

/** One conversation, in full, for staff. */
export type InboxThread = InboxRow & {
  messages: ThreadMessage[];
  notes: { byName: string; text: string; at: string }[];
  screenshot: { url: string; name: string } | null;
  appVersion: string;
  userAgent: string;
  assigneeId: string | null;
};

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
  notes: { byName: string; text: string; at: Date }[];
  screenshot: { id: string; name: string } | null;
  appVersion: string;
  userAgent: string;
  lastMessageAt: Date;
  createdAt: Date;
  priority?: string;
  tags?: string[];
  firstResponseAt?: Date | null;
  awaitingSince?: Date | null;
  seenBy?: { adminId: Types.ObjectId; at: Date }[];
};

const rowOf = (r: Doc): InboxRow => {
  const last = r.messages[r.messages.length - 1];
  return {
    id: String(r._id),
    number: r.number,
    businessId: String(r.businessId),
    businessName: r.businessName,
    name: r.name,
    email: r.email,
    role: ROLE_LABELS[r.role as Role] ?? r.role,
    plan: r.plan.name,
    topic: SUPPORT_TOPICS[r.topic as SupportTopic],
    status: r.status as SupportStatus,
    page: r.page,
    assignee: r.assignee?.name ?? "",
    preview: last.text.slice(0, 160),
    lastFrom: last.from as InboxRow["lastFrom"],
    lastMessageAt: r.lastMessageAt.toISOString(),
    createdAt: r.createdAt.toISOString(),
  };
};

const threadOf = (r: Doc): InboxThread => ({
  ...rowOf(r),
  messages: messagesOf(r),
  notes: r.notes.map((n) => ({ byName: n.byName, text: n.text, at: n.at.toISOString() })),
  screenshot: r.screenshot ? { url: `/api/support/${String(r._id)}/screenshot`, name: r.screenshot.name } : null,
  appVersion: r.appVersion,
  userAgent: r.userAgent,
  assigneeId: r.assignee ? String(r.assignee.id) : null,
});

async function find(id: string) {
  if (!Types.ObjectId.isValid(id)) throw new HttpError(404, "not_found", "That message isn't here.");
  await connectDb();
  const doc = await SupportRequestModel.findOne({ _id: new Types.ObjectId(id) }).lean<Doc>();
  if (!doc) throw new HttpError(404, "not_found", "That message isn't here.");
  return doc;
}

export const supportThread = async (id: string) => threadOf(await find(id));

/** The person's screenshot, from the business's uploads. */
export async function supportScreenshot(id: string) {
  const doc = await find(id);
  const file = doc.screenshot ? await readUpload(String(doc.businessId), doc.screenshot.id) : null;
  if (!file) throw new HttpError(404, "not_found", "That screenshot isn't here.");
  return file;
}

const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");

/**
 * Answers a message (support.reply): the reply is kept in the conversation and emailed to the
 * person from Fowlex. It then waits for them, unless staff mark it resolved with the reply.
 * Audited, with the business.
 */
export async function replyToSupport(id: string, input: Record<string, unknown>) {
  const reply = text(input.text);
  if (!reply) throw new HttpError(400, "invalid", "Write the reply.", "text");
  if (reply.length > MESSAGE_MAX) throw new HttpError(400, "invalid", "Keep the reply under 4,000 characters.", "text");
  const status: SupportStatus = input.resolve === true ? "resolved" : "waiting";
  const before = await find(id);
  const admin = currentAdmin()!;
  const at = new Date();
  const updated = await adminAction(
    {
      action: "support.reply",
      kind: "reply",
      target: { businessId: before.businessId, type: "support_request", id },
      before: { status: before.status },
      after: { status, reply },
    },
    async (session) =>
      SupportRequestModel.findOneAndUpdate(
        { _id: before._id },
        {
          $push: { messages: { from: "staff", byName: admin.name, text: reply, at } },
          $set: {
            status,
            lastMessageAt: at,
            resolvedAt: status === "resolved" ? at : null,
            // Answered: the person's turn, so the reply timer stops; the first answer is kept.
            awaitingSince: null,
            ...(!before.firstResponseAt && { firstResponseAt: at }),
            // Whoever answers is on it, unless someone already is.
            ...(!before.assignee && { assignee: { id: new Types.ObjectId(admin.id), name: admin.name } }),
          },
        },
        { session, returnDocument: "after" },
      ).lean<Doc>(),
  );
  // Sent after it's kept: a failed email never loses the reply (the person sees it in the app).
  await sendFowlexTemplate(
    before.email,
    supportReplied({
      name: before.name,
      number: before.number,
      by: admin.name,
      reply,
      link: `${appOrigin()}/help/messages`,
    }),
  ).catch((error) => console.error(error));
  return threadOf(updated!);
}

/**
 * Staff's other changes to a message (support.reply), each audited: its status, who's on it
 * (`assign: "me"` or `null`), or a note only staff see.
 */
export async function updateSupport(id: string, input: Record<string, unknown>) {
  const before = await find(id);
  const admin = currentAdmin()!;
  const set: Record<string, unknown> = {};
  const push: Record<string, unknown> = {};
  const kinds: string[] = [];
  if (input.status !== undefined) {
    if (!(SUPPORT_STATUSES as readonly unknown[]).includes(input.status))
      throw new HttpError(400, "invalid", "Choose open, waiting or resolved.", "status");
    set.status = input.status;
    set.resolvedAt = input.status === "resolved" ? new Date() : null;
    // Opened again: Fowlex's turn from now; otherwise the timer stops.
    set.awaitingSince = input.status === "open" ? (before.status === "open" ? before.awaitingSince : new Date()) : null;
    kinds.push("status");
  }
  if (input.assign !== undefined) {
    if (input.assign === "me" || input.assign === null)
      set.assignee = input.assign === "me" ? { id: new Types.ObjectId(admin.id), name: admin.name } : null;
    else if (typeof input.assign === "string" && Types.ObjectId.isValid(input.assign)) {
      const to = await PlatformUserModel.findOne({ _id: input.assign, status: "active" }, { name: 1, role: 1 }).lean();
      if (!to || !canAdmin(to.role as AdminRole, "support.reply"))
        throw new HttpError(400, "invalid", "Choose someone on the team who answers support.", "assign");
      set.assignee = { id: to._id, name: to.name };
    } else throw new HttpError(400, "invalid", "Choose who's on it.", "assign");
    kinds.push("assign");
  }
  if (input.priority !== undefined) {
    if (!(SUPPORT_PRIORITIES as readonly unknown[]).includes(input.priority))
      throw new HttpError(400, "invalid", "Choose urgent, high, normal or low.", "priority");
    set.priority = input.priority;
    kinds.push("priority");
  }
  if (input.tags !== undefined) {
    if (!Array.isArray(input.tags)) throw new HttpError(400, "invalid", "Give the tags as a list.", "tags");
    const tags = [
      ...new Set(
        input.tags
          .filter((t): t is string => typeof t === "string")
          .map((t) => t.trim().toLowerCase().replace(/\s+/g, "-"))
          .filter(Boolean),
      ),
    ];
    if (tags.length > 10 || tags.some((t) => t.length > 30 || !/^[a-z0-9-]+$/.test(t)))
      throw new HttpError(
        400,
        "invalid",
        "Up to 10 tags, each a short word or two (letters, numbers, dashes).",
        "tags",
      );
    set.tags = tags;
    kinds.push("tags");
  }
  if (input.note !== undefined) {
    const note = text(input.note);
    if (!note || note.length > 2000)
      throw new HttpError(400, "invalid", "Write the note, under 2,000 characters.", "note");
    push.notes = { byName: admin.name, text: note, at: new Date() };
    kinds.push("note");
  }
  if (!kinds.length) throw new HttpError(400, "invalid", "Nothing to change.");
  const updated = await adminAction(
    {
      action: "support.reply",
      kind: kinds.join("+"),
      target: { businessId: before.businessId, type: "support_request", id },
      before: {
        status: before.status,
        assignee: before.assignee?.name ?? null,
        priority: before.priority ?? "normal",
        tags: before.tags ?? [],
      },
      after: { ...set, ...(push.notes ? { note: true } : {}) },
    },
    async (session) =>
      SupportRequestModel.findOneAndUpdate(
        { _id: before._id },
        { $set: set, ...(push.notes ? { $push: push } : {}) },
        { session, returnDocument: "after" },
      ).lean<Doc>(),
  );
  return threadOf(updated!);
}
