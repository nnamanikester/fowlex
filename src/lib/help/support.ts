import "server-only";

import { Types } from "mongoose";

import type { SupportContacts } from "./contact-links";
import { adminAction, REASON_MIN } from "@/lib/admin/audit";
import type { CurrentUser } from "@/lib/auth/current-user";
import { HttpError } from "@/lib/auth/guard";
import { ROLE_LABELS } from "@/lib/auth/permissions";
import { connectDb } from "@/lib/db";
import { appOrigin, sendFowlexTemplate } from "@/lib/emails/send";
import { type PageAsk, type Paged, pagedOf, skipOf } from "@/lib/paging";
import { supportArrived, supportReceived } from "@/lib/emails/templates";
import { BusinessModel } from "@/models/business";
import { nextPlatformSequence } from "@/models/counter";
import { PlanModel } from "@/models/plan";
import { PlatformSettingsModel } from "@/models/platform-settings";
import {
  SUPPORT_TOPIC_KEYS,
  SUPPORT_TOPICS,
  type SupportStatus,
  type SupportTopic,
  SupportRequestModel,
} from "@/models/support-request";
import { requestIdOf, sentBefore } from "@/lib/offline/once";

/** How many messages one person may send in an hour: plenty to ask, too few to flood the inbox. */
export const SUPPORT_PER_HOUR = 5;
export const MESSAGE_MIN = 10;
export const MESSAGE_MAX = 4000;

/** One message of a conversation, either way. */
export type ThreadMessage = { id: string; from: "person" | "staff"; byName: string; text: string; at: string };

/** A conversation as the person who started it sees it (Help → Your messages). */
export type MyThread = {
  id: string;
  number: string;
  topic: SupportTopic;
  topicLabel: string;
  status: SupportStatus;
  page: string;
  createdAt: string;
  messages: ThreadMessage[];
  /** Fowlex's replies not yet read here. */
  unread: number;
};

type Stored = {
  _id: Types.ObjectId;
  number: string;
  topic: string;
  status: string;
  page: string;
  createdAt: Date;
  messages: { _id: Types.ObjectId; from: string; byName: string; text: string; at: Date }[];
  personSeenAt?: Date | null;
};

export const messagesOf = (r: Pick<Stored, "messages">): ThreadMessage[] =>
  r.messages.map((m) => ({
    id: String(m._id),
    from: m.from as ThreadMessage["from"],
    byName: m.byName,
    text: m.text,
    at: m.at.toISOString(),
  }));

const myThread = (r: Stored): MyThread => ({
  id: String(r._id),
  number: r.number,
  topic: r.topic as SupportTopic,
  topicLabel: SUPPORT_TOPICS[r.topic as SupportTopic],
  status: r.status as SupportStatus,
  page: r.page,
  createdAt: r.createdAt.toISOString(),
  messages: messagesOf(r),
  unread: unreadOf(r),
});

/** Fowlex's replies the person hasn't read in the app yet. */
const unreadOf = (r: Pick<Stored, "messages" | "personSeenAt">) =>
  r.messages.filter((m) => m.from === "staff" && (!r.personSeenAt || m.at > r.personSeenAt)).length;

/** The console's address, where staff answer (the app's, on its admin host). */
export const consoleOrigin = () => process.env.ADMIN_URL || appOrigin().replace(/:\/\/(app\.)?/, "://admin.");

/** The deploy's commit, when the platform says (Vercel does), short. */
export const appVersion = () => (process.env.VERCEL_GIT_COMMIT_SHA || "").slice(0, 7);

