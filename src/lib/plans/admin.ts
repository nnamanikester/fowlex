import "server-only";

import { Types } from "mongoose";

import { createPlan, listPlans, type PlanView, subscribersOf, termsDiffer, updatePlan, validatePlan } from "./service";
import { adminAction, REASON_MIN } from "@/lib/admin/audit";
import { currentAdmin } from "@/lib/admin/context";
import { HttpError } from "@/lib/auth/guard";
import { connectDb } from "@/lib/db";
import { ALL_BUSINESSES } from "@/lib/tenancy/context";
import { BusinessModel } from "@/models/business";
import { PlanModel } from "@/models/plan";
import { SubscriptionModel } from "@/models/subscription";

/** What happens to businesses on a plan when a change to its terms makes a new version. */
export const MOVES = ["now", "renewal", "never"] as const;
export type Move = (typeof MOVES)[number];

const reasonOf = (input: unknown) => {
  const reason = typeof input === "string" ? input.trim() : "";
  if (reason.length < REASON_MIN)
    throw new HttpError(400, "reason_required", `Say why, in at least ${REASON_MIN} characters.`, "reason");
  return reason;
};

const priceChanged = (a: PlanView, b: Pick<PlanView, "monthlyKobo" | "yearlyKobo" | "extraFarmKobo">) =>
  a.monthlyKobo !== b.monthlyKobo || a.yearlyKobo !== b.yearlyKobo || a.extraFarmKobo !== b.extraFarmKobo;

/** Every plan for the console: its current version, in order, with how many businesses are on it. */
export async function plansForConsole() {
  const plans = await listPlans();
  await connectDb();
  const counts = await BusinessModel.aggregate<{ _id: string; n: number }>([
    { $match: { planId: { $ne: null } } },
    { $lookup: { from: "plans", localField: "planId", foreignField: "_id", as: "plan" } },
    { $unwind: "$plan" },
    { $group: { _id: "$plan.key", n: { $sum: 1 } } },
  ]).option(ALL_BUSINESSES);
  const on = new Map(counts.map((c) => [c._id, c.n]));
  return plans.map((p) => ({ ...p, businesses: on.get(p.key) ?? 0 }));
}

/**
 * What saving `input` over the plan `key` would do, before it's saved: whether it makes a new
 * version, and the businesses on the plan (any version), who'd be offered a move.
 */
export async function previewEdit(key: string, input: Record<string, unknown>) {
  const values = validatePlan(input);
  await connectDb();
  const current = (await listPlans()).find((p) => p.key === key);
  if (!current) throw new HttpError(404, "not_found", "That plan doesn't exist.");
  const businesses = await subscribersOf(key);
  // On the current version, or set to move to it at renewal.
  const onCurrent =
    businesses.some((b) => b.planId === current.id) ||
    !!(await BusinessModel.exists({ pendingPlanId: current.id }).setOptions(ALL_BUSINESSES));
  return {
    newVersion: onCurrent && termsDiffer(current, { ...current, ...values }),
    businesses: businesses.map(({ id, name, version }) => ({ id, name, version })),
  };
}

/** Adds a plan from the console (plans.edit), audited with its reason. */
export async function addPlan(input: Record<string, unknown>) {
  const reason = reasonOf(input.reason);
  validatePlan((input.plan ?? {}) as Record<string, unknown>);
  const admin = currentAdmin();
  return adminAction(
    {
      action: "plans.edit",
      kind: "create",
      target: { type: "plan" },
      reason,
      after: (p: PlanView) => p,
    },
    (session) => createPlan((input.plan ?? {}) as Record<string, unknown>, { by: admin?.id ?? null, session }),
  );
}

/**
 * Saves a change to the plan `key` from the console (plans.edit), with a reason. A change to its
 * terms on a plan businesses are on makes a new version; `move` says what happens to them:
 * - `now`: every business on an older version moves to the new one at once;
 * - `renewal`: each is marked to move at its next renewal (Business.pendingPlanId; billing
 *   applies it when it renews, src/lib/billing/renewals.ts);
 * - `never`: they stay on the version they're on.
 * A price change is a risky change: logged as `plans.edit:price`.
 */
export async function editPlan(key: string, input: Record<string, unknown>) {
  const reason = reasonOf(input.reason);
  const move = (input.move ?? "never") as Move;
  if (!MOVES.includes(move)) throw new HttpError(400, "invalid", "Choose when businesses move.", "move");
  const plan = (input.plan ?? {}) as Record<string, unknown>;
  const values = validatePlan(plan);
  const before = (await listPlans()).find((p) => p.key === key);
  if (!before) throw new HttpError(404, "not_found", "That plan doesn't exist.");
  const admin = currentAdmin();
  return adminAction(
    {
      action: "plans.edit",
      kind: priceChanged(before, values) ? "price" : "edit",
      target: { type: "plan", id: key },
      reason,
      before,
      after: (r: { plan: PlanView; moved: number; versioned: boolean }) => ({ ...r.plan, move, moved: r.moved }),
    },
    async (session) => {
      const { plan: saved, versioned } = await updatePlan(key, plan, { by: admin?.id ?? null, session });
      let moved = 0;
      if (versioned && move !== "never") {
        const older = await PlanModel.find({ key, _id: { $ne: new Types.ObjectId(saved.id) } }, { _id: 1 })
          .session(session)
          .lean();
        const filter = { planId: { $in: older.map((p) => p._id) } };
        const update =
          move === "now"
            ? { planId: new Types.ObjectId(saved.id), pendingPlanId: null }
            : { pendingPlanId: new Types.ObjectId(saved.id) };
        moved = (await BusinessModel.updateMany(filter, update, { session }).setOptions(ALL_BUSINESSES)).modifiedCount;
        // Moved now: their subscriptions (billing's source for the plan) move with them.
        if (move === "now")
          await SubscriptionModel.updateMany(filter, { planId: new Types.ObjectId(saved.id) }, { session }).setOptions(
            ALL_BUSINESSES,
          );
      }
      return { plan: saved, versioned, moved };
    },
  );
}

/** Shows a plan on the sign-up and pricing pages, or hides it (plans.edit), with a reason. */
export async function setShown(key: string, input: Record<string, unknown>) {
  const reason = reasonOf(input.reason);
  if (typeof input.public !== "boolean") throw new HttpError(400, "invalid", "Choose shown or hidden.", "public");
  const shown = input.public;
  return adminAction(
    {
      action: "plans.edit",
      kind: shown ? "show" : "hide",
      target: { type: "plan", id: key },
      reason,
      after: { public: shown },
    },
    async (session) => {
      const changed = await PlanModel.updateOne({ key, current: true }, { public: shown }, { session });
      if (!changed.matchedCount) throw new HttpError(404, "not_found", "That plan doesn't exist.");
    },
  );
}

/** Puts the plans in this order (their keys, first to last), with a reason. */
export async function reorderPlans(input: Record<string, unknown>) {
  const reason = reasonOf(input.reason);
  const keys = Array.isArray(input.keys) ? input.keys.filter((k): k is string => typeof k === "string") : [];
  const current = await listPlans();
  if (keys.length !== current.length || current.some((p) => !keys.includes(p.key)))
    throw new HttpError(400, "invalid", "Put every plan in the order, once.", "keys");
  return adminAction(
    {
      action: "plans.edit",
      kind: "order",
      target: { type: "plan" },
      reason,
      before: current.map((p) => p.key),
      after: keys,
    },
    async (session) => {
      for (const [i, key] of keys.entries())
        await PlanModel.updateOne({ key, current: true }, { sortOrder: i + 1 }, { session });
    },
  );
}
