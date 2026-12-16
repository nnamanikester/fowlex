import "server-only";

import { Types } from "mongoose";

import { adminAction } from "@/lib/admin/audit";
import { currentAdmin } from "@/lib/admin/context";
import type { CurrentUser } from "@/lib/auth/current-user";
import { HttpError } from "@/lib/auth/guard";
import { connectDb } from "@/lib/db";
import { sendFowlexTemplate } from "@/lib/emails/send";
import type { Built } from "@/lib/emails/templates";
import { planOf } from "@/lib/plans/service";
import { ALL_BUSINESSES, asPlatform, inBusiness } from "@/lib/tenancy/context";
import {
  ANNOUNCEMENT_KINDS,
  AnnouncementDismissalModel,
  AnnouncementModel,
  type Announcement,
} from "@/models/announcement";
import { BusinessModel } from "@/models/business";
import { PlanModel } from "@/models/plan";
import { UserModel } from "@/models/user";

/**
 * Messages from Fowlex to businesses (plan step 7.8): what's new, and notices, shown in the app to
 * everyone, to the businesses on one plan, or to one business, each person seeing each once until
 * they put it away; and, when asked, emailed to the owners of those businesses, once.
 *
 * Written on the console's Messages page (messages.send), each in the admin audit log.
 */

export type Notice = { id: string; kind: "news" | "notice"; title: string; body: string; at: string };

const live = (now: Date) => ({
  startsAt: { $lte: now },
  endedAt: null,
  $or: [{ endsAt: null }, { endsAt: { $gt: now } }],
});

/**
 * What a person sees in the app now: the messages for everyone, for their business's plan, and
 * for their business, that they haven't put away; newest first. Reading writes nothing.
 */
export async function noticesFor(user: Pick<CurrentUser, "businessId" | "accountId">, now = new Date()) {
  await connectDb();
  const plan = await planOf(user.businessId);
  const audience: Record<string, unknown>[] = [
    { "audience.kind": "everyone" },
    { "audience.kind": "business", "audience.businessId": new Types.ObjectId(user.businessId) },
    ...(plan ? [{ "audience.kind": "plan", "audience.planKey": plan.key }] : []),
  ];
  const rows = await AnnouncementModel.find({ ...live(now), $and: [{ $or: audience }] })
    .sort({ startsAt: -1 })
    .limit(20)
    .lean();
  if (!rows.length) return [];
  const dismissed = new Set(
    (
      await AnnouncementDismissalModel.find(
        { accountId: user.accountId, announcementId: { $in: rows.map((r) => r._id) } },
        { announcementId: 1 },
      ).lean()
    ).map((d) => String(d.announcementId)),
  );
  return rows
    .filter((r) => !dismissed.has(String(r._id)))
    .map((r): Notice => ({
      id: String(r._id),
      kind: r.kind,
      title: r.title,
      body: r.body,
      at: r.startsAt.toISOString(),
    }));
}

/**
 * Puts a message away for this person, in every business they're in, once. Fowlex's own staff
 * looking as a business never put it away for its people: nothing is written.
 */
export async function dismissNotice(user: Pick<CurrentUser, "accountId" | "visit">, id: string) {
  if (!Types.ObjectId.isValid(id)) throw new HttpError(404, "not_found", "That message isn't here.");
  await connectDb();
  if (!(await AnnouncementModel.exists({ _id: id }))) throw new HttpError(404, "not_found", "That message isn't here.");
  if (user.visit) return { dismissed: false };
  await AnnouncementDismissalModel.updateOne(
    { announcementId: id, accountId: user.accountId },
    { $setOnInsert: { at: new Date() } },
    { upsert: true },
  );
  return { dismissed: true };
}

// ---------------------------------------------------------------------------------------------
// The console

export type AnnouncementView = {
  id: string;
  kind: "news" | "notice";
  title: string;
  body: string;
  audience: {
    kind: "everyone" | "plan" | "business";
    planKey: string | null;
    businessId: string | null;
    label: string;
  };
  startsAt: string;
  endsAt: string | null;
  endedAt: string | null;
  state: "scheduled" | "showing" | "ended";
  emailOwners: boolean;
  emailedTo: number;
  dismissals: number;
  byName: string;
};

