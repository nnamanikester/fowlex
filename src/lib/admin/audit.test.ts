import mongoose, { model, models, Schema, type Model } from "mongoose";
import { describe, expect, it } from "vitest";

import { adminAction, isRisky, logAdminEvent } from "./audit";
import { auditDetail, searchAudit } from "./audit-search";
import { auditSentence, deviceOf, lineDiff, recordPage } from "./audit-words";
import { type AdminUser, ipOf, setAdmin, withAdminContext } from "./context";
import { withAuditContext } from "@/lib/audit/context";
import { AdminAuditModel } from "@/models/admin-audit";
import { AuditLogModel } from "@/models/audit-log";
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
    expect(await searchAudit({})).toMatchObject({ total: 3, size: 50, page: 1, next: null });
  });

  it("refuses filters that can't be right", async () => {
    await expect(searchAudit({ admin: "nope" })).rejects.toMatchObject({ status: 400, field: "admin" });
    await expect(searchAudit({ business: "123" })).rejects.toMatchObject({ field: "business" });
    await expect(searchAudit({ action: "launch.rockets" })).rejects.toMatchObject({ field: "action" });
    await expect(searchAudit({ from: "14/12/2026" })).rejects.toMatchObject({ field: "from" });
    await expect(searchAudit({ to: "2026-13-45" })).rejects.toMatchObject({ field: "to" });
    await expect(searchAudit({ cursor: "bm9wZQ" })).rejects.toMatchObject({ field: "cursor" });
    await expect(auditDetail("nope")).rejects.toMatchObject({ status: 404 });
    await expect(auditDetail(String(new mongoose.Types.ObjectId()))).rejects.toMatchObject({ status: 404 });
  });

  it("finds by record, request and words (a name, a reason, an address), and says which rows kept values", async () => {
    await seed();
    await AdminAuditModel.create({
      adminId: BO.id,
      adminName: "Bo",
      adminEmail: BO.email,
      action: "plans.edit",
      kind: "price",
      target: { type: "plan", id: "growth" },
      before: { priceKobo: 1 },
      after: { priceKobo: 2 },
      reason: "Prices (up) for 2027",
      ip: "41.58.2.9",
      requestId: "req-1",
      at: new Date("2026-12-15T10:00:00+01:00"),
    });
    const actions = async (filters: Parameters<typeof searchAudit>[0]) =>
      (await searchAudit(filters)).rows.map((r) => r.action);
    expect(await actions({ type: "payment", record: "p1" })).toEqual(["refund.issue"]);
    expect(await actions({ type: "plan" })).toEqual(["plans.edit"]);
    expect(await actions({ request: "req-1" })).toEqual(["plans.edit"]);
    expect(await actions({ q: "charged twice" })).toEqual(["refund.issue"]);
    expect(await actions({ q: "(up)" })).toEqual(["plans.edit"]);
    expect(await actions({ q: "41.58" })).toEqual(["plans.edit"]);
    expect(await actions({ q: "ADA@fowlex" })).toEqual(["sign_out", "sign_in"]);
    expect(await actions({ q: "   " })).toHaveLength(4);
    const rows = (await searchAudit({})).rows;
    expect(rows.map((r) => r.changed)).toEqual([true, false, false, false]);
    expect(rows[0]).toMatchObject({ requestId: "req-1", ip: "41.58.2.9", kind: "price" });
    expect(rows[0]).not.toHaveProperty("before");
    // Views, each with its count under the same filters.
    expect((await searchAudit({})).counts).toEqual({ all: 4, changes: 2, sign_ins: 2, risky: 2 });
    expect(await actions({ view: "sign_ins" })).toEqual(["sign_out", "sign_in"]);
    expect(await actions({ view: "changes", admin: BO.id })).toEqual(["plans.edit", "refund.issue"]);
    expect(await actions({ view: "risky" })).toEqual(["plans.edit", "refund.issue"]);
    expect(await actions({ view: "nonsense" })).toHaveLength(4);
    expect((await searchAudit({ admin: BO.id })).counts).toEqual({ all: 2, changes: 2, sign_ins: 0, risky: 2 });
  });

  it("pages by a cursor that holds as new rows arrive, or by number, with the total", async () => {
    const base = new Date("2026-12-01T10:00:00Z").getTime();
    // Two at the same moment: the id breaks the tie, so none is skipped or repeated.
    await AdminAuditModel.insertMany(
      Array.from({ length: 7 }, (_, i) => ({
        adminName: "Ada",
        adminEmail: ADA.email,
        action: "sign_in",
        kind: String(i),
        at: new Date(base + Math.min(i, 5) * 60_000),
      })),
    );
    const first = await searchAudit({ size: 3 });
    expect(first.rows.map((r) => r.kind)).toEqual(["6", "5", "4"]);
    expect(first).toMatchObject({ total: 7, size: 3 });
    expect(first.next).toBeTruthy();
    // A new row arrives: the next page still starts where the first ended.
    await AdminAuditModel.create({ adminName: "Ada", adminEmail: ADA.email, action: "sign_out", at: new Date() });
    const second = await searchAudit({ size: 3, cursor: first.next! });
    const third = await searchAudit({ size: 3, cursor: second.next! });
    const seen = [...first.rows, ...second.rows, ...third.rows].map((r) => r.kind);
    expect(seen.sort()).toEqual(["0", "1", "2", "3", "4", "5", "6"]);
    expect(third.next).toBeNull();
    expect(second.total).toBe(8);
    // By number; a size out of range is held to it.
    expect((await searchAudit({ page: 2, size: 3 })).rows.map((r) => r.kind)).toEqual(
      (await searchAudit({ size: 8 })).rows.slice(3, 6).map((r) => r.kind),
    );
    expect((await searchAudit({ size: 5000 })).size).toBe(200);
    expect((await searchAudit({ size: Number.NaN, page: Number.NaN })).size).toBe(50);
  });

  it("opens the first page of 10,000 rows in under a second", async () => {
    const base = Date.now() - 10_000 * 60_000;
    await AdminAuditModel.collection.insertMany(
      Array.from({ length: 10_000 }, (_, i) => ({
        adminId: null,
        adminName: "Ada",
        adminEmail: ADA.email,
        action: i % 2 ? "sign_in" : "plans.edit",
        kind: null,
        target: { businessId: null, type: "plan", id: `p${i % 50}` },
        before: i % 2 ? null : { priceKobo: i },
        after: null,
        reason: "",
        ip: null,
        userAgent: null,
        requestId: null,
        at: new Date(base + i * 60_000),
      })),
    );
    await AdminAuditModel.syncIndexes();
    const started = performance.now();
    const page = await searchAudit({});
    expect(performance.now() - started).toBeLessThan(1000);
    expect(page).toMatchObject({ total: 10_000, size: 50 });
    expect(page.rows).toHaveLength(50);
  }, 60_000);
});

