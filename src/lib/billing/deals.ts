import "server-only";

import { type ClientSession, Types } from "mongoose";

import { dealText, type PriceDeal } from "./price";
import { adminAction, REASON_MIN } from "@/lib/admin/audit";
import { currentAdmin } from "@/lib/admin/context";
import { HttpError } from "@/lib/auth/guard";
import { today as lagosToday } from "@/lib/dates";
import { connectDb } from "@/lib/db";
import { appOrigin, sendTemplate } from "@/lib/emails/send";
import { dealEnding } from "@/lib/emails/templates";
import { asPlatform, ALL_BUSINESSES, inBusiness } from "@/lib/tenancy/context";
import { BusinessModel } from "@/models/business";
import { DEAL_APPLIES, DEAL_KINDS, type Deal, DealModel } from "@/models/deal";
import { UserModel } from "@/models/user";

type DealDoc = Deal & { _id: Types.ObjectId };

/** A deal as the billing page and the console show it. */
export type DealView = PriceDeal & {
  id: string;
  startsAt: string;
  endsAt: string | null;
  endedAt: string | null;
  reason: string;
  byName: string;
};

const iso = (d: Date | null | undefined) => (d ? new Date(d).toISOString() : null);

export const toDealView = (d: DealDoc): DealView => ({
  id: String(d._id),
  kind: d.kind as DealView["kind"],
  value: d.value,
  applies: d.applies as DealView["applies"],
  startsAt: new Date(d.startsAt).toISOString(),
  endsAt: iso(d.endsAt),
  endedAt: iso(d.endedAt),
  reason: d.reason,
  byName: d.byName ?? "",
});

/** Days before a deal ends that the owner is told. */
export const DEAL_NOTICE_DAYS = 7;

/** The deal that counts for a business at `at`: started, not yet at its end, not ended early. */
export async function dealAt(businessId: unknown, at = new Date(), session?: ClientSession) {
  await connectDb();
  const deal = await DealModel.findOne({
    businessId: String(businessId),
    startsAt: { $lte: at },
    $and: [
      { $or: [{ endsAt: null }, { endsAt: { $gt: at } }] },
      { $or: [{ endedAt: null }, { endedAt: { $gt: at } }] },
    ],
  })
    .sort({ startsAt: -1 })
    .session(session ?? null)
    .lean<DealDoc>();
  return deal ? toDealView(deal) : null;
}

/** Every deal a business has had, newest first (the console). */
export async function dealsOf(businessId: unknown) {
  await connectDb();
  const deals = await DealModel.find({ businessId: String(businessId) })
    .sort({ startsAt: -1, _id: -1 })
    .lean<DealDoc[]>();
  return deals.map(toDealView);
}

const reasonOf = (input: unknown) => {
  const reason = typeof input === "string" ? input.trim() : "";
  if (reason.length < REASON_MIN)
    throw new HttpError(400, "reason_required", `Say why, in at least ${REASON_MIN} characters.`, "reason");
  return reason;
};

const dateOf = (input: unknown, field: string, what: string) => {
  const date = new Date(String(input));
  if (input == null || input === "" || Number.isNaN(date.getTime()))
    throw new HttpError(400, "invalid", `Choose ${what}.`, field);
  return date;
};

/** Checks a deal from the console: a 400 on the first field that's wrong. */
export function validateDeal(input: Record<string, unknown>, now = new Date()) {
  const kind = input.kind as (typeof DEAL_KINDS)[number];
  if (!DEAL_KINDS.includes(kind))
    throw new HttpError(400, "invalid", "Choose a fixed price or a percentage off.", "kind");
  const value = input.value;
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0)
    throw new HttpError(400, "invalid", "Enter the deal as a whole amount, zero or more.", "value");
  if (kind === "percent" && (value < 1 || value > 100))
    throw new HttpError(400, "invalid", "Enter a percentage from 1 to 100.", "value");
  const applies = (input.applies ?? "both") as (typeof DEAL_APPLIES)[number];
  if (!DEAL_APPLIES.includes(applies))
    throw new HttpError(400, "invalid", "Choose monthly, yearly or both.", "applies");
  const startsAt =
    input.startsAt == null || input.startsAt === "" ? now : dateOf(input.startsAt, "startsAt", "a start");
  const endsAt = input.endsAt == null || input.endsAt === "" ? null : dateOf(input.endsAt, "endsAt", "an end");
  if (endsAt && (endsAt <= startsAt || endsAt <= now))
    throw new HttpError(400, "invalid", "Choose an end after it starts, still to come, or until changed.", "endsAt");
  return { kind, value, applies, startsAt, endsAt };
}

async function businessOrNotFound(id: string) {
  await connectDb();
  const business = Types.ObjectId.isValid(id)
    ? await BusinessModel.findOne({ _id: id }, { name: 1 }).setOptions(ALL_BUSINESSES).lean()
    : null;
  if (!business) throw new HttpError(404, "not_found", "That business doesn't exist.");
  return business;
}

