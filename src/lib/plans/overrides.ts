import "server-only";

import { Types } from "mongoose";

import { type OverrideView, toOverrideView, workOutEntitlements } from "./entitlements";
import { FEATURES, isFeature, isLimit } from "./features";
import { planOf } from "./service";
import { adminAction, REASON_MIN } from "@/lib/admin/audit";
import { currentAdmin } from "@/lib/admin/context";
import { HttpError } from "@/lib/auth/guard";
import { connectDb } from "@/lib/db";
import { ALL_BUSINESSES } from "@/lib/tenancy/context";
import { BusinessModel } from "@/models/business";
import { FeatureOverrideModel } from "@/models/feature-override";
import { PlanModel } from "@/models/plan";

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Businesses for the console's list, by name (`q` searches names), each with its plan. */
export async function listBusinesses({ q = "", limit = 100 }: { q?: string; limit?: number } = {}) {
  await connectDb();
  const search = q.trim();
  const rows = await BusinessModel.find(search ? { name: { $regex: escape(search), $options: "i" } } : {}, {
    name: 1,
    slug: 1,
    status: 1,
    planId: 1,
    createdAt: 1,
  })
    .setOptions(ALL_BUSINESSES)
    .sort({ name: 1 })
    .limit(limit)
    .lean();
  const plans = await PlanModel.find(
    { _id: { $in: rows.map((r) => r.planId).filter(Boolean) } },
    { name: 1, version: 1 },
  ).lean();
  const planName = new Map(plans.map((p) => [String(p._id), { name: p.name, version: p.version }]));
  return rows.map((b) => ({
    id: String(b._id),
    name: b.name,
    slug: b.slug,
    status: b.status,
    plan: b.planId ? (planName.get(String(b.planId)) ?? null) : null,
    createdAt: b.createdAt ? new Date(b.createdAt).toISOString() : null,
  }));
}

async function businessOrNotFound(id: string) {
  await connectDb();
  const business = Types.ObjectId.isValid(id)
    ? await BusinessModel.findOne({ _id: id }, { name: 1, slug: 1, status: 1, planId: 1 })
        .setOptions(ALL_BUSINESSES)
        .lean()
    : null;
  if (!business) throw new HttpError(404, "not_found", "That business doesn't exist.");
  return business;
}

/** One business for the console: who it is, what it may use and every override on it (ended ones too). */
export async function businessFeatures(id: string) {
  const business = await businessOrNotFound(id);
  const [entitlements, plan, overrides] = await Promise.all([
    workOutEntitlements(id),
    planOf(id),
    FeatureOverrideModel.find({ businessId: id }).sort({ key: 1 }).lean(),
  ]);
  const now = Date.now();
  return {
    business: { id, name: business.name, slug: business.slug, status: business.status },
    entitlements,
    /** What the plan alone gives, before any override. */
    planFeatures: plan?.features ?? entitlements.features,
    planLimits: plan?.limits ?? entitlements.limits,
    overrides: overrides.map((o) => ({ ...toOverrideView(o), ended: !!o.endsAt && o.endsAt.getTime() <= now })),
  };
}

export type BusinessFeatures = Awaited<ReturnType<typeof businessFeatures>>;

const snapshot = (o: OverrideView | null) =>
  o && { kind: o.kind, key: o.key, on: o.on, value: o.value, endsAt: o.endsAt, reason: o.reason };

/**
 * Switches a feature on or off for one business, or sets one of its limits, on top of its plan:
 * `{ key, on }` or `{ key, value }` (null for unlimited), with a reason and an end (`endsAt`, null
 * until changed). Replaces any override already on that key. Staff with features.override only.
 */
export async function setOverride(businessId: string, input: Record<string, unknown>) {
  const business = await businessOrNotFound(businessId);
  const key = input.key;
  const reason = typeof input.reason === "string" ? input.reason.trim() : "";
  if (!isFeature(key) && !isLimit(key)) throw new HttpError(400, "invalid", "Choose a feature or a limit.", "key");
  if (isFeature(key) && FEATURES[key].core)
    throw new HttpError(400, "invalid", `${FEATURES[key].label} is in every plan.`, "key");
  if (reason.length < REASON_MIN)
    throw new HttpError(400, "reason_required", `Say why, in at least ${REASON_MIN} characters.`, "reason");
  const kind = isFeature(key) ? "feature" : "limit";
  if (kind === "feature" && typeof input.on !== "boolean")
    throw new HttpError(400, "invalid", "Choose on or off.", "on");
  const value = input.value == null || input.value === "" ? null : input.value;
  if (kind === "limit" && value !== null && !(typeof value === "number" && Number.isInteger(value) && value >= 0))
    throw new HttpError(400, "invalid", "Enter a whole number, or leave it unlimited.", "value");
  let endsAt: Date | null = null;
  if (input.endsAt != null && input.endsAt !== "") {
    endsAt = new Date(String(input.endsAt));
    if (Number.isNaN(endsAt.getTime()) || endsAt.getTime() <= Date.now())
      throw new HttpError(400, "invalid", "Choose an end date still to come, or until changed.", "endsAt");
  }
  const existing = await FeatureOverrideModel.findOne({ businessId, key }).lean();
  const before = existing ? toOverrideView(existing) : null;
  const admin = currentAdmin();
  const fields: Record<string, unknown> = {
    kind,
    on: kind === "feature" ? (input.on as boolean) : null,
    value: kind === "limit" ? (value as number | null) : null,
    reason,
    by: admin ? new Types.ObjectId(admin.id) : null,
    byName: admin?.name ?? "",
    endsAt,
  };
  return adminAction(
    {
      action: "features.override",
      kind: existing ? "replace" : "set",
      target: { businessId: business._id, type: "feature_override", id: key },
      reason,
      before: snapshot(before),
      after: (o: OverrideView) => snapshot(o),
    },
    async (session) => {
      if (existing) {
        const doc = await FeatureOverrideModel.findOne({ _id: existing._id }).session(session);
        doc!.set(fields);
        await doc!.save({ session });
        return toOverrideView(doc!.toObject());
      }
      const made = new FeatureOverrideModel({ ...fields, businessId: business._id, key });
      await made.save({ session });
      return toOverrideView(made.toObject());
    },
  );
}

/** Takes an override off: the business is back to what its plan says for that key. */
export async function removeOverride(businessId: string, key: string, reasonInput: unknown) {
  const business = await businessOrNotFound(businessId);
  const reason = typeof reasonInput === "string" ? reasonInput.trim() : "";
  if (reason.length < REASON_MIN)
    throw new HttpError(400, "reason_required", `Say why, in at least ${REASON_MIN} characters.`, "reason");
  const existing = isFeature(key) || isLimit(key) ? await FeatureOverrideModel.findOne({ businessId, key }) : null;
  if (!existing) throw new HttpError(404, "not_found", "There's no override on that.");
  await adminAction(
    {
      action: "features.override",
      kind: "remove",
      target: { businessId: business._id, type: "feature_override", id: key },
      reason,
      before: snapshot(toOverrideView(existing.toObject())),
      after: null,
    },
    async (session) => {
      existing.deletedAt = new Date();
      await existing.save({ session });
    },
  );
}
