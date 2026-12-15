import mongoose, { model, models, Schema, type Model } from "mongoose";
import { describe, expect, it } from "vitest";

import { adminAction, isRisky, logAdminEvent } from "./audit";
import { searchAudit } from "./audit-search";
import { type AdminUser, ipOf, setAdmin, withAdminContext } from "./context";
import { AdminAuditModel } from "@/models/admin-audit";
import { setupTestDb } from "@/test/db";

setupTestDb();

/** A stand-in for a plan, until plans exist (phase 3): a name and a monthly price in kobo. */
type TestPlan = { name: string; priceKobo: number };
const TestPlanModel =
  (models.TestPlan as Model<TestPlan>) ?? model("TestPlan", new Schema<TestPlan>({ name: String, priceKobo: Number }));

const ADA: AdminUser = {
  id: String(new mongoose.Types.ObjectId()),
  name: "Ada Obi",
  email: "ada@fowlex.com",
  role: "super_admin",
};
const FROM = { ip: "102.89.1.7", userAgent: "Mozilla/5.0 (test)" };
/** Runs `fn` as a console request from `admin`. */
const as = <T>(admin: AdminUser | null, fn: () => Promise<T>) =>
  withAdminContext(FROM, async () => {
    if (admin) setAdmin(admin);
    return fn();
  });

async function changePrice(admin: AdminUser | null, reason?: string, fail = false) {
  const plan =
    (await TestPlanModel.findOne({ name: "Starter" })) ??
    (await TestPlanModel.create({ name: "Starter", priceKobo: 2_500_000 }));
  return as(admin, () =>
    adminAction(
      {
        action: "plans.edit",
        kind: "price",
        target: { type: "plan", id: plan._id },
        reason,
        before: { priceKobo: plan.priceKobo },
        after: { priceKobo: 3_000_000 },
      },
      async (session) => {
        await TestPlanModel.updateOne({ _id: plan._id }, { priceKobo: 3_000_000 }, { session });
        if (fail) throw new Error("Paystack said no");
        return plan._id;
      },
    ),
  );
}
const price = async () => (await TestPlanModel.findOne({ name: "Starter" }).lean())!.priceKobo;

describe("adminAction: the plan's check", () => {
  it("changing a plan's price writes one row with the old and new price and the reason", async () => {
    const id = await changePrice(ADA, "Prices rose with feed costs in December");
    expect(await price()).toBe(3_000_000);
    const rows = await AdminAuditModel.find().lean();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      adminName: "Ada Obi",
      adminEmail: "ada@fowlex.com",
      action: "plans.edit",
      kind: "price",
      target: { businessId: null, type: "plan", id: String(id) },
      before: { priceKobo: 2_500_000 },
      after: { priceKobo: 3_000_000 },
      reason: "Prices rose with feed costs in December",
      ip: "102.89.1.7",
      userAgent: "Mozilla/5.0 (test)",
    });
    expect(String(rows[0].adminId)).toBe(ADA.id);
  });

  it("refuses a price change without a reason of ten characters, changing nothing", async () => {
    await expect(changePrice(ADA)).rejects.toMatchObject({ status: 400, code: "reason_required", field: "reason" });
    await expect(changePrice(ADA, "   too short   ")).rejects.toMatchObject({ code: "reason_required" });
    expect(await price()).toBe(2_500_000);
    expect(await AdminAuditModel.countDocuments()).toBe(0);
  });

  it("leaves no row when the change fails, and no change without its row", async () => {
    await expect(changePrice(ADA, "Prices rose with feed costs", true)).rejects.toThrow("Paystack said no");
    expect(await price()).toBe(2_500_000);
    expect(await AdminAuditModel.countDocuments()).toBe(0);
  });

  it("refuses staff whose role can't, and nobody at all", async () => {
    await expect(changePrice({ ...ADA, role: "billing" }, "Prices rose with feed costs")).rejects.toMatchObject({
      status: 403,
    });
    await expect(changePrice(null, "Prices rose with feed costs")).rejects.toMatchObject({ status: 401 });
    expect(await price()).toBe(2_500_000);
    expect(await AdminAuditModel.countDocuments()).toBe(0);
  });
});

describe("adminAction", () => {
  it("needs no reason for an everyday change, and can work out `after` from the result", async () => {
    const businessId = new mongoose.Types.ObjectId();
    await as({ ...ADA, role: "sales" }, () =>
      adminAction(
        { action: "deal.create", target: { businessId, type: "deal" }, after: (r: { percent: number }) => r },
        async () => ({ percent: 20 }),
      ),
    );
    const [row] = await AdminAuditModel.find().lean();
    expect(row).toMatchObject({ action: "deal.create", reason: "", after: { percent: 20 }, before: null });
    expect(String(row.target!.businessId)).toBe(String(businessId));
  });

  it("knows which changes are risky", () => {
    for (const action of [
      "refund.issue",
      "data.delete",
      "wallet.correct",
      "business.suspend",
      "treasury.withdraw",
      "withdrawal.review",
      "withdrawals.freeze",
    ])
      expect(isRisky(action)).toBe(true);
    expect(isRisky("plans.edit", "price")).toBe(true);
    expect(isRisky("plans.edit", "name")).toBe(false);
    expect(isRisky("plans.edit")).toBe(false);
    expect(isRisky("deal.create")).toBe(false);
  });
});

