import { type ClientSession, Types } from "mongoose";

import { FEATURE_KEYS, type FeatureKey, CORE_FEATURES, isFeature, type Limits } from "./features";
import { pausedFeatures } from "./paused";
import { HttpError } from "@/lib/auth/guard";
import { connectDb, withTransaction } from "@/lib/db";
import { ALL_BUSINESSES } from "@/lib/tenancy/context";
import { BusinessModel } from "@/models/business";
import { type Plan, PlanModel } from "@/models/plan";
import { SubscriptionModel } from "@/models/subscription";

/** One version of a plan, as the app and the console read it. Money in kobo. */
export type PlanView = {
  id: string;
  key: string;
  version: number;
  name: string;
  description: string;
  monthlyKobo: number;
  yearlyKobo: number;
  /** What a year saves against twelve months, in whole percent (0 when it saves nothing). */
  yearlySavingPercent: number;
  /** Farms the price covers; null for unlimited. */
  farmsIncluded: number | null;
  /** The price of each farm beyond those included; null when the plan can't add farms. */
  extraFarmKobo: number | null;
  limits: Limits;
  features: FeatureKey[];
  trial: { on: boolean; days: number; cardNeeded: boolean };
  public: boolean;
  sortOrder: number;
  isDefault: boolean;
  current: boolean;
  createdAt: string | null;
  /** When it was retired (offered to nobody new); null while it's in use. */
  archivedAt: string | null;
};

/** What makes a plan: everything the console edits. */
export type PlanInput = Omit<
  PlanView,
  "id" | "version" | "yearlySavingPercent" | "current" | "createdAt" | "key" | "archivedAt"
> & {
  key?: string;
};

/** What a business pays and gets: changing any of these on a plan with businesses makes a new version. */
const TERMS = ["monthlyKobo", "yearlyKobo", "farmsIncluded", "extraFarmKobo", "limits", "features"] as const;

type PlanDoc = Plan & { _id: Types.ObjectId; createdAt?: Date };

/** What a year saves against paying monthly, in whole percent. */
export const yearlySaving = (monthlyKobo: number, yearlyKobo: number) =>
  monthlyKobo > 0 && yearlyKobo < monthlyKobo * 12 ? Math.round((1 - yearlyKobo / (monthlyKobo * 12)) * 100) : 0;

/**
 * The farms limit a plan's farms make: the farms included, unless more can be bought (then extra
 * farms are billed, phase 4, and not refused), or unlimited.
 */
export const farmsLimit = (farmsIncluded: number | null, extraFarmKobo: number | null) =>
  farmsIncluded == null || extraFarmKobo != null ? null : farmsIncluded;

const limitOf = (value: number | null | undefined) => (value == null ? null : value);

export function toPlanView(plan: PlanDoc): PlanView {
  return {
    id: String(plan._id),
    key: plan.key,
    version: plan.version,
    name: plan.name,
    description: plan.description ?? "",
    monthlyKobo: plan.monthlyKobo,
    yearlyKobo: plan.yearlyKobo,
    yearlySavingPercent: yearlySaving(plan.monthlyKobo, plan.yearlyKobo),
    farmsIncluded: limitOf(plan.farmsIncluded),
    extraFarmKobo: limitOf(plan.extraFarmKobo),
    limits: {
      farms: limitOf(plan.limits?.farms),
      team: limitOf(plan.limits?.team),
      houses: limitOf(plan.limits?.houses),
      active_batches: limitOf(plan.limits?.active_batches),
    },
    // In catalog order, core features always among them.
    features: FEATURE_KEYS.filter((k) => CORE_FEATURES.includes(k) || (plan.features ?? []).includes(k)),
    trial: { on: !!plan.trial?.on, days: plan.trial?.days ?? 0, cardNeeded: !!plan.trial?.cardNeeded },
    public: plan.public !== false,
    sortOrder: plan.sortOrder ?? 0,
    isDefault: !!plan.isDefault,
    current: !!plan.current,
    createdAt: plan.createdAt ? plan.createdAt.toISOString() : null,
    archivedAt: plan.archivedAt ? new Date(plan.archivedAt).toISOString() : null,
  };
}

