import mongoose, { Types } from "mongoose";
import { describe, expect, it } from "vitest";

import { businessDirectory, inView } from "./businesses";
import { companyMetrics } from "./metrics";
import { periodRange } from "@/lib/analytics/period";
import { listSubscriptions } from "@/lib/billing/admin";
import { createBusiness, createFarm } from "@/lib/businesses/service";
import { createPlan } from "@/lib/plans/service";
import { BusinessModel } from "@/models/business";
import { setupTestDb } from "@/test/db";

setupTestDb();

const NOW = new Date("2026-12-16T10:00:00Z");
const DAY = 86_400_000;
const ago = (days: number) => new Date(NOW.getTime() - days * DAY);
const db = () => mongoose.connection;

async function plan() {
  return createPlan({
    name: "Growth",
    monthlyKobo: 5_000_000,
    yearlyKobo: 50_000_000,
    farmsIncluded: 2,
    extraFarmKobo: null,
    limits: { team: 20, houses: 50, active_batches: 50 },
    features: [],
  });
}

async function business(
  name: string,
  { status = "active", charges = [] as string[], subscription = {} as Record<string, unknown> } = {},
) {
  const growth = (await db().collection("plans").findOne({ name: "Growth" }))!;
  const b = await createBusiness({ name });
  await BusinessModel.updateOne({ _id: b._id }, { planId: growth._id, status });
  await db()
    .collection("subscriptions")
    .insertOne({
      businessId: b._id,
      planId: growth._id,
      interval: "monthly",
      farmsPaidFor: 1,
      status: "active",
      createdAt: ago(100),
      deletedAt: null,
      ...subscription,
    });
  // Charges, oldest first.
  for (const [i, s] of charges.entries())
    await db()
      .collection("billingpayments")
      .insertOne({
        businessId: b._id,
        reference: `${name}-${i}`,
        kind: "subscription",
        status: s,
        planId: growth._id,
        amountKobo: 5_000_000,
        createdAt: ago(90 - i * 30),
        deletedAt: null,
      });
  return b._id as Types.ObjectId;
}
const person = (businessId: Types.ObjectId, name: string, role = "owner", status = "active", createdAt = ago(50)) =>
  db()
    .collection("users")
    .insertOne({
      businessId,
      accountId: new Types.ObjectId(),
      name,
      email: `${name.toLowerCase().replace(/\s/g, ".")}@farm.ng`,
      role,
      status,
      createdAt,
      deletedAt: null,
    });
const activity = (
  businessId: Types.ObjectId,
  daysAgo: number,
  n: number,
  actorId: Types.ObjectId | null = new Types.ObjectId(),
) =>
  db()
    .collection("auditlogs")
    .insertMany(
      Array.from({ length: n }, () => ({
        businessId,
        actorId,
        action: "update",
        model: "DailyLog",
        docId: new Types.ObjectId(),
        createdAt: ago(daysAgo),
      })),
    );