describe("the admin audit log", () => {
  it("is append-only", async () => {
    await as(ADA, () => logAdminEvent("sign_in", ADA));
    const row = (await AdminAuditModel.findOne())!;
    await expect(AdminAuditModel.updateOne({ _id: row._id }, { reason: "edited" })).rejects.toThrow("can't be changed");
    await expect(AdminAuditModel.deleteMany({})).rejects.toThrow("can't be changed");
    await expect(AdminAuditModel.findOneAndUpdate({}, { action: "x" })).rejects.toThrow("can't be changed");
    row.reason = "edited";
    await expect(row.save()).rejects.toThrow("can't be changed");
    expect(await AdminAuditModel.countDocuments({ reason: "" })).toBe(1);
  });

  it("logs sign-in events, a failed one with the email typed", async () => {
    await as(null, () => logAdminEvent("sign_in_failed", { email: " Nobody@Fowlex.com " }, { kind: "password" }));
    const [row] = await AdminAuditModel.find().lean();
    expect(row).toMatchObject({
      adminId: null,
      adminEmail: "nobody@fowlex.com",
      action: "sign_in_failed",
      kind: "password",
    });
    expect(row.ip).toBe("102.89.1.7");
  });

  it("reads the caller's address as Vercel passes it", () => {
    expect(ipOf(new Headers({ "x-forwarded-for": "102.89.1.7, 10.0.0.1" }))).toBe("102.89.1.7");
    expect(ipOf(new Headers({ "x-real-ip": "102.89.1.8" }))).toBe("102.89.1.8");
    expect(ipOf(new Headers())).toBeNull();
  });
});

describe("searching the log", () => {
  const BO: AdminUser = {
    id: String(new mongoose.Types.ObjectId()),
    name: "Bo",
    email: "bo@fowlex.com",
    role: "billing",
  };
  async function seed() {
    const business = await mongoose.connection
      .db!.collection("businesses")
      .insertOne({ name: "Green Acres", deletedAt: null });
    const at = (day: string) => new Date(`${day}T10:00:00+01:00`);
    await AdminAuditModel.create([
      { adminId: ADA.id, adminName: "Ada", adminEmail: ADA.email, action: "sign_in", at: at("2026-12-01") },
      {
        adminId: BO.id,
        adminName: "Bo",
        adminEmail: BO.email,
        action: "refund.issue",
        target: { businessId: business.insertedId, type: "payment", id: "p1" },
        reason: "Charged twice in November",
        at: at("2026-12-10"),
      },
      { adminId: ADA.id, adminName: "Ada", adminEmail: ADA.email, action: "sign_out", at: at("2026-12-14") },
    ]);
    return String(business.insertedId);
  }

  it("finds by staff, action, business and days, newest first, with the business's name", async () => {
    const business = await seed();
    const actions = async (filters: Parameters<typeof searchAudit>[0]) =>
      (await searchAudit(filters)).rows.map((r) => r.action);
    expect(await actions({})).toEqual(["sign_out", "refund.issue", "sign_in"]);
    expect(await actions({ admin: ADA.id })).toEqual(["sign_out", "sign_in"]);
    expect(await actions({ action: "refund.issue" })).toEqual(["refund.issue"]);
    expect(await actions({ business })).toEqual(["refund.issue"]);
    expect(await actions({ from: "2026-12-10", to: "2026-12-10" })).toEqual(["refund.issue"]);
    expect(await actions({ from: "2026-12-11" })).toEqual(["sign_out"]);
    expect(await actions({ to: "2026-12-09" })).toEqual(["sign_in"]);
    const [refund] = (await searchAudit({ business })).rows;
    expect(refund.target).toEqual({ businessId: business, businessName: "Green Acres", type: "payment", id: "p1" });
    expect(refund.admin).toEqual({ id: BO.id, name: "Bo", email: BO.email });
    expect((await searchAudit({})).limited).toBe(false);
  });

  it("refuses filters that can't be right", async () => {
    await expect(searchAudit({ admin: "nope" })).rejects.toMatchObject({ status: 400, field: "admin" });
    await expect(searchAudit({ business: "123" })).rejects.toMatchObject({ field: "business" });
    await expect(searchAudit({ action: "launch.rockets" })).rejects.toMatchObject({ field: "action" });
    await expect(searchAudit({ from: "14/12/2026" })).rejects.toMatchObject({ field: "from" });
    await expect(searchAudit({ to: "2026-13-45" })).rejects.toMatchObject({ field: "to" });
  });
});