const kobo = (value: unknown, field: string, what: string) => {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0)
    throw new HttpError(400, "invalid_plan", `Enter ${what} as a whole amount, zero or more.`, field);
  return value;
};
const countOrNull = (value: unknown, field: string, what: string, min = 0) => {
  if (value == null || value === "") return null;
  if (typeof value !== "number" || !Number.isInteger(value) || value < min)
    throw new HttpError(
      400,
      "invalid_plan",
      `Enter ${what} as a whole number${min ? ` from ${min}` : ""}, or leave it unlimited.`,
      field,
    );
  return value;
};

/** Checks what the console sent, and gives the plan's fields; a 400 on the first field that's wrong. */
export function validatePlan(input: Record<string, unknown>): Omit<PlanInput, "key"> {
  const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");
  const name = text(input.name);
  if (!name) throw new HttpError(400, "invalid_plan", "Give the plan a name.", "name");
  if (name.length > 60) throw new HttpError(400, "invalid_plan", "Keep the name under 60 characters.", "name");
  const description = text(input.description);
  if (description.length > 300)
    throw new HttpError(400, "invalid_plan", "Keep the description under 300 characters.", "description");
  const monthlyKobo = kobo(input.monthlyKobo, "monthlyKobo", "the monthly price");
  const yearlyKobo = kobo(input.yearlyKobo, "yearlyKobo", "the yearly price");
  const farmsIncluded = countOrNull(input.farmsIncluded, "farmsIncluded", "the farms included", 1);
  const extraFarmKobo =
    input.extraFarmKobo == null || input.extraFarmKobo === ""
      ? null
      : kobo(input.extraFarmKobo, "extraFarmKobo", "the price of an extra farm");
  const limits = (input.limits ?? {}) as Record<string, unknown>;
  const features = Array.isArray(input.features) ? input.features : [];
  const unknown = features.find((f) => !isFeature(f));
  if (unknown !== undefined)
    throw new HttpError(400, "invalid_plan", `There's no feature called ${String(unknown)}.`, "features");
  const trial = (input.trial ?? {}) as Record<string, unknown>;
  const trialOn = trial.on === true;
  const days = trialOn ? countOrNull(trial.days, "trial.days", "the trial's days", 1) : 0;
  if (trialOn && (days == null || days > 365))
    throw new HttpError(400, "invalid_plan", "Enter the trial's days, from 1 to 365.", "trial.days");
  return {
    name,
    description,
    monthlyKobo,
    yearlyKobo,
    farmsIncluded,
    extraFarmKobo,
    limits: {
      farms: farmsLimit(farmsIncluded, extraFarmKobo),
      team: countOrNull(limits.team, "limits.team", "the team limit", 1),
      houses: countOrNull(limits.houses, "limits.houses", "the houses limit"),
      active_batches: countOrNull(limits.active_batches, "limits.active_batches", "the active batches limit"),
    },
    features: FEATURE_KEYS.filter((k) => CORE_FEATURES.includes(k) || features.includes(k)),
    trial: { on: trialOn, days: days ?? 0, cardNeeded: trialOn && trial.cardNeeded === true },
    public: input.public !== false,
    sortOrder: typeof input.sortOrder === "number" && Number.isFinite(input.sortOrder) ? input.sortOrder : 0,
    isDefault: input.isDefault === true,
  };
}

/** A plan key from its name: "Pro farms" → "pro-farms". */
export const keyFrom = (name: string) =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .replace(/^[^a-z]+/, "")
    .slice(0, 40) || "plan";

/** Every plan's current version, in the order they're shown. */
export async function listPlans(): Promise<PlanView[]> {
  await connectDb();
  const plans = await PlanModel.find({ current: true }).sort({ sortOrder: 1, monthlyKobo: 1 }).lean<PlanDoc[]>();
  return plans.map(toPlanView);
}