describe("the console's businesses list (plan step 7.2)", () => {
  it("counts past due one way: the dashboard's number is the Businesses view's and the Subscriptions filter's", async () => {
    await plan();
    // Being chased to pay: in its retries, or its grace days after them.
    const due = await business("In Retries", { charges: ["success", "failed"], subscription: { status: "past_due" } });
    const grace = await business("In Grace", { charges: ["failed"], subscription: { status: "grace" } });
    // Its last charge failed but it's active (paid by transfer since): a health flag, not past due.
    const flagged = await business("Failed Last", { charges: ["success", "failed"] });
    await business("Always Paid", { charges: ["success", "success"] });
    await business("Never Charged");

    const view = await businessDirectory({ view: "past_due" }, NOW);
    expect(view.rows.map((r) => r.id).sort()).toEqual([String(due), String(grace)].sort());
    expect(view.counts).toMatchObject({ past_due: 2, all: 5 });

    const subscriptions = await listSubscriptions({ status: "past_due" });
    expect(subscriptions.rows.map((r) => r.businessId).sort()).toEqual([String(due), String(grace)].sort());
    expect(subscriptions.counts.past_due).toBe(2);
    // Grace on its own still filters to grace alone.
    expect((await listSubscriptions({ status: "grace" })).rows.map((r) => r.businessId)).toEqual([String(grace)]);

    const { attention } = await companyMetrics(periodRange("last-30", "2026-12-16"), NOW);
    expect(attention.pastDue).toBe(view.counts.past_due);

    const all = (await businessDirectory({}, NOW)).rows;
    expect(all.find((r) => r.id === String(flagged))).toMatchObject({
      lastCharge: "failed",
      health: ["payment_failing"],
    });
  });

  it("lists each with its owner, plan, subscription, farms, people, activity, monthly amount and health", async () => {
    await plan();
    const harbour = await business("Harbour Birds", {
      charges: ["success"],
      subscription: { status: "trialing", trialEndsAt: new Date("2026-12-30T09:00:00Z") },
    });
    await person(harbour, "Chika Eze", "owner", "active", ago(80));
    await person(harbour, "Emeka Eze", "owner");
    await person(harbour, "Bola Staff", "staff");
    await person(harbour, "Gone Staff", "staff", "disabled");
    await person(harbour, "Grill Lounge", "customer");
    await createFarm(harbour, { name: "Harbour Farm" });
    // A closed farm isn't counted.
    const closed = await createFarm(harbour, { name: "Old Farm" });
    await mongoose.connection.collection("farms").updateOne({ _id: closed._id }, { $set: { status: "closed" } });
    // Busy before, quiet lately: use falling.
    await activity(harbour, 20, 10);
    await activity(harbour, 3, 2);
    // A job's work isn't someone using it.
    await activity(harbour, 1, 5, null);

    const steady = await business("Steady Farm", { charges: ["success"] });
    await activity(steady, 20, 4);
    await activity(steady, 2, 4);

    const { rows } = await businessDirectory({}, NOW);
    const row = rows.find((r) => r.name === "Harbour Birds")!;
    expect(row).toMatchObject({
      owner: { name: "Chika Eze", email: "chika.eze@farm.ng" },
      plan: { name: "Growth", version: 1 },
      subscription: { status: "trialing", interval: "monthly", trialEndsAt: "2026-12-30T09:00:00.000Z", paused: false },
      // Its one open farm.
      farms: 1,
      people: 3,
      lastActiveAt: ago(3).toISOString(),
      lastCharge: "paid",
      health: ["use_falling"],
      mrrKobo: 0,
    });
    const steadyRow = rows.find((r) => r.name === "Steady Farm")!;
    expect(steadyRow).toMatchObject({ health: [], mrrKobo: 5_000_000, owner: null, people: 0 });
    expect(rows.map((r) => r.name)).toEqual(["Harbour Birds", "Steady Farm"]);
  });

  it("searches by name, short name, owner or email; filters by view, plan and status; counts each view", async () => {
    await plan();
    const harbour = await business("Harbour Birds");
    await person(harbour, "Chika Eze");
    await business("Green Acres", { status: "suspended" });
    await business("Late Payers", { subscription: { status: "grace" } });
    await business("Trying Out", { subscription: { status: "trialing" } });

    const names = async (q: Parameters<typeof businessDirectory>[0]) =>
      (await businessDirectory(q, NOW)).rows.map((r) => r.name);
    expect(await names({ q: "harb" })).toEqual(["Harbour Birds"]);
    expect(await names({ q: "chika" })).toEqual(["Harbour Birds"]);
    expect(await names({ q: "chika.eze@" })).toEqual(["Harbour Birds"]);
    expect(await names({ q: "green-acres" })).toEqual(["Green Acres"]);
    expect(await names({ q: ".*" })).toEqual([]);
    expect(await names({ view: "suspended" })).toEqual(["Green Acres"]);
    expect(await names({ view: "trialing" })).toEqual(["Trying Out"]);
    // In grace: its payments are failing, so it's at risk.
    expect(await names({ view: "at_risk" })).toEqual(["Late Payers"]);
    expect(await names({ status: "grace" })).toEqual(["Late Payers"]);
    expect(await names({ view: "past_due" })).toEqual(["Late Payers"]);
    expect(await names({ plan: "Growth" })).toHaveLength(4);
    expect(await names({ plan: "Starter" })).toEqual([]);
    expect(await names({ view: "nonsense" })).toHaveLength(4);
    const { counts, plans } = await businessDirectory({}, NOW);
    expect(counts).toEqual({ all: 4, past_due: 1, trialing: 1, at_risk: 1, suspended: 1 });
    expect(plans).toEqual(["Growth"]);
  });

  it("knows a business is in use from its people's sign-ins as well as what they do", async () => {
    await plan();
    const signedIn = await business("Signs In");
    const accountId = new Types.ObjectId();
    await db()
      .collection("accounts")
      .insertOne({ _id: accountId, email: "ada@farm.ng", name: "Ada", lastLoginAt: ago(2) });
    await db()
      .collection("users")
      .insertOne({
        businessId: signedIn,
        accountId,
        name: "Ada",
        email: "ada@farm.ng",
        role: "owner",
        status: "active",
        createdAt: ago(30),
        deletedAt: null,
      });
    // Something done a week ago; the sign-in two days ago is later.
    await activity(signedIn, 7, 1);
    const both = await business("Both");
    await activity(both, 1, 1);
    await business("Unused");

    const rows = (await businessDirectory({}, NOW)).rows;
    expect(rows.find((r) => r.name === "Signs In")!.lastActiveAt).toBe(ago(2).toISOString());
    expect(rows.find((r) => r.name === "Both")!.lastActiveAt).toBe(ago(1).toISOString());
    expect(rows.find((r) => r.name === "Unused")!.lastActiveAt).toBeNull();
  });

  it("lists a business with no plan or subscription yet", async () => {
    await createBusiness({ name: "Just Started" });
    const [row] = (await businessDirectory()).rows;
    expect(row).toMatchObject({ plan: null, subscription: null, lastCharge: null, lastActiveAt: null, mrrKobo: 0 });
    expect(inView(row, "trialing")).toBe(false);
  });
});
