import "server-only";

import { createHmac } from "node:crypto";

import { Types } from "mongoose";

import { type AppMessage, type MessageContent, safeLink, type Slide } from "./content";
import { emailOf } from "./email";
import { adminAction, REASON_MIN } from "@/lib/admin/audit";
import { currentAdmin } from "@/lib/admin/context";
import type { CurrentUser } from "@/lib/auth/current-user";
import { HttpError } from "@/lib/auth/guard";
import { connectDb } from "@/lib/db";
import { sendFowlexTemplate } from "@/lib/emails/send";
import { planOf } from "@/lib/plans/service";
import { ALL_BUSINESSES, asPlatform } from "@/lib/tenancy/context";
import {
  ANNOUNCEMENT_KINDS,
  AnnouncementModel,
  AnnouncementReceiptModel,
  AUDIENCE_PEOPLE,
  AUDIENCES,
  type Announcement,
  MAX_SLIDES,
} from "@/models/announcement";
import { AnnouncementEmailOpenModel } from "@/models/announcement-email-open";
import { BusinessModel } from "@/models/business";
import { FarmModel } from "@/models/farm";
import { PlanModel } from "@/models/plan";
import { UserModel } from "@/models/user";

/**
 * Messages from Fowlex to businesses (the messages redo, with 7.11): **What's new**, slides with
 * pictures shown once in a sheet, and **notices**, calm banners with a picture and a link. Written on
 * the console's Messages page (messages.send): a draft until published, then shown from its start
 * to its end (or until taken down) to the people its audience names (every business, some plans,
 * some states, named businesses; their owners or everyone on the team), each person until they put
 * it away; and emailed to them when asked. What each person did (saw, put away, clicked) is a
 * receipt, counted on the console with the emails opened. Every change is in the admin audit log.
 */

type Doc = Announcement;
type Audience = Announcement["audience"];

const iso = (d: Date | null | undefined) => (d ? new Date(d).toISOString() : null);

const live = (now: Date) => ({
  publishedAt: { $ne: null },
  startsAt: { $lte: now },
  endedAt: null,
  $or: [{ endsAt: null }, { endsAt: { $gt: now } }],
});

export type MessageState = "draft" | "scheduled" | "live" | "ended";
export const stateOf = (m: Pick<Doc, "publishedAt" | "startsAt" | "endsAt" | "endedAt">, now: Date): MessageState =>
  !m.publishedAt
    ? "draft"
    : m.endedAt || (m.endsAt && m.endsAt <= now)
      ? "ended"
      : m.startsAt > now
        ? "scheduled"
        : "live";

const contentOf = (m: Doc): MessageContent => ({
  kind: m.kind,
  title: m.title,
  body: m.body ?? "",
  slides: (m.slides ?? []).map((s) => ({
    image: s.image ? { url: s.image.url, alt: s.image.alt ?? "" } : null,
    title: s.title,
    body: s.body ?? "",
  })),
  image: m.image ? { url: m.image.url, alt: m.image.alt ?? "" } : null,
  link: m.link ? { label: m.link.label, href: m.link.href } : null,
});

// ---------------------------------------------------------------------------------------------
// The app

/** The states a business's farms are in. */
async function statesOf(businessId: string) {
  const farms = await FarmModel.find({ businessId, deletedAt: null }, { state: 1 }).setOptions(ALL_BUSINESSES).lean();
  return [...new Set(farms.map((f) => (f.state ?? "").trim()).filter(Boolean))];
}

/**
 * What a person sees in the app now: live messages whose audience takes in their business and
 * them (owners, or everyone), that they haven't put away; newest first. Reading writes nothing.
 */