describe("tracing", () => {
  it("gives every row one request wrote the same request id, and shows what it changed in the business", async () => {
    const plan = await TestPlanModel.create({ name: "Trace", priceKobo: 1 });
    const write = (n: number) =>
      adminAction({ action: "plans.edit", target: { type: "plan", id: plan._id }, after: { n } }, async () => n);
    await as(ADA, () =>
      withAuditContext(async () => {
        await write(1);
        await write(2);
      }),
    );
    await as(ADA, () => withAuditContext(() => write(3)));
    const rows = await AdminAuditModel.find({ "target.id": String(plan._id) })
      .sort({ at: 1, _id: 1 })
      .lean();
    expect(rows[0].requestId).toBeTruthy();
    expect(rows[1].requestId).toBe(rows[0].requestId);
    expect(rows[2].requestId).not.toBe(rows[0].requestId);
    // The business's own records that request changed, by its opId.
    await AuditLogModel.collection.insertOne({
      businessId: new mongoose.Types.ObjectId(),
      farmId: null,
      actorName: "Ada Obi",
      opId: rows[0].requestId,
      action: "update",
      model: "Subscription",
      docId: new mongoose.Types.ObjectId(),
      label: "Growth, monthly",
      changes: [{ field: "planId", before: "a", after: "b" }],
      createdAt: new Date(),
    });
    const detail = await auditDetail(String(rows[0]._id));
    expect(detail).toMatchObject({ sameRequest: 1, after: { n: 1 }, before: null, changed: true });
    expect(detail.records).toEqual([
      expect.objectContaining({
        model: "Subscription",
        label: "Growth, monthly",
        action: "update",
        fields: ["planId"],
      }),
    ]);
    // A row from before request ids: nothing to trace.
    const old = await AdminAuditModel.create({ adminName: "Ada", adminEmail: ADA.email, action: "sign_in" });
    expect(await auditDetail(String(old._id))).toMatchObject({ sameRequest: 0, records: [], requestId: null });
  });
});