/** One version of a plan, by its id; null when there's none. */
export async function planById(id: unknown, session?: ClientSession): Promise<PlanView | null> {
  if (!Types.ObjectId.isValid(String(id))) return null;
  await connectDb();
  const plan = await PlanModel.findById(String(id))
    .session(session ?? null)
    .lean<PlanDoc>();
  return plan ? toPlanView(plan) : null;
}

/** The version of `key` new businesses get; null when there's no such plan. */
export async function currentPlan(key: string, session?: ClientSession): Promise<PlanView | null> {
  await connectDb();
  const plan = await PlanModel.findOne({ key, current: true })
    .session(session ?? null)
    .lean<PlanDoc>();
  return plan ? toPlanView(plan) : null;
}

/** The plan a new business gets: the current default version; null while no plans exist. */
export async function defaultPlan(session?: ClientSession): Promise<PlanView | null> {
  await connectDb();
  const plan = await PlanModel.findOne({ current: true, isDefault: true })
    .session(session ?? null)
    .lean<PlanDoc>();
  return plan ? toPlanView(plan) : null;
}

/** Whether there are any plans at all (a fresh database has none). */
export async function anyPlans(): Promise<boolean> {
  await connectDb();
  return !!(await PlanModel.exists({}));
}

/** The businesses on any version of the plan `key`, by name. */
export async function subscribersOf(key: string, session?: ClientSession) {
  await connectDb();
  const versions = await PlanModel.find({ key }, { _id: 1, version: 1 })
    .session(session ?? null)
    .lean();
  if (!versions.length) return [];
  const versionOf = new Map(versions.map((v) => [String(v._id), v.version]));
  const businesses = await BusinessModel.find(
    { planId: { $in: versions.map((v) => v._id) } },
    { name: 1, slug: 1, planId: 1 },
  )
    .setOptions(ALL_BUSINESSES)
    .sort({ name: 1 })
    .session(session ?? null)
    .lean();
  return businesses.map((b) => ({
    id: String(b._id),
    name: b.name,
    slug: b.slug,
    planId: String(b.planId),
    version: versionOf.get(String(b.planId)) ?? 0,
  }));
}

/** Only one current plan is the default: making one so takes it off the others. */
async function keepOneDefault(id: Types.ObjectId, session: ClientSession) {
  await PlanModel.updateMany({ _id: { $ne: id }, current: true, isDefault: true }, { isDefault: false }, { session });
}

/** Adds a plan (its first version). Its key comes from its name unless given; a taken key is a 409. */
export async function createPlan(
  input: Record<string, unknown>,
  { by = null, session }: { by?: string | null; session?: ClientSession } = {},
): Promise<PlanView> {
  const values = validatePlan(input);
  const key = typeof input.key === "string" && input.key.trim() ? keyFrom(input.key) : keyFrom(values.name);
  const run = async (s: ClientSession) => {
    if (await PlanModel.exists({ key }).session(s))
      throw new HttpError(409, "plan_taken", "There's already a plan with that name.", "name");
    const [plan] = await PlanModel.create([{ ...values, key, version: 1, current: true, createdBy: by }], {
      session: s,
    });
    if (values.isDefault) await keepOneDefault(plan._id, s);
    return toPlanView(plan.toObject() as PlanDoc);
  };
  await connectDb();
  return session ? run(session) : withTransaction(run);
}

/** Whether two plans differ in what a business pays or gets. */
export const termsDiffer = (a: Pick<PlanView, (typeof TERMS)[number]>, b: Pick<PlanView, (typeof TERMS)[number]>) =>
  TERMS.some((field) => JSON.stringify(a[field]) !== JSON.stringify(b[field]));

/**
 * Edits the plan `key`. A change to what businesses pay or get (prices, farms, limits, features),
 * on a plan any business is on, makes a new version: those businesses keep the version they're on
 * (until they're moved), and new businesses get the new one. Anything else
 * (its name, description, trial, whether it's shown, its place), or any change to a plan nobody is
 * on yet, is made to the current version in place.
 */