/** The businesses a message reaches: every active one, those on a plan, or the one named. */
async function audienceOf(audience: Announcement["audience"]) {
  const open = { status: "active" as const };
  if (audience.kind === "business")
    return BusinessModel.find({ _id: audience.businessId, ...open }, { _id: 1 })
      .setOptions(ALL_BUSINESSES)
      .lean();
  const businesses = await BusinessModel.find(open, { _id: 1 }).setOptions(ALL_BUSINESSES).lean();
  if (audience.kind === "everyone") return businesses;
  const onPlan = [];
  for (const b of businesses) if ((await planOf(b._id))?.key === audience.planKey) onPlan.push(b);
  return onPlan;
}

/** Every message, newest first, with who it's for, whether it's showing, and how many put it away. */
export async function listAnnouncements(now = new Date()): Promise<AnnouncementView[]> {
  await connectDb();
  return asPlatform(async () => {
    const rows = await AnnouncementModel.find({}).sort({ startsAt: -1 }).limit(200).lean();
    const [counts, plans, businesses] = await Promise.all([
      AnnouncementDismissalModel.aggregate<{ _id: Types.ObjectId; n: number }>([
        { $match: { announcementId: { $in: rows.map((r) => r._id) } } },
        { $group: { _id: "$announcementId", n: { $sum: 1 } } },
      ]),
      PlanModel.find({ current: true }, { key: 1, name: 1 }).lean(),
      BusinessModel.find({ _id: { $in: rows.map((r) => r.audience.businessId).filter(Boolean) } }, { name: 1 })
        .setOptions(ALL_BUSINESSES)
        .lean(),
    ]);
    const dismissals = new Map(counts.map((c) => [String(c._id), c.n]));
    const planName = new Map(plans.map((p) => [p.key, p.name]));
    const businessName = new Map(businesses.map((b) => [String(b._id), b.name]));
    return rows.map((r) => {
      const a = r.audience;
      const label =
        a.kind === "everyone"
          ? "Every business"
          : a.kind === "plan"
            ? `Businesses on ${planName.get(a.planKey!) ?? a.planKey}`
            : (businessName.get(String(a.businessId)) ?? "A business no longer here");
      return {
        id: String(r._id),
        kind: r.kind,
        title: r.title,
        body: r.body,
        audience: {
          kind: a.kind,
          planKey: a.planKey ?? null,
          businessId: a.businessId ? String(a.businessId) : null,
          label,
        },
        startsAt: r.startsAt.toISOString(),
        endsAt: r.endsAt ? r.endsAt.toISOString() : null,
        endedAt: r.endedAt ? r.endedAt.toISOString() : null,
        state: r.endedAt || (r.endsAt && r.endsAt <= now) ? "ended" : r.startsAt > now ? "scheduled" : "showing",
        emailOwners: r.emailOwners,
        emailedTo: r.emailedTo,
        dismissals: dismissals.get(String(r._id)) ?? 0,
        byName: r.byName,
      };
    });
  });
}

const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const dateOf = (v: unknown, field: string) => {
  if (v == null || v === "") return null;
  const d = new Date(String(v));
  if (Number.isNaN(d.getTime())) throw new HttpError(400, "invalid", "Choose a date.", field);
  return d;
};

/** The email to an owner: the message as written, and the way into Fowlex. */
function emailOf(a: Pick<Announcement, "kind" | "title" | "body">, name: string, origin: string): Built {
  return {
    subject: a.kind === "news" ? `New in Fowlex: ${a.title}` : a.title,
    preheader: a.body.slice(0, 120),
    title: a.title,
    greeting: `Hello ${name.trim().split(/\s+/)[0] || name},`,
    blocks: [
      ...a.body
        .split(/\n{2,}/)
        .map((p) => p.trim())
        .filter(Boolean)
        .map((p) => ({ kind: "text" as const, text: p })),
      { kind: "button", label: "Open Fowlex", href: origin },
    ],
    reason: "You get this as an owner of a business on Fowlex.",
  };
}

/** Emails the message to the owners of every business it reaches, once; how many it went to. */
async function emailOwners(id: Types.ObjectId, origin: string) {
  const a = (await AnnouncementModel.findOneAndUpdate(
    { _id: id, emailOwners: true, emailedAt: null },
    { $set: { emailedAt: new Date() } },
    { new: true },
  ).lean())!;
  let sent = 0;
  for (const b of await audienceOf(a.audience)) {
    const owners = await inBusiness(b._id, () =>
      UserModel.find({ role: "owner", status: "active" }, { name: 1, email: 1 }).lean(),
    );
    for (const o of owners)
      try {
        await sendFowlexTemplate(o.email, emailOf(a, o.name, origin), { origin });
        sent++;
      } catch (error) {
        console.error("[messages] emailing an owner", error);
      }
  }
  await AnnouncementModel.updateOne({ _id: id }, { $set: { emailedTo: sent } });
  return sent;
}