export async function messagesFor(
  user: Pick<CurrentUser, "businessId" | "accountId" | "role">,
  now = new Date(),
): Promise<AppMessage[]> {
  await connectDb();
  const [plan, states] = await Promise.all([planOf(user.businessId), statesOf(user.businessId)]);
  const reaches: Record<string, unknown>[] = [
    { "audience.kind": "everyone" },
    { "audience.kind": "businesses", "audience.businessIds": new Types.ObjectId(user.businessId) },
    ...(plan ? [{ "audience.kind": "plans", "audience.planKeys": plan.key }] : []),
    ...(states.length ? [{ "audience.kind": "states", "audience.states": { $in: states } }] : []),
  ];
  const people = user.role === "owner" ? {} : { "audience.people": "everyone" as const };
  const rows = await AnnouncementModel.find({ ...live(now), ...people, $and: [{ $or: reaches }] })
    .sort({ startsAt: -1 })
    .limit(20)
    .lean<Doc[]>();
  if (!rows.length) return [];
  const away = new Set(
    (
      await AnnouncementReceiptModel.find(
        { accountId: user.accountId, announcementId: { $in: rows.map((r) => r._id) }, dismissedAt: { $ne: null } },
        { announcementId: 1 },
      ).lean()
    ).map((d) => String(d.announcementId)),
  );
  return rows
    .filter((r) => !away.has(String(r._id)))
    .map((r) => ({ id: String(r._id), at: r.startsAt.toISOString(), ...contentOf(r) }));
}

export const RECEIPTS = ["seen", "dismissed", "clicked"] as const;
export type ReceiptKind = (typeof RECEIPTS)[number];

/**
 * What a person did with a message, once each (the first time counts): saw it, put it away (which
 * also means seen), or clicked its link. By account, so it holds in every business they're in.
 * Fowlex's staff looking as a business never write for its people.
 */
export async function recordReceipt(user: Pick<CurrentUser, "accountId" | "visit">, id: string, what: ReceiptKind) {
  if (!Types.ObjectId.isValid(id)) throw new HttpError(404, "not_found", "That message isn't here.");
  if (!RECEIPTS.includes(what)) throw new HttpError(400, "invalid", "Say what happened.");
  await connectDb();
  if (!(await AnnouncementModel.exists({ _id: id }))) throw new HttpError(404, "not_found", "That message isn't here.");
  if (user.visit) return { recorded: false };
  const now = new Date();
  const set: Record<string, Date> = { [`${what}At`]: now };
  if (what === "dismissed") set.seenAt = now;
  const key = { announcementId: new Types.ObjectId(id), accountId: new Types.ObjectId(user.accountId) };
  await AnnouncementReceiptModel.updateOne(key, { $setOnInsert: key }, { upsert: true }).catch((e) => {
    if ((e as { code?: number }).code !== 11000) throw e;
  });
  // Each only once: a later one never moves it.
  for (const [field, at] of Object.entries(set))
    await AnnouncementReceiptModel.updateOne({ ...key, [field]: null }, { $set: { [field]: at } });
  return { recorded: true };
}

// ---------------------------------------------------------------------------------------------
// Who a message reaches

/** The businesses an audience takes in (active ones). */
async function businessesOf(audience: Audience) {
  const open = { status: "active" as const };
  if (audience.kind === "businesses")
    return BusinessModel.find({ _id: { $in: audience.businessIds }, ...open }, { _id: 1 })
      .setOptions(ALL_BUSINESSES)
      .lean();
  if (audience.kind === "states") {
    const ids = await FarmModel.distinct("businessId", { state: { $in: audience.states }, deletedAt: null }).setOptions(
      ALL_BUSINESSES,
    );
    return BusinessModel.find({ _id: { $in: ids }, ...open }, { _id: 1 })
      .setOptions(ALL_BUSINESSES)
      .lean();
  }
  const all = await BusinessModel.find(open, { _id: 1 }).setOptions(ALL_BUSINESSES).lean();
  if (audience.kind === "everyone") return all;
  const onPlan = [];
  for (const b of all) if (audience.planKeys.includes((await planOf(b._id))?.key ?? "")) onPlan.push(b);
  return onPlan;
}

/** The people in those businesses it's for: owners, or everyone on the team (never customers). */
async function peopleOf(audience: Audience) {
  const businesses = await businessesOf(audience);
  const people = await UserModel.find(
    {
      businessId: { $in: businesses.map((b) => b._id) },
      status: "active",
      role: audience.people === "owners" ? "owner" : { $ne: "customer" },
    },
    { name: 1, email: 1, accountId: 1 },
  )
    .setOptions(ALL_BUSINESSES)
    .lean();
  return { businesses: businesses.length, people };
}

/** How many businesses and people an audience reaches now, for the editor's count as it's chosen. */
export async function audienceCount(input: Record<string, unknown>) {
  await connectDb();
  return asPlatform(async () => {
    const audience = await audienceInput(input);
    const { businesses, people } = await peopleOf(audience);
    return { businesses, people: new Set(people.map((p) => String(p.accountId ?? p._id))).size };
  });
}