export async function updatePlan(
  key: string,
  input: Record<string, unknown>,
  { by = null, session }: { by?: string | null; session?: ClientSession } = {},
): Promise<{ plan: PlanView; previous: PlanView; versioned: boolean }> {
  const values = validatePlan(input);
  const run = async (s: ClientSession) => {
    const current = await PlanModel.findOne({ key, current: true }).session(s).lean<PlanDoc>();
    if (!current) throw new HttpError(404, "not_found", "That plan doesn't exist.");
    const previous = toPlanView(current);
    // On it, or set to move to it at renewal: either way, its terms are promised to someone.
    const onIt = await BusinessModel.exists({ $or: [{ planId: current._id }, { pendingPlanId: current._id }] })
      .setOptions(ALL_BUSINESSES)
      .session(s);
    const versioned = !!onIt && termsDiffer(previous, { ...previous, ...values });
    let id = current._id;
    if (versioned) {
      await PlanModel.updateOne({ _id: current._id }, { current: false, isDefault: false }, { session: s });
      const [made] = await PlanModel.create(
        [{ ...values, key, version: current.version + 1, current: true, createdBy: by }],
        { session: s },
      );
      id = made._id;
    } else await PlanModel.updateOne({ _id: current._id }, values, { session: s, runValidators: true });
    if (values.isDefault) await keepOneDefault(id, s);
    const plan = toPlanView((await PlanModel.findById(id).session(s).lean<PlanDoc>())!);
    return { plan, previous, versioned };
  };
  await connectDb();
  return session ? run(session) : withTransaction(run);
}

/**
 * Puts a business on one version of a plan: its subscription's plan (billing's source, when it
 * has one) and Business.planId (the copy entitlements read), together.
 */
export async function assignPlan(businessId: unknown, planId: unknown, session?: ClientSession) {
  await connectDb();
  const plan = await planById(planId, session);
  if (!plan) throw new HttpError(404, "not_found", "That plan doesn't exist.");
  const id = new Types.ObjectId(plan.id);
  await SubscriptionModel.updateOne({ businessId: String(businessId) }, { planId: id }, { session });
  await BusinessModel.updateOne({ _id: String(businessId) }, { planId: id }, { session });
  return plan;
}

/**
 * The plan version a business is on; the current default when it has none yet; null when no plans
 * exist at all.
 */
export async function planOf(businessId: unknown, session?: ClientSession): Promise<PlanView | null> {
  await connectDb();
  const business = await BusinessModel.findOne({ _id: String(businessId) }, { planId: 1 })
    .setOptions(ALL_BUSINESSES)
    .session(session ?? null)
    .lean();
  const own = business?.planId ? await planById(business.planId, session) : null;
  return own ?? (await defaultPlan(session));
}

/** A plan as sign-up and the pricing page show it: no ids, no versions, the trial only when there is one. */
export type PublicPlan = Pick<
  PlanView,
  | "key"
  | "name"
  | "description"
  | "monthlyKobo"
  | "yearlyKobo"
  | "yearlySavingPercent"
  | "farmsIncluded"
  | "extraFarmKobo"
  | "limits"
  | "features"
  | "isDefault"
> & { trial: { days: number; cardNeeded: boolean } | null };

/**
 * The plans offered to the public (sign-up and the marketing pages, later): every shown plan's
 * current version, in order, read fresh, so a change in the console shows at once. A feature
 * Fowlex has paused for everyone (Settings → Features) isn't offered.
 */
export async function publicPlans(): Promise<PublicPlan[]> {
  const [plans, paused] = await Promise.all([listPlans(), pausedFeatures()]);
  return plans
    .filter((p) => p.public)
    .map((p) => ({
      key: p.key,
      name: p.name,
      description: p.description,
      monthlyKobo: p.monthlyKobo,
      yearlyKobo: p.yearlyKobo,
      yearlySavingPercent: p.yearlySavingPercent,
      farmsIncluded: p.farmsIncluded,
      extraFarmKobo: p.extraFarmKobo,
      limits: p.limits,
      features: p.features.filter((f) => !(paused as string[]).includes(f)),
      isDefault: p.isDefault,
      trial: p.trial.on ? { days: p.trial.days, cardNeeded: p.trial.cardNeeded } : null,
    }));
}
