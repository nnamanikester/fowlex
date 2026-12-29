import "server-only";

import { Types } from "mongoose";

import { type AppMessage } from "../content";
import type { CurrentUser } from "@/lib/auth/current-user";
import { HttpError } from "@/lib/auth/guard";
import { connectDb } from "@/lib/db";
import { planOf } from "@/lib/plans/service";
import { ALL_BUSINESSES } from "@/lib/tenancy/context";
import { AnnouncementModel, AnnouncementReceiptModel } from "@/models/announcement";
import { FarmModel } from "@/models/farm";

import { type Doc, contentOf, live } from "./state";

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
