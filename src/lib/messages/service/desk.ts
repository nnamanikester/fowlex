import "server-only";

import { Types } from "mongoose";

import { type MessageContent } from "../content";
import { HttpError } from "@/lib/auth/guard";
import { connectDb } from "@/lib/db";
import { ALL_BUSINESSES, asPlatform } from "@/lib/tenancy/context";
import { AnnouncementModel, AnnouncementReceiptModel, AUDIENCE_PEOPLE, AUDIENCES } from "@/models/announcement";
import { BusinessModel } from "@/models/business";
import { FarmModel } from "@/models/farm";
import { PlanModel } from "@/models/plan";

import { peopleOf } from "./audience";
import { type Audience, type Doc, type MessageState, contentOf, iso, live, stateOf } from "./state";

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