/** Fowlex's support WhatsApp and email, as set in the console; empty when not set. */
export async function supportContacts(): Promise<SupportContacts> {
  await connectDb();
  const saved = await PlatformSettingsModel.findOne(
    { key: "platform" },
    { supportWhatsapp: 1, supportEmail: 1 },
  ).lean();
  return { whatsapp: saved?.supportWhatsapp || "", email: saved?.supportEmail || "" };
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");

/** Saves Fowlex's support contacts from the console (support.reply), with a reason, audited with what they were. */
export async function saveSupportContacts(input: Record<string, unknown>): Promise<SupportContacts> {
  const reason = text(input.reason);
  if (reason.length < REASON_MIN)
    throw new HttpError(400, "reason_required", `Say why, in at least ${REASON_MIN} characters.`, "reason");
  const whatsapp = text(input.whatsapp).replace(/[\s()-]/g, "");
  if (whatsapp && !/^\+?\d{8,15}$/.test(whatsapp))
    throw new HttpError(
      400,
      "invalid",
      "Enter the WhatsApp number with its country code, like +234 801 234 5678.",
      "whatsapp",
    );
  const email = text(input.email).toLowerCase();
  if (email && (!EMAIL.test(email) || email.length > 200))
    throw new HttpError(400, "invalid", "Enter an email address, like support@fowlex.com.", "email");
  const values = { whatsapp: whatsapp.replace(/^\+/, ""), email };
  const before = await supportContacts();
  return adminAction(
    { action: "support.reply", kind: "contacts", target: { type: "platform_settings" }, reason, before, after: values },
    async (session) => {
      await PlatformSettingsModel.updateOne(
        { key: "platform" },
        { $set: { supportWhatsapp: values.whatsapp, supportEmail: values.email } },
        { upsert: true, session },
      );
      return values;
    },
  );
}

/** A path in the app, or nothing: never another site. */
const pageOf = (value: unknown) => {
  const page = text(value).slice(0, 300);
  return page.startsWith("/") && !page.startsWith("//") ? page : "";
};

/** A screenshot the person uploaded with the business's uploads (/api/uploads/<id>), or none. */
function screenshotOf(value: unknown) {
  if (value == null || value === "") return null;
  const v = value as { url?: unknown; name?: unknown };
  const id = /^\/api\/uploads\/([0-9a-f-]{36})$/.exec(text(v.url))?.[1];
  if (!id) throw new HttpError(400, "invalid", "Attach the screenshot again.", "screenshot");
  return { id, name: text(v.name).slice(0, 80) };
}

/** Everyone in a business but its customers (who have the portal) may ask Fowlex for help. */
function asker(user: Pick<CurrentUser, "role">) {
  if (user.role === "customer") throw new HttpError(403, "forbidden", "Your role can't do this.");
}

/** The message a phone's outbox already sent with this request id (null: none, or no request id). */
export async function sentSupportRequest(user: CurrentUser, requestId: string | null): Promise<MyThread | null> {
  const doc = await sentBefore(SupportRequestModel, { businessId: user.businessId }, requestId);
  return doc ? myThread(doc as unknown as Stored) : null;
}

/**
 * Sends a question to Fowlex's support inbox (the console's Support page), with the account, the
 * business, the role, the plan, the page they were on, the app's version and their browser
 * attached. The person gets an email receipt; the support email set in the console hears of it
 * too. Five an hour per person at most. Open to a read-only business.
 */
export async function sendSupportRequest(
  user: CurrentUser,
  input: Record<string, unknown>,
  { userAgent }: { userAgent?: string | null } = {},
): Promise<MyThread> {
  asker(user);
  const topic = text(input.topic) as SupportTopic;
  if (!SUPPORT_TOPIC_KEYS.includes(topic)) throw new HttpError(400, "invalid", "Choose what it's about.", "topic");
  const message = text(input.message);
  if (message.length < MESSAGE_MIN)
    throw new HttpError(400, "invalid", "Tell us a little more, so we can help: a sentence or two.", "message");
  if (message.length > MESSAGE_MAX)
    throw new HttpError(400, "invalid", "That's a long message: keep it under 4,000 characters.", "message");
  const screenshot = screenshotOf(input.screenshot);
  const page = pageOf(input.page);

  await connectDb();
  // Sent from a phone's outbox again (the answer was lost): the message it already made.
  const requestId = requestIdOf(input.requestId);
  const earlier = await sentSupportRequest(user, requestId);
  if (earlier) return earlier;
  const accountId = new Types.ObjectId(user.accountId);
  const recent = await SupportRequestModel.countDocuments({
    businessId: user.businessId,
    accountId,
    createdAt: { $gte: new Date(Date.now() - 60 * 60_000) },
  });
  if (recent >= SUPPORT_PER_HOUR)
    throw new HttpError(
      429,
      "too_many",
      "You've sent us a few messages in the last hour. We have them all and will answer soon; try again in a little while.",
    );

  const business = await BusinessModel.findOne({ _id: user.businessId }, { name: 1, planId: 1 }).lean();
  const plan = business?.planId ? await PlanModel.findById(business.planId, { key: 1, name: 1 }).lean() : null;
  const number = `SUP-${String(await nextPlatformSequence("support")).padStart(6, "0")}`;
  const made = await SupportRequestModel.create({
    businessId: user.businessId,
    number,
    accountId,
    userId: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    businessName: business?.name ?? "",
    plan: { key: plan?.key ?? "", name: plan?.name ?? "" },
    page,
    topic,
    screenshot,
    appVersion: appVersion(),
    userAgent: text(userAgent).slice(0, 300),
    messages: [{ from: "person", byName: user.name, text: message }],
    // Fowlex's turn from now: the reply timer runs from here (src/lib/help/sla.ts).
    awaitingSince: new Date(),
    personSeenAt: new Date(),
    clientRequestId: requestId,
  }).catch(async (error) => {
    // Sent twice at once: the other copy made it.
    const other = (error as { code?: number }).code === 11000 ? await sentSupportRequest(user, requestId) : null;
    if (other) return null;
    throw error;
  });
  if (!made) return (await sentSupportRequest(user, requestId))!;

  // The receipt and the inbox's note never stop the message itself: it's saved, and the console has it.
  const contacts = await supportContacts();
  const topicLabel = SUPPORT_TOPICS[topic];
  await Promise.allSettled([
    sendFowlexTemplate(
      user.email,
      supportReceived({ name: user.name, number, topic: topicLabel, message, link: `${appOrigin()}/help/messages` }),
    ),
    contacts.email &&
      sendFowlexTemplate(
        contacts.email,
        supportArrived({
          number,
          business: business?.name ?? "",
          name: user.name,
          email: user.email,
          role: ROLE_LABELS[user.role],
          plan: plan?.name ?? "",
          page,
          topic: topicLabel,
          message,
          link: `${consoleOrigin()}/support/${String(made._id)}`,
        }),
      ),
  ]);
  return myThread(made.toObject() as unknown as Stored);
}

/** Keeps a screenshot for a message, with the business's uploads (pictures only). */
export function isScreenshot(file: unknown) {
  return file instanceof File && ["image/jpeg", "image/png", "image/webp"].includes(file.type);
}

/** Conversations a page: each is a whole thread. */
export const MY_THREADS_PAGE = 20;

/** A page of a person's conversations, and how many of Fowlex's replies they haven't read in all. */
export type MyThreads = Paged<MyThread> & { unread: number };

/** This person's own conversations with Fowlex in this business, newest first, a page at a time. */
export async function myThreads(
  user: CurrentUser,
  ask: PageAsk = { page: 1, size: MY_THREADS_PAGE },
): Promise<MyThreads> {
  asker(user);
  await connectDb();
  const filter = { businessId: user.businessId, accountId: new Types.ObjectId(user.accountId) };
  const [rows, total, unread] = await Promise.all([
    SupportRequestModel.find(filter, {
      number: 1,
      topic: 1,
      status: 1,
      page: 1,
      createdAt: 1,
      messages: 1,
      personSeenAt: 1,
    })
      .sort({ lastMessageAt: -1, _id: -1 })
      .skip(skipOf(ask))
      .limit(ask.size)
      .lean<Stored[]>(),
    SupportRequestModel.countDocuments(filter),
    unreadReplies(user),
  ]);
  return { ...pagedOf(rows.map(myThread), total, ask), unread };
}

/** How many of Fowlex's replies this person hasn't read yet, for the Help menu's badge. */
export async function unreadReplies(user: CurrentUser) {
  if (user.role === "customer") return 0;
  await connectDb();
  const rows = await SupportRequestModel.find(
    { businessId: user.businessId, accountId: new Types.ObjectId(user.accountId), firstResponseAt: { $ne: null } },
    { messages: 1, personSeenAt: 1 },
  )
    .limit(50)
    .lean<Stored[]>();
  return rows.reduce((n, r) => n + unreadOf(r), 0);
}

/** The person has read their conversations (Help → Your messages): Fowlex's replies so far aren't new. */
export async function markRepliesSeen(user: CurrentUser, at = new Date()) {
  asker(user);
  await connectDb();
  await SupportRequestModel.updateMany(
    { businessId: user.businessId, accountId: new Types.ObjectId(user.accountId) },
    { $set: { personSeenAt: at } },
  );
}

/**
 * The person writes again in a conversation (Help → Your messages): kept in it, and it's Fowlex's
 * turn again (open, the reply timer from now), reopening it if it was resolved. Staff on it hear of
 * it in the inbox, where it shows unread.
 */
export async function replyAsPerson(user: CurrentUser, id: string, input: Record<string, unknown>) {
  asker(user);
  const message = text(input.message);
  if (message.length < MESSAGE_MIN)
    throw new HttpError(400, "invalid", `Write at least ${MESSAGE_MIN} characters.`, "message");
  if (message.length > MESSAGE_MAX) throw new HttpError(400, "invalid", "Keep it under 4,000 characters.", "message");
  await connectDb();
  const at = new Date();
  const updated = Types.ObjectId.isValid(id)
    ? await SupportRequestModel.findOneAndUpdate(
        { _id: id, businessId: user.businessId, accountId: new Types.ObjectId(user.accountId) },
        {
          $push: { messages: { from: "person", byName: user.name, text: message, at } },
          $set: { status: "open", resolvedAt: null, lastMessageAt: at, awaitingSince: at, personSeenAt: at },
        },
        { returnDocument: "after" },
      ).lean<Stored>()
    : null;
  if (!updated) throw new HttpError(404, "not_found", "That conversation isn't here.");
  return myThread(updated);
}