// ---------------------------------------------------------------------------------------------
// The console

export type MessageRow = {
  id: string;
  kind: "news" | "notice";
  title: string;
  state: MessageState;
  audience: string;
  startsAt: string;
  endsAt: string | null;
  email: boolean;
  stats: { seen: number; dismissed: number; clicked: number; emailedTo: number; emailsOpened: number };
  byName: string;
  updatedAt: string;
};

export const MESSAGE_VIEWS = ["all", "draft", "scheduled", "live", "ended"] as const;

/** An audience in words: "Every business, owners", "Businesses on Growth or Pro". */
async function audienceWords(audiences: Audience[]) {
  const [plans, businesses] = await Promise.all([
    PlanModel.find({ current: true }, { key: 1, name: 1 }).lean(),
    BusinessModel.find({ _id: { $in: audiences.flatMap((a) => a.businessIds ?? []) } }, { name: 1 })
      .setOptions(ALL_BUSINESSES)
      .lean(),
  ]);
  const plan = new Map(plans.map((p) => [p.key, p.name]));
  const business = new Map(businesses.map((b) => [String(b._id), b.name]));
  const list = (xs: string[]) =>
    xs.length <= 2 ? xs.join(" or ") : `${xs.slice(0, 2).join(", ")} and ${xs.length - 2} more`;
  return (a: Audience) => {
    const who =
      a.kind === "everyone"
        ? "Every business"
        : a.kind === "plans"
          ? `Businesses on ${list(a.planKeys.map((k) => plan.get(k) ?? k))}`
          : a.kind === "states"
            ? `Farms in ${list(a.states)}`
            : list(a.businessIds.map((id) => business.get(String(id)) ?? "a business no longer here"));
    return `${who}, ${a.people === "owners" ? "owners" : "everyone on the team"}`;
  };
}

async function statsOf(ids: Types.ObjectId[]) {
  const rows = await AnnouncementReceiptModel.aggregate<{
    _id: Types.ObjectId;
    seen: number;
    dismissed: number;
    clicked: number;
  }>([
    { $match: { announcementId: { $in: ids } } },
    {
      $group: {
        _id: "$announcementId",
        seen: { $sum: { $cond: [{ $ne: ["$seenAt", null] }, 1, 0] } },
        dismissed: { $sum: { $cond: [{ $ne: ["$dismissedAt", null] }, 1, 0] } },
        clicked: { $sum: { $cond: [{ $ne: ["$clickedAt", null] }, 1, 0] } },
      },
    },
  ]);
  return new Map(rows.map((r) => [String(r._id), r]));
}

/**
 * The Messages desk: one page of a view (all, drafts, scheduled, live, ended), matching `q`, newest
 * first, with counts by view and each message's reach so far.
 */
export async function messagesDesk(
  { view = "all", q = "", page = 1, size = 25 }: { view?: string; q?: string; page?: number; size?: number } = {},
  now = new Date(),
) {
  await connectDb();
  return asPlatform(async () => {
    const words = q.trim();
    const match = words ? { title: { $regex: words.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), $options: "i" } } : {};
    const viewFilter: Record<string, Record<string, unknown>> = {
      all: {},
      draft: { publishedAt: null },
      scheduled: { publishedAt: { $ne: null }, endedAt: null, startsAt: { $gt: now } },
      live: live(now),
      ended: {
        publishedAt: { $ne: null },
        $or: [{ endedAt: { $ne: null } }, { endsAt: { $lte: now } }],
      },
    };
    const chosen = (MESSAGE_VIEWS as readonly string[]).includes(view) ? view : "all";
    const pageSize = Math.min(100, Math.max(5, Math.floor(size) || 25));
    const at = Math.max(1, Math.floor(page) || 1);
    const filter = { ...match, ...viewFilter[chosen] };
    const [rows, total, ...counts] = await Promise.all([
      AnnouncementModel.find(filter)
        .sort({ updatedAt: -1, _id: -1 })
        .skip((at - 1) * pageSize)
        .limit(pageSize)
        .lean<(Doc & { updatedAt: Date })[]>(),
      AnnouncementModel.countDocuments(filter),
      ...MESSAGE_VIEWS.map((v) => AnnouncementModel.countDocuments({ ...match, ...viewFilter[v] })),
    ]);
    const [words4, stats] = await Promise.all([
      audienceWords(rows.map((r) => r.audience)),
      statsOf(rows.map((r) => r._id)),
    ]);
    return {
      rows: rows.map((r): MessageRow => ({
        id: String(r._id),
        kind: r.kind,
        title: r.title,
        state: stateOf(r, now),
        audience: words4(r.audience),
        startsAt: r.startsAt.toISOString(),
        endsAt: iso(r.endsAt),
        email: r.email,
        stats: {
          seen: stats.get(String(r._id))?.seen ?? 0,
          dismissed: stats.get(String(r._id))?.dismissed ?? 0,
          clicked: stats.get(String(r._id))?.clicked ?? 0,
          emailedTo: r.emailedTo ?? 0,
          emailsOpened: r.emailsOpened ?? 0,
        },
        byName: r.byName,
        updatedAt: r.updatedAt.toISOString(),
      })),
      page: at,
      size: pageSize,
      total,
      counts: Object.fromEntries(MESSAGE_VIEWS.map((v, i) => [v, counts[i]])) as Record<string, number>,
    };
  });
}

