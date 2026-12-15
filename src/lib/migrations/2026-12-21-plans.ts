import mongoose, { type Types } from "mongoose";

import type { Migration } from "./runner";

/** The features in every plan, and the rest, as they were when the first plans were seeded. */
const CORE = ["broilers", "stock", "expenses", "sales", "invoices", "reports"];
const GROWTH = [...CORE, "online_payments", "payroll", "contracts", "analytics", "recurring", "layers", "branding"];
const EVERYTHING = [...GROWTH, "hatchery", "what_if", "audit_log", "priority_support"];
const TRIAL = { on: true, days: 14, cardNeeded: false };

/**
 * The first plans, frozen here as they were sold at launch (later changes are made in the console,
 * and make new versions). Money in kobo; null is unlimited.
 */
export const FIRST_PLANS = [
  {
    key: "starter",
    name: "Starter",
    description: "One farm and the essentials: batches, stock, expenses, sales, invoices and reports.",
    monthlyKobo: 2_500_000,
    yearlyKobo: 25_000_000,
    farmsIncluded: 1,
    extraFarmKobo: null,
    limits: { farms: 1, team: 5, houses: 10, active_batches: 10 },
    features: CORE,
    trial: TRIAL,
    public: true,
    sortOrder: 1,
    isDefault: true,
  },
  {
    key: "growth",
    name: "Growth",
    description: "Two farms, online payments, payroll, contracts, analytics, layers and your own colours.",
    monthlyKobo: 6_000_000,
    yearlyKobo: 60_000_000,
    farmsIncluded: 2,
    extraFarmKobo: 2_000_000,
    limits: { farms: null, team: 15, houses: 40, active_batches: 40 },
    features: GROWTH,
    trial: TRIAL,
    public: true,
    sortOrder: 2,
    isDefault: false,
  },
  {
    key: "pro",
    name: "Pro",
    description: "Five farms and everything Fowlex does, hatchery and what-if planner included.",
    monthlyKobo: 12_000_000,
    yearlyKobo: 120_000_000,
    farmsIncluded: 5,
    extraFarmKobo: 1_500_000,
    limits: { farms: null, team: null, houses: null, active_batches: null },
    features: EVERYTHING,
    trial: TRIAL,
    public: true,
    sortOrder: 3,
    isDefault: false,
  },
  {
    key: "enterprise",
    name: "Enterprise",
    description: "By arrangement: unlimited everything, priced by deal.",
    monthlyKobo: 0,
    yearlyKobo: 0,
    farmsIncluded: null,
    extraFarmKobo: null,
    limits: { farms: null, team: null, houses: null, active_batches: null },
    features: EVERYTHING,
    trial: { on: false, days: 0, cardNeeded: false },
    public: false,
    sortOrder: 4,
    isDefault: false,
  },
];

/**
 * The first plans (Starter, Growth, Pro and the hidden Enterprise), seeded only into a database
 * that has none, so a deploy brings them with no manual step and a re-run never doubles them.
 * Then every business without a plan goes on the current Pro: they keep every feature they have
 * today (Fowlex Farms among them).
 */
export const plansMigration: Migration = {
  id: "2026-12-21-plans",
  description: "Seed the first plans, and put every business without one on Pro",
  async up({ dryRun, log }) {
    const plans = mongoose.connection.collection("plans");
    const businesses = mongoose.connection.collection("businesses");
    const seed = (await plans.countDocuments({})) === 0;
    log(seed ? `${dryRun ? "Would seed" : "Seeding"} ${FIRST_PLANS.length} plans` : "Plans exist already: none seeded");
    if (seed && !dryRun) {
      const now = new Date();
      await plans.insertMany(
        FIRST_PLANS.map((p) => ({ ...p, version: 1, current: true, createdBy: null, createdAt: now, updatedAt: now })),
      );
    }
    const pro = await plans.findOne<{ _id: Types.ObjectId }>({ key: "pro", current: true }, { projection: { _id: 1 } });
    const without = { $or: [{ planId: null }, { planId: { $exists: false } }] };
    // In a dry run of a database with no plans yet, Pro is only about to exist. Plans kept from
    // before with no Pro among them: the businesses stay on the default plan.
    const count = pro || (seed && dryRun) ? await businesses.countDocuments(without) : 0;
    log(`${dryRun ? "Would put" : "Putting"} ${count} businesses without a plan on Pro`);
    if (!dryRun && pro && count) await businesses.updateMany(without, { $set: { planId: pro._id } });
    return { plansSeeded: seed ? FIRST_PLANS.length : 0, businessesOnPro: count };
  },
};