/**
 * Writes a message (`{ kind, title, body, audience: { kind, planKey?, businessId? }, startsAt?,
 * endsAt?, emailOwners? }`): checked, saved and audited; emailed to the owners now if asked.
 */
export async function createAnnouncement(input: Record<string, unknown>, { origin }: { origin: string }) {
  await connectDb();
  const admin = currentAdmin()!;
  const kind = input.kind as (typeof ANNOUNCEMENT_KINDS)[number];
  if (!ANNOUNCEMENT_KINDS.includes(kind)) throw new HttpError(400, "invalid", "Choose what's new or a notice.", "kind");
  const title = text(input.title);
  const body = text(input.body);
  if (!title || title.length > 120)
    throw new HttpError(400, "invalid", "Give it a title (120 characters at most).", "title");
  if (!body || body.length > 2000)
    throw new HttpError(400, "invalid", "Write the message (2,000 characters at most).", "body");
  const given = (input.audience ?? {}) as Record<string, unknown>;
  let audience: Announcement["audience"];
  if (given.kind === "everyone") audience = { kind: "everyone", planKey: null, businessId: null };
  else if (given.kind === "plan") {
    const key = text(given.planKey);
    if (!key || !(await PlanModel.exists({ key }))) throw new HttpError(400, "invalid", "Choose a plan.", "planKey");
    audience = { kind: "plan", planKey: key, businessId: null };
  } else if (given.kind === "business") {
    const id = text(given.businessId);
    const found = Types.ObjectId.isValid(id) && (await BusinessModel.exists({ _id: id }).setOptions(ALL_BUSINESSES));
    if (!found) throw new HttpError(400, "invalid", "Choose a business.", "businessId");
    audience = { kind: "business", planKey: null, businessId: new Types.ObjectId(id) };
  } else throw new HttpError(400, "invalid", "Choose who it's for.", "audience");
  const now = new Date();
  const startsAt = dateOf(input.startsAt, "startsAt") ?? now;
  const endsAt = dateOf(input.endsAt, "endsAt");
  if (endsAt && endsAt <= startsAt)
    throw new HttpError(400, "invalid", "End it after it starts, or leave it until taken down.", "endsAt");
  const email = input.emailOwners === true;

  const created = await adminAction(
    {
      action: "messages.send",
      kind: "create",
      target: { type: "announcement", ...(audience.businessId && { businessId: audience.businessId }) },
      after: (a: { _id: Types.ObjectId }) => ({ id: String(a._id), kind, title, audience, startsAt, endsAt, email }),
    },
    async (session) => {
      const [a] = await AnnouncementModel.create(
        [{ kind, title, body, audience, startsAt, endsAt, emailOwners: email, by: admin.id, byName: admin.name }],
        { session },
      );
      return a;
    },
  );
  if (email) await emailOwners(created._id, origin);
  return (await listAnnouncements()).find((a) => a.id === String(created._id))!;
}

/** Takes a message down now: it shows no more. Audited. */
export async function endAnnouncement(id: string) {
  await connectDb();
  const a = Types.ObjectId.isValid(id) ? await AnnouncementModel.findById(id).lean() : null;
  if (!a) throw new HttpError(404, "not_found", "That message isn't here.");
  if (!a.endedAt)
    await adminAction(
      { action: "messages.send", kind: "end", target: { type: "announcement", id }, before: { title: a.title } },
      async (session) => {
        await AnnouncementModel.updateOne({ _id: id }, { $set: { endedAt: new Date() } }, { session });
      },
    );
  return (await listAnnouncements()).find((x) => x.id === id)!;
}

/** The plans a message can be for: each current plan's key and name. */
export async function planChoices() {
  await connectDb();
  const plans = await PlanModel.find({ current: true }, { key: 1, name: 1 }).sort({ name: 1 }).lean();
  return plans.map((p) => ({ key: p.key, name: p.name }));
}