export type MessageDetail = MessageContent & {
  id: string;
  state: MessageState;
  audience: {
    kind: (typeof AUDIENCES)[number];
    planKeys: string[];
    states: string[];
    businesses: { id: string; name: string }[];
    people: (typeof AUDIENCE_PEOPLE)[number];
    words: string;
  };
  startsAt: string;
  endsAt: string | null;
  endedAt: string | null;
  publishedAt: string | null;
  email: boolean;
  emailedAt: string | null;
  reach: { businesses: number; people: number };
  stats: MessageRow["stats"];
  byName: string;
};

/** One message in full for the editor: its content, audience, schedule, reach and what people did. */
export async function messageDetail(id: string, now = new Date()): Promise<MessageDetail> {
  await connectDb();
  return asPlatform(async () => {
    const m = Types.ObjectId.isValid(id) ? await AnnouncementModel.findById(id).lean<Doc>() : null;
    if (!m) throw new HttpError(404, "not_found", "That message isn't here.");
    const [words, stats, named, reach] = await Promise.all([
      audienceWords([m.audience]),
      statsOf([m._id]),
      BusinessModel.find({ _id: { $in: m.audience.businessIds } }, { name: 1 })
        .setOptions(ALL_BUSINESSES)
        .lean(),
      peopleOf(m.audience),
    ]);
    const s = stats.get(String(m._id));
    return {
      id: String(m._id),
      ...contentOf(m),
      state: stateOf(m, now),
      audience: {
        kind: m.audience.kind,
        planKeys: m.audience.planKeys ?? [],
        states: m.audience.states ?? [],
        businesses: named.map((b) => ({ id: String(b._id), name: b.name })),
        people: (m.audience.people ?? "everyone") as MessageDetail["audience"]["people"],
        words: words(m.audience),
      },
      startsAt: m.startsAt.toISOString(),
      endsAt: iso(m.endsAt),
      endedAt: iso(m.endedAt),
      publishedAt: iso(m.publishedAt),
      email: m.email,
      emailedAt: iso(m.emailedAt),
      reach: {
        businesses: reach.businesses,
        people: new Set(reach.people.map((p) => String(p.accountId ?? p._id))).size,
      },
      stats: {
        seen: s?.seen ?? 0,
        dismissed: s?.dismissed ?? 0,
        clicked: s?.clicked ?? 0,
        emailedTo: m.emailedTo ?? 0,
        emailsOpened: m.emailsOpened ?? 0,
      },
      byName: m.byName,
    };
  });
}

/** What the editor can aim at: the plans and the states farms are in. */
export async function audienceChoices() {
  await connectDb();
  const [plans, states] = await Promise.all([
    PlanModel.find({ current: true }, { key: 1, name: 1 }).sort({ name: 1 }).lean(),
    FarmModel.distinct("state", { deletedAt: null }).setOptions(ALL_BUSINESSES),
  ]);
  return {
    plans: plans.map((p) => ({ key: p.key, name: p.name })),
    states: (states as string[])
      .map((s) => s.trim())
      .filter(Boolean)
      .sort(),
  };
}