const snapshot = (d: DealView | null) =>
  d && { kind: d.kind, value: d.value, applies: d.applies, startsAt: d.startsAt, endsAt: d.endsAt, reason: d.reason };

/** The business's open deal (not ended early), even one whose end has passed. */
const openDeal = (businessId: string, session?: ClientSession) =>
  DealModel.findOne({ businessId, endedAt: null })
    .session(session ?? null)
    .lean<DealDoc>();

/**
 * Agrees a deal with one business from the console (deal.create), with a reason, audited. It
 * replaces any open deal: that one ends now.
 */
export async function createDeal(businessId: string, input: Record<string, unknown>) {
  const business = await businessOrNotFound(businessId);
  const reason = reasonOf(input.reason);
  const values = validateDeal(input);
  const open = await openDeal(businessId);
  const admin = currentAdmin();
  return adminAction(
    {
      action: "deal.create",
      kind: open ? "replace" : "create",
      target: { businessId: business._id, type: "deal" },
      reason,
      before: snapshot(open ? toDealView(open) : null),
      after: (d: DealView) => snapshot(d),
    },
    async (session) => {
      const now = new Date();
      if (open) await DealModel.updateOne({ _id: open._id, businessId }, { $set: { endedAt: now } }, { session });
      const [made] = await DealModel.create(
        [
          {
            ...values,
            businessId: business._id,
            reason,
            by: admin ? new Types.ObjectId(admin.id) : null,
            byName: admin?.name ?? "",
          },
        ],
        { session },
      );
      return toDealView(made.toObject() as DealDoc);
    },
  );
}

/** Ends a business's open deal now, from the console (deal.create), with a reason. */
export async function endDeal(businessId: string, input: Record<string, unknown>) {
  const business = await businessOrNotFound(businessId);
  const reason = reasonOf(input.reason);
  const open = await openDeal(businessId);
  if (!open) throw new HttpError(404, "not_found", "This business has no deal to end.");
  return adminAction(
    {
      action: "deal.create",
      kind: "end",
      target: { businessId: business._id, type: "deal", id: open._id },
      reason,
      before: snapshot(toDealView(open)),
      after: { endedAt: new Date().toISOString() },
    },
    async (session) => {
      await DealModel.updateOne({ _id: open._id, businessId }, { $set: { endedAt: new Date() } }, { session });
    },
  );
}

/** Every deal in force now, across businesses, for the console's Deals page; soonest to end first. */
export async function dealsInForce(now = new Date()) {
  return asPlatform(async () => {
    await connectDb();
    const deals = await DealModel.find({
      endedAt: null,
      startsAt: { $lte: now },
      $or: [{ endsAt: null }, { endsAt: { $gt: now } }],
    })
      .sort({ startsAt: -1 })
      .lean<DealDoc[]>();
    const names = new Map(
      (await BusinessModel.find({ _id: { $in: deals.map((d) => d.businessId) } }, { name: 1 }).lean()).map((b) => [
        String(b._id),
        b.name,
      ]),
    );
    // Those with an end first, soonest first; those until changed after.
    const end = (d: DealDoc) => (d.endsAt ? new Date(d.endsAt).getTime() : Infinity);
    return deals
      .sort((a, b) => end(a) - end(b))
      .map((d) => ({
        ...toDealView(d),
        business: { id: String(d.businessId), name: names.get(String(d.businessId)) ?? "" },
      }));
  });
}

/**
 * Daily: the owners of each business whose deal ends within a week are told, once, what it is,
 * when it ends and what they'll pay after (the billing page has the price). Returns how many
 * businesses were told.
 */
export async function sendDealEndingNotices(now = new Date(), origin = appOrigin()) {
  const soon = new Date(now.getTime() + DEAL_NOTICE_DAYS * 86_400_000);
  const due = await asPlatform(async () => {
    await connectDb();
    return DealModel.find({ endedAt: null, endNoticeSentAt: null, endsAt: { $gt: now, $lte: soon } }).lean<DealDoc[]>();
  });
  let told = 0;
  for (const deal of due)
    await inBusiness(deal.businessId, async () => {
      // Claimed first, so two runs at once tell them once.
      const claimed = await DealModel.updateOne(
        { _id: deal._id, endNoticeSentAt: null },
        { $set: { endNoticeSentAt: now } },
      );
      if (!claimed.modifiedCount) return;
      const owners = await UserModel.find(
        { businessId: deal.businessId, role: "owner", status: "active" },
        { email: 1, name: 1 },
      ).lean();
      for (const owner of owners)
        await sendTemplate(
          String(deal.businessId),
          owner.email,
          dealEnding({
            name: owner.name,
            deal: dealText(toDealView(deal)),
            endDate: lagosToday(deal.endsAt!),
            link: `${origin}/settings/billing`,
          }),
          { origin },
        ).catch((error) => console.error("[billing] deal notice", String(deal._id), error));
      told++;
    });
  return told;
}