describe("the log in words", () => {
  const row = (f: Partial<Parameters<typeof auditSentence>[0]> = {}) => ({
    admin: { name: "Sade Admin", email: "sade@fowlex.com" },
    action: "refund.issue",
    kind: null,
    target: { businessId: null, businessName: null, type: null, id: null },
    ...f,
  });
  it("reads each row as a sentence", () => {
    expect(auditSentence(row())).toBe("Sade Admin refunded a payment");
    expect(
      auditSentence(
        row({ kind: "two_step", target: { businessId: "b1", businessName: "Harbour Birds", type: null, id: null } }),
      ),
    ).toBe("Sade Admin refunded a payment (two step) for Harbour Birds");
    expect(auditSentence(row({ target: { businessId: "b1", businessName: null, type: null, id: null } }))).toBe(
      "Sade Admin refunded a payment for a business no longer here",
    );
    expect(auditSentence(row({ admin: { name: "", email: "who@x.ng" }, action: "sign_in_failed" }))).toBe(
      "who@x.ng failed to sign in",
    );
    expect(auditSentence(row({ admin: { name: "", email: "" }, action: "launch" }))).toBe("Someone launch");
    expect(auditSentence(row({ action: "plans.edit", kind: "billing_rules" }))).toBe(
      "Sade Admin changed the billing settings",
    );
    expect(auditSentence(row({ action: "messages.send", kind: "publish" }))).toBe("Sade Admin published a message");
    expect(auditSentence(row({ action: "passkey_refused" }))).toBe(
      "Sade Admin's passkey was refused (it may have been copied)",
    );
  });
  it("marks only the lines that changed between before and after", () => {
    const lines = (v: unknown) => JSON.stringify(v, null, 2).split("\n");
    const before = lines({ graceDays: 7, retryDays: [1, 3, 5], retentionDays: 365 });
    const after = lines({ graceDays: 10, retryDays: [1, 3, 6], retentionDays: 365 });
    const { removed, added } = lineDiff(before, after);
    expect([...removed].map((i) => before[i].trim())).toEqual(['"graceDays": 7,', "5"]);
    expect([...added].map((i) => after[i].trim())).toEqual(['"graceDays": 10,', "6"]);
    // A field added at the end: only it, not the comma it gives the line before.
    const grown = lineDiff(lines({ a: 1 }), lines({ a: 1, b: 2 }));
    expect([...grown.removed]).toEqual([]);
    expect([...grown.added]).toEqual([2]);
    // Nothing before: every line after is new; nothing after: every line before went.
    expect([...lineDiff([], ["x", "y"]).added]).toEqual([0, 1]);
    expect([...lineDiff(["x"], []).removed]).toEqual([0]);
  });

  it("names the device, and where a record opens", () => {
    const ua = (s: string) => deviceOf(s);
    expect(ua("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/131.0 Safari/537.36")).toBe(
      "Chrome on macOS",
    );
    expect(ua("Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit Version/18.1 Safari/604.1")).toBe(
      "Safari on iOS",
    );
    expect(ua("Mozilla/5.0 (Windows NT 10.0) Chrome/131.0 Safari/537.36 Edg/131.0")).toBe("Edge on Windows");
    expect(ua("Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko Firefox/133.0")).toBe("Firefox on Linux");
    expect(ua("Mozilla/5.0 (Linux; Android 14) Chrome/131.0 Mobile Safari/537.36 OPR/85")).toBe("Opera on Android");
    expect(ua("curl/8.0")).toBeNull();
    expect(ua("Something Windows")).toBe("Windows");
    expect(deviceOf(null)).toBeNull();
    expect(recordPage("business", "b1")).toBe("/businesses/b1");
    expect(recordPage("support_request", "s1")).toBe("/support/s1");
    expect(recordPage("staff", "u1")).toBe("/staff/u1");
    expect(recordPage("announcement", "m1")).toBe("/messages/m1");
    expect(recordPage("help_article", "h1")).toBe("/help/h1");
    expect(recordPage("platform_settings", "platform")).toBe("/settings");
    expect(recordPage("fee_schedule", "NG:NGN")).toBe("/settings?section=fees");
    expect(recordPage("plan", "growth")).toBeNull();
    expect(recordPage(null, "x")).toBeNull();
  });
});