const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const dateOf = (v: unknown, field: string) => {
  if (v == null || v === "") return null;
  const d = new Date(String(v));
  if (Number.isNaN(d.getTime())) throw new HttpError(400, "invalid", "Choose a date and time.", field);
  return d;
};

const pictureOf = (v: unknown, field: string) => {
  if (v == null || v === "") return null;
  const p = v as { url?: unknown; alt?: unknown };
  const url = text(p.url);
  if (!/^\/api\/public\/messages\/images\/[0-9a-f-]{36}$/.test(url))
    throw new HttpError(400, "invalid", "Upload the picture again.", field);
  return { url, alt: text(p.alt).slice(0, 200) };
};

async function audienceInput(input: Record<string, unknown>): Promise<Audience> {
  const a = (input.audience ?? input) as Record<string, unknown>;
  const kind = a.kind as Audience["kind"];
  if (!AUDIENCES.includes(kind)) throw new HttpError(400, "invalid", "Choose who it's for.", "audience");
  const people = (a.people ?? "everyone") as Audience["people"];
  if (!AUDIENCE_PEOPLE.includes(people))
    throw new HttpError(400, "invalid", "Choose the owners or everyone on the team.", "people");
  const strings = (v: unknown) =>
    Array.isArray(v)
      ? [
          ...new Set(
            v
              .filter((x): x is string => typeof x === "string")
              .map((x) => x.trim())
              .filter(Boolean),
          ),
        ]
      : [];
  const out: Audience = { kind, planKeys: [], states: [], businessIds: [], people };
  if (kind === "plans") {
    out.planKeys = strings(a.planKeys);
    if (
      !out.planKeys.length ||
      (await PlanModel.countDocuments({ key: { $in: out.planKeys }, current: true })) < out.planKeys.length
    )
      throw new HttpError(400, "invalid", "Choose at least one plan.", "planKeys");
  } else if (kind === "states") {
    out.states = strings(a.states);
    if (!out.states.length) throw new HttpError(400, "invalid", "Choose at least one state.", "states");
  } else if (kind === "businesses") {
    const ids = strings(a.businessIds).filter((x) => Types.ObjectId.isValid(x));
    const found = await BusinessModel.countDocuments({ _id: { $in: ids } }).setOptions(ALL_BUSINESSES);
    if (!ids.length || found < ids.length)
      throw new HttpError(400, "invalid", "Choose at least one business.", "businessIds");
    out.businessIds = ids.map((x) => new Types.ObjectId(x));
  }
  return out;
}

/** Checks a message's words, pictures and link; a 400 on the first field that's wrong. */
function contentInput(input: Record<string, unknown>) {
  const kind = input.kind as MessageContent["kind"];
  if (!ANNOUNCEMENT_KINDS.includes(kind)) throw new HttpError(400, "invalid", "Choose What's new or a notice.", "kind");
  const title = text(input.title);
  if (!title || title.length > 120)
    throw new HttpError(400, "invalid", "Give it a title (120 characters at most).", "title");
  const body = text(input.body);
  if (body.length > 2000) throw new HttpError(400, "invalid", "Keep it under 2,000 characters.", "body");
  let slides: Slide[] = [];
  let image = null;
  let link = null;
  if (kind === "news") {
    const given = Array.isArray(input.slides) ? input.slides : [];
    if (!given.length || given.length > MAX_SLIDES)
      throw new HttpError(400, "invalid", `Give it 1 to ${MAX_SLIDES} slides.`, "slides");
    slides = given.map((raw, i) => {
      const s = (raw ?? {}) as Record<string, unknown>;
      const t = text(s.title);
      if (!t || t.length > 80)
        throw new HttpError(400, "invalid", "Give each slide a short title.", `slides.${i}.title`);
      const b = text(s.body);
      if (b.length > 400)
        throw new HttpError(400, "invalid", "Keep each slide under 400 characters.", `slides.${i}.body`);
      return { image: pictureOf(s.image, `slides.${i}.image`), title: t, body: b };
    });
  } else {
    if (!body) throw new HttpError(400, "invalid", "Write the notice.", "body");
    image = pictureOf(input.image, "image");
    if (input.link) {
      const l = input.link as Record<string, unknown>;
      const label = text(l.label);
      const href = safeLink(text(l.href));
      if (!label || label.length > 40)
        throw new HttpError(400, "invalid", "Give the link a short label.", "link.label");
      if (!href) throw new HttpError(400, "invalid", "Choose a screen, or an https address.", "link.href");
      link = { label, href };
    }
  }
  return { kind, title, body, slides, image, link };
}

