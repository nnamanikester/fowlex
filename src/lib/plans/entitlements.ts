import { cache } from "react";

import { FEATURE_KEYS, type FeatureKey, isFeature, isLimit, type Limits, UNLIMITED } from "./features";
import { pausedFeatures } from "./paused";
import { planOf, type PlanView } from "./service";
import { connectDb } from "@/lib/db";
import { FeatureOverrideModel } from "@/models/feature-override";

/** One change Fowlex's staff made to what a business may use, as the console and the app show it. */
export type OverrideView = {
  id: string;
  kind: "feature" | "limit";
  key: string;
  on: boolean | null;
  value: number | null;
  reason: string;
  byName: string;
  endsAt: string | null;
  setAt: string;
};

/**
 * What a business may use: its plan's features and limits, then any overrides on top. `extras`
 * are the features it has that its plan doesn't include (switched on for it), shown as included.
 */
export type Entitlements = {
  plan: Pick<PlanView, "id" | "key" | "name" | "version"> | null;
  features: FeatureKey[];
  limits: Limits;
  extras: FeatureKey[];
  /** Features its plan includes that were switched off for it. */
  removed: FeatureKey[];
  /**
   * Features Fowlex has paused for every business (Settings → Features): never in `features`,
   * whatever the plan or an override says. A check that finds one answers `feature_paused`.
   */
  paused: FeatureKey[];
  overrides: OverrideView[];
  /** No plans exist anywhere (a fresh database, a test): everything is allowed, nothing limited. */
  everything: boolean;
};

export const toOverrideView = (o: {
  _id: unknown;
  kind: string;
  key: string;
  on?: boolean | null;
  value?: number | null;
  reason: string;
  byName?: string | null;
  endsAt?: Date | null;
  updatedAt?: Date;
  createdAt?: Date;
}): OverrideView => ({
  id: String(o._id),
  kind: o.kind as OverrideView["kind"],
  key: o.key,
  on: o.on ?? null,
  value: o.value ?? null,
  reason: o.reason,
  byName: o.byName ?? "",
  endsAt: o.endsAt ? o.endsAt.toISOString() : null,
  setAt: (o.updatedAt ?? o.createdAt ?? new Date(0)).toISOString(),
});

/** The overrides still in force for a business: those with no end, or an end still to come. */
export async function activeOverrides(businessId: unknown, now = new Date()) {
  await connectDb();
  const rows = await FeatureOverrideModel.find({
    businessId: String(businessId),
    $or: [{ endsAt: null }, { endsAt: { $gt: now } }],
  })
    .sort({ key: 1 })
    .lean();
  return rows.map(toOverrideView);
}

/**
 * Works out what a business may use, fresh: its plan version (or the default plan while it has
 * none), then its overrides that haven't ended, then Fowlex-wide pauses, which win over both.
 *
 * With no plans in the database at all (a fresh database, and every test that doesn't make
 * some), everything is allowed and nothing is limited, so nothing is locked before plans exist.
 * A business that finds no plan while others exist (no default set) is treated the same way.
 */
export async function workOutEntitlements(businessId: unknown, now = new Date()): Promise<Entitlements> {
  const [plan, switchedOff] = await Promise.all([businessId ? planOf(businessId) : null, pausedFeatures()]);
  const paused = FEATURE_KEYS.filter((k) => (switchedOff as string[]).includes(k));
  if (!plan)
    return {
      plan: null,
      features: FEATURE_KEYS.filter((k) => !paused.includes(k)),
      limits: { ...UNLIMITED },
      extras: [],
      removed: [],
      paused,
      overrides: [],
      everything: true,
    };
  const overrides = await activeOverrides(businessId, now);
  const features = new Set<FeatureKey>(plan.features);
  const limits: Limits = { ...plan.limits };
  for (const o of overrides) {
    if (o.kind === "feature" && isFeature(o.key)) {
      if (o.on) features.add(o.key);
      else features.delete(o.key);
    }
    if (o.kind === "limit" && isLimit(o.key)) limits[o.key] = o.value;
  }
  const has = FEATURE_KEYS.filter((k) => features.has(k) && !paused.includes(k));
  return {
    plan: { id: plan.id, key: plan.key, name: plan.name, version: plan.version },
    features: has,
    limits,
    extras: has.filter((k) => !plan.features.includes(k)),
    removed: plan.features.filter((k) => !features.has(k)),
    paused,
    overrides,
    everything: false,
  };
}

/** What a business may use, once per request (a page's render, an API call). */
export const entitlementsOf = cache((businessId: string | null) => workOutEntitlements(businessId));

/** Whether what a business may use includes `feature`. */
export const allows = (entitlements: Pick<Entitlements, "features">, feature: FeatureKey) =>
  entitlements.features.includes(feature);
