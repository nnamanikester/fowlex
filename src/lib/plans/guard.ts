import "server-only";

import { allows, entitlementsOf } from "./entitlements";
import { type FeatureKey, FEATURES, type LimitKey } from "./features";
import { switchedOn } from "./paused";
import { PAUSED_MESSAGE, type PlatformFeatureKey } from "./switches";
import { HttpError, requireSession } from "@/lib/auth/guard";
import { connectDb } from "@/lib/db";
import { currentBusiness } from "@/lib/tenancy/context";
import { BatchModel } from "@/models/batch";
import { FarmModel } from "@/models/farm";
import { HouseModel } from "@/models/house";
import { InviteModel } from "@/models/invite";
import { UserModel } from "@/models/user";

/** A business's plan doesn't include a feature. */
export const featureLocked = (feature: FeatureKey) =>
  new HttpError(
    403,
    "feature_locked",
    `${FEATURES[feature].label} isn't in your plan. ${FEATURES[feature].description}`,
    undefined,
    { feature },
  );

/**
 * Fowlex has paused a feature for every business (Settings → Features): upgrading wouldn't help,
 * so it says so, calmly, and that nothing recorded is lost.
 */
export const featurePaused = (feature: FeatureKey | PlatformFeatureKey) =>
  new HttpError(403, "feature_paused", PAUSED_MESSAGE, undefined, { feature });

/**
 * For API routes, after requireSession() (or inBusiness for a public page): a 403
 * `feature_locked`, naming the feature, unless the business's plan (with its overrides) includes
 * it; `feature_paused` when Fowlex has paused it for everyone, whatever the plan. Nothing is lost
 * when a feature locks or pauses: its records stay, and come back with it.
 */
export async function requireFeature(feature: FeatureKey, businessId: unknown = currentBusiness()) {
  const entitlements = await entitlementsOf(businessId == null ? null : String(businessId));
  if (!allows(entitlements, feature))
    throw entitlements.paused.includes(feature) ? featurePaused(feature) : featureLocked(feature);
  return entitlements;
}

/**
 * Like requireFeature, but also lets through a feature Fowlex has paused for everyone (Settings →
 * Features): for a business getting at what's already its own while the rest waits, i.e. its
 * wallet's money (seeing it, the statement, and withdrawing it with its bank account, PIN and
 * code). While it's paused any business gets through: what's in its wallet is its own, whatever its
 * plan. Otherwise it's requireFeature's answer for a plan without it (`feature_locked`).
 */
export async function requireFeatureOrPaused(feature: FeatureKey, businessId: unknown = currentBusiness()) {
  const entitlements = await entitlementsOf(businessId == null ? null : String(businessId));
  if (!allows(entitlements, feature) && !entitlements.paused.includes(feature)) throw featureLocked(feature);
  return entitlements;
}

/** For a part of Fowlex no plan sells (the market): a 403 `feature_paused` while it's switched off. */
export async function requireSwitchedOn(feature: PlatformFeatureKey) {
  if (!(await switchedOn(feature))) throw featurePaused(feature);
}

/** The signed-in person, when their business's plan includes `feature` (the customer portal). */
export async function requireSessionWith(feature: FeatureKey) {
  const user = await requireSession();
  await requireFeature(feature, user.businessId);
  return user;
}

/** Whether a business's plan includes `feature` (for a page, a job or a public page). */
export async function hasFeature(businessId: unknown, feature: FeatureKey) {
  return allows(await entitlementsOf(businessId == null ? null : String(businessId)), feature);
}

/** How many of what a limit counts the business has now. */
export async function countOf(key: LimitKey, businessId: string, { email }: { email?: string } = {}) {
  await connectDb();
  switch (key) {
    case "farms":
      return FarmModel.countDocuments({ businessId, status: "active" });
    case "houses":
      return HouseModel.countDocuments({ businessId, status: { $ne: "retired" } });
    case "active_batches":
      return BatchModel.countDocuments({ businessId, status: { $in: ["active", "selling"] } });
    case "team": {
      // People in it, and invites still waiting (an invite to the same email is replaced).
      const [members, waiting] = await Promise.all([
        UserModel.countDocuments({ businessId, status: "active", role: { $ne: "customer" } }),
        InviteModel.countDocuments({
          businessId,
          role: { $ne: "customer" },
          acceptedAt: null,
          revokedAt: null,
          expiresAt: { $gt: new Date() },
          ...(email && { email: { $ne: email } }),
        }),
      ]);
      return members + waiting;
    }
  }
}

const UNITS: Record<LimitKey, [string, string]> = {
  farms: ["farm", "farms"],
  team: ["person", "people"],
  houses: ["house", "houses"],
  active_batches: ["active batch", "active batches"],
};
const amount = (key: LimitKey, n: number) => `${n.toLocaleString("en-NG")} ${UNITS[key][n === 1 ? 0 : 1]}`;

/** A business is at its plan's limit. */
export const limitReached = (key: LimitKey, limit: number, count: number) =>
  new HttpError(
    403,
    "limit_reached",
    `Your plan allows ${amount(key, limit)}, and you have ${count.toLocaleString("en-NG")}. See plans for more.`,
    undefined,
    { limit: key, max: limit, count },
  );

/**
 * Where something a plan counts is made (a farm, an invite, a house, a batch going active): a 403
 * `limit_reached`, with the limit and the count now, when one more would go over it.
 */
export async function requireLimit(
  key: LimitKey,
  businessId: unknown = currentBusiness(),
  options: { email?: string } = {},
) {
  const id = businessId == null ? null : String(businessId);
  const limit = (await entitlementsOf(id)).limits[key];
  if (limit == null || !id) return;
  const count = await countOf(key, id, options);
  if (count + 1 > limit) throw limitReached(key, limit, count);
}