function scheduleInput(input: Record<string, unknown>, now: Date) {
  const startsAt = dateOf(input.startsAt, "startsAt") ?? now;
  const endsAt = dateOf(input.endsAt, "endsAt");
  if (endsAt && (endsAt <= startsAt || endsAt <= now))
    throw new HttpError(400, "invalid", "End it after it starts, or leave it until taken down.", "endsAt");
  return { startsAt, endsAt };
}

/**
 * Saves a message (messages.send, audited): a new one, or changes to one (a draft, or one already
 * published: its content, audience and end; its start too while it's still to come). `publish:
 * true` publishes it now (it shows from its start; an email asked for goes when it starts).
 */
export async function saveMessage(
  id: string | null,
  input: Record<string, unknown>,
  { origin }: { origin: string },
  now = new Date(),
) {
  await connectDb();
  const admin = currentAdmin()!;
  return asPlatform(async () => {
    const before = id ? (Types.ObjectId.isValid(id) ? await AnnouncementModel.findById(id).lean<Doc>() : null) : null;
    if (id && !before) throw new HttpError(404, "not_found", "That message isn't here.");
    if (before && stateOf(before, now) === "ended")
      throw new HttpError(409, "ended", "It has ended: duplicate it to send it again.");
    const content = contentInput(input);
    const audience = await audienceInput(input);
    const schedule = scheduleInput(input, now);
    const started = before?.publishedAt && before.startsAt <= now;
    const startsAt = started ? before!.startsAt : schedule.startsAt;
    const publish = input.publish === true || !!before?.publishedAt;
    const values = {
      ...content,
      audience,
      startsAt,
      endsAt: schedule.endsAt,
      email: input.email === true && !before?.emailedAt ? true : (before?.email ?? false) || input.email === true,
      publishedAt: before?.publishedAt ?? (publish ? now : null),
    };
    const saved = await adminAction(
      {
        action: "messages.send",
        kind: !before ? (publish ? "publish" : "draft") : !before.publishedAt && publish ? "publish" : "edit",
        target: { type: "announcement", ...(before && { id: before._id }) },
        before: before && { title: before.title, state: stateOf(before, now), audience: before.audience },
        after: (m: { _id: Types.ObjectId }) => ({
          id: String(m._id),
          title: values.title,
          state: stateOf(values, now),
          audience,
        }),
      },
      async (session) => {
        if (before) {
          await AnnouncementModel.updateOne({ _id: before._id }, { $set: values }, { session });
          return { _id: before._id };
        }
        const [m] = await AnnouncementModel.create([{ ...values, by: admin.id, byName: admin.name }], { session });
        return { _id: m._id };
      },
    );
    if (values.publishedAt && values.email && values.startsAt <= now) await emailPeople(saved._id, origin);
    return messageDetail(String(saved._id), now);
  });
}

/** Takes a live or scheduled message down now (messages.send, a reason, audited): it shows no more. */
export async function takeDown(id: string, input: Record<string, unknown>, now = new Date()) {
  const reason = text(input.reason);
  if (reason.length < REASON_MIN)
    throw new HttpError(400, "reason_required", `Say why, in at least ${REASON_MIN} characters.`, "reason");
  await connectDb();
  return asPlatform(async () => {
    const m = Types.ObjectId.isValid(id) ? await AnnouncementModel.findById(id).lean<Doc>() : null;
    if (!m) throw new HttpError(404, "not_found", "That message isn't here.");
    const state = stateOf(m, now);
    if (state !== "live" && state !== "scheduled")
      throw new HttpError(409, "not_showing", "It isn't showing or due to.");
    await adminAction(
      {
        action: "messages.send",
        kind: "end",
        target: { type: "announcement", id },
        reason,
        before: { title: m.title, state },
      },
      (session) => AnnouncementModel.updateOne({ _id: m._id }, { $set: { endedAt: now } }, { session }),
    );
    return messageDetail(id, now);
  });
}

