import mongoose, { Types } from "mongoose";
import { describe, expect, it } from "vitest";

import { duplicateDealPaymentsMigration } from "./2026-12-23-duplicate-deal-payments";
import { MIGRATIONS } from "./index";
import { setupTestDb } from "@/test/db";

setupTestDb();

const run = (dryRun = false) => duplicateDealPaymentsMigration.up({ dryRun, log: () => {} });
const payments = () => mongoose.connection.collection("billingpayments");
const subscriptions = () => mongoose.connection.collection("subscriptions");
const at = (minute: number) => new Date(Date.UTC(2026, 11, 14, 10, minute));
const monthOn = (d: Date) => new Date(d.getTime() + 31 * 86_400_000);

/** A ₦0 deal payment, as each press of Confirm recorded one. */
async function pressed(businessId: Types.ObjectId, minute: number, fields: Record<string, unknown> = {}) {
  const start = at(minute);
  const { insertedId } = await payments().insertOne({
    businessId,
    reference: `bill_${new Types.ObjectId()}`,
    kind: "subscription",
    method: "checkout",
    status: "success",
    channel: "deal",
    amountKobo: 0,
    planId: fields.planId ?? PLAN,
    interval: "monthly",
    farms: 1,
    periodStart: start,
    periodEnd: monthOn(start),
    createdAt: start,
    deletedAt: null,
    ...fields,
  });
  return insertedId;
}
const PLAN = new Types.ObjectId();

describe("the duplicate deal payments migration", () => {
  it("is listed after the subscriptions migration", () => {
    const ids = MIGRATIONS.map((m) => m.id);
    expect(ids.indexOf("2026-12-23-duplicate-deal-payments")).toBe(ids.indexOf("2026-12-22-subscriptions") + 1);
  });

  it("keeps the first of each run, removes the rest, and puts the subscription back on the first's period", async () => {
    const business = new Types.ObjectId();
    const first = await pressed(business, 0);
    await pressed(business, 1);
    const last = await pressed(business, 2);
    // A different choice is its own run; a paid one and someone else's single press stay.
    const yearly = await pressed(business, 3, { interval: "yearly" });
    const paid = await pressed(business, 4, { amountKobo: 2_687_500, channel: "card" });
    const other = new Types.ObjectId();
    const single = await pressed(other, 5);
    await subscriptions().insertMany([
      { businessId: business, status: "active", currentPeriodStart: at(2), currentPeriodEnd: monthOn(at(2)) },
      { businessId: other, status: "active", currentPeriodStart: at(5), currentPeriodEnd: monthOn(at(5)) },
    ]);

    expect(await run(true)).toEqual({ removed: 2, repointed: 1 });
    expect(await payments().countDocuments({ deletedAt: null })).toBe(6);

    expect(await run()).toEqual({ removed: 2, repointed: 1 });
    const left = (await payments().find({ deletedAt: null }).toArray()).map((p) => String(p._id)).sort();
    expect(left).toEqual([first, yearly, paid, single].map(String).sort());
    expect(await payments().findOne({ _id: last })).toMatchObject({ deletedAt: expect.any(Date) });
    const sub = (await subscriptions().findOne({ businessId: business }))!;
    expect(sub.currentPeriodStart).toEqual(at(0));
    expect(sub.currentPeriodEnd).toEqual(monthOn(at(0)));
    expect(sub.nextChargeAt).toEqual(monthOn(at(0)));
    expect((await subscriptions().findOne({ businessId: other }))!.currentPeriodStart).toEqual(at(5));

    // Again: nothing more to do.
    expect(await run()).toEqual({ removed: 0, repointed: 0 });
  });

  it("leaves a subscription alone that doesn't depend on a removed one", async () => {
    const business = new Types.ObjectId();
    await pressed(business, 0);
    await pressed(business, 1, { periodStart: null });
    await subscriptions().insertOne({ businessId: business, status: "active", currentPeriodStart: at(30) });
    expect(await run()).toEqual({ removed: 1, repointed: 0 });
    expect((await subscriptions().findOne({ businessId: business }))!.currentPeriodStart).toEqual(at(30));
  });
});