/** A copy of a message as a new draft (audited), to send again or to start from. */
export async function duplicateMessage(id: string, now = new Date()) {
  await connectDb();
  const admin = currentAdmin()!;
  return asPlatform(async () => {
    const m = Types.ObjectId.isValid(id) ? await AnnouncementModel.findById(id).lean<Doc>() : null;
    if (!m) throw new HttpError(404, "not_found", "That message isn't here.");
    const copy = await adminAction(
      {
        action: "messages.send",
        kind: "duplicate",
        target: { type: "announcement", id },
        after: (c: { id: string }) => c,
      },
      async (session) => {
        const [c] = await AnnouncementModel.create(
          [
            {
              ...contentOf(m),
              title: `${m.title} (copy)`.slice(0, 120),
              audience: m.audience,
              startsAt: now,
              email: m.email,
              copiedFrom: m._id,
              by: admin.id,
              byName: admin.name,
            },
          ],
          { session },
        );
        return { id: String(c._id) };
      },
    );
    return messageDetail(copy.id, now);
  });
}

/** Deletes a draft (audited). Anything published keeps its history: take it down instead. */
export async function deleteDraft(id: string) {
  await connectDb();
  return asPlatform(async () => {
    const m = Types.ObjectId.isValid(id) ? await AnnouncementModel.findById(id).lean<Doc>() : null;
    if (!m) throw new HttpError(404, "not_found", "That message isn't here.");
    if (m.publishedAt) throw new HttpError(409, "published", "It was published: take it down instead.");
    await adminAction(
      { action: "messages.send", kind: "delete", target: { type: "announcement", id }, before: { title: m.title } },
      (session) => AnnouncementModel.deleteOne({ _id: m._id }, { session }),
    );
  });
}

// ---------------------------------------------------------------------------------------------
// Emails

const openSecret = () => process.env.JWT_SECRET ?? "fowlex-dev";
/** The token in a message email's open pixel: who it was sent to, without naming them. */
export const openToken = (id: string, email: string) =>
  createHmac("sha256", openSecret()).update(`${id}:${email.toLowerCase()}`).digest("hex").slice(0, 32);

/** Emails a published message to the people it's for, once (claimed by `emailedAt`); how many it went to. */
async function emailPeople(id: Types.ObjectId, origin: string) {
  const m = await AnnouncementModel.findOneAndUpdate(
    { _id: id, email: true, emailedAt: null, publishedAt: { $ne: null } },
    { $set: { emailedAt: new Date() } },
    { returnDocument: "after" },
  ).lean<Doc>();
  if (!m) return 0;
  const { people } = await peopleOf(m.audience);
  const seen = new Set<string>();
  let sent = 0;
  for (const p of people) {
    const email = p.email.toLowerCase();
    if (seen.has(email)) continue;
    seen.add(email);
    try {
      await sendFowlexTemplate(
        p.email,
        emailOf(
          contentOf(m),
          p.name,
          origin,
          `${origin}/api/public/messages/opened/${String(m._id)}/${openToken(String(m._id), email)}`,
        ),
        { origin },
      );
      sent++;
    } catch (error) {
      console.error("[messages] emailing", error);
    }
  }
  await AnnouncementModel.updateOne({ _id: m._id }, { $set: { emailedTo: sent } });
  return sent;
}

/**
 * Emails the messages that have started since and asked for one (the daily job, and after
 * publishing one that starts now); how many emails went.
 */
export async function sendDueMessageEmails(origin: string, now = new Date()) {
  await connectDb();
  return asPlatform(async () => {
    const due = await AnnouncementModel.find({ ...live(now), email: true, emailedAt: null }, { _id: 1 }).lean();
    let sent = 0;
    for (const m of due) sent += await emailPeople(m._id, origin);
    return sent;
  });
}

/** An email's open pixel was loaded: counted once per person. */
export async function recordEmailOpen(id: string, token: string) {
  if (!Types.ObjectId.isValid(id) || !/^[0-9a-f]{32}$/.test(token)) return;
  await connectDb();
  try {
    await AnnouncementEmailOpenModel.create({ announcementId: id, token });
    await AnnouncementModel.updateOne({ _id: id }, { $inc: { emailsOpened: 1 } });
  } catch (e) {
    if ((e as { code?: number }).code !== 11000) throw e;
  }
}
