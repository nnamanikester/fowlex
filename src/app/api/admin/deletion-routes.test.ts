import mongoose, { Types } from "mongoose";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { POST as deletion } from "./businesses/[id]/deletion/route";
import type { AdminRole } from "@/lib/admin/permissions";
import { ADMIN_COOKIE, signAdminSession } from "@/lib/admin/session";
import { businessBilling } from "@/lib/billing/console";
import { settleBillingPayment } from "@/lib/billing/payments";
import { startCheckout } from "@/lib/billing/checkout";
import {
  DELETED_COLLECTIONS,
  deleteBusinessData,
  KEPT_ON_DELETION,
  NOTICE_DAYS,
  readOnlySince,
  scheduleDeletions,
} from "@/lib/billing/retention";
import { outbox } from "@/lib/email";
import { plansMigration } from "@/lib/migrations/2026-12-21-plans";
import { currentPlan } from "@/lib/plans/service";
import { AdminAuditModel } from "@/models/admin-audit";
import { BillingPaymentModel } from "@/models/billing-payment";
import { BusinessModel } from "@/models/business";
import { CustomerModel } from "@/models/customer";
import { DataDeletionModel } from "@/models/data-deletion";
import { ALL_MODELS } from "@/models/index";
import { PlatformSettingsModel } from "@/models/platform-settings";
import { SubscriptionModel } from "@/models/subscription";
import { makePlatformUser } from "@/test/admin";
import { actor, seatMember } from "@/test/actors";
import { setupTestDb } from "@/test/db";
import { mockPaystack } from "@/test/paystack";

const jar = vi.hoisted(() => new Map<string, string>());
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (name: string) => (jar.has(name) ? { name, value: jar.get(name) } : undefined) }),
  headers: async () => new Headers({ host: "admin.fowlex.com" }),
}));

setupTestDb();
process.env.JWT_SECRET = "test-secret-that-is-at-least-32-characters-long";

const DAY = 86_400_000;
const APP = "https://app.fowlex.com";
// Now: what staff do in the console happens now.
const NOW = new Date();
const post = (body: unknown) =>
  new Request("https://admin.fowlex.com/x", { method: "POST", body: JSON.stringify(body) });
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const db = () => mongoose.connection.db!;

beforeEach(async () => {
  jar.clear();
  outbox().length = 0;
  await plansMigration.up({ dryRun: false, log: () => {} });
});

async function signInAs(role: AdminRole) {
  const user = await makePlatformUser({ role, email: `${role}-${new Types.ObjectId()}@fowlex.com` });
  jar.set(
    ADMIN_COOKIE,
    await signAdminSession({
      adminId: user.id,
      sessionVersion: user.sessionVersion,
      authTime: Math.floor(Date.now() / 1000),
    }),
  );
}

/** Ada's business, cancelled with its period over on `ended`, with a customer on record. */
async function cancelled(ended: Date) {
  const ada = actor({ email: `ada+${new Types.ObjectId()}@f.com` });
  await seatMember(ada);
  const starter = (await currentPlan("starter"))!;
  await BusinessModel.updateOne({ _id: ada.businessId }, { name: "Harbour Birds", planId: starter.id });
  await SubscriptionModel.create({
    businessId: ada.businessId,
    planId: starter.id,
    status: "cancelled",
    statusChangedAt: ended,
    currentPeriodEnd: ended,
  });
  await CustomerModel.create({ businessId: ada.businessId, name: "Mama Chidi", type: "individual", termsDays: 0 });
  return ada;
}

describe("keeping a read-only business's data, then deleting it", () => {
  it("schedules the deletion after a year read-only, tells the owner, and waits for staff to confirm it", async () => {
    const ada = await cancelled(new Date(NOW.getTime() - 366 * DAY));
    const recent = await cancelled(new Date(NOW.getTime() - 30 * DAY));
    expect(await scheduleDeletions(NOW, APP)).toBe(1);
    expect(await scheduleDeletions(NOW, APP)).toBe(0);
    const d = (await DataDeletionModel.findOne({ businessId: ada.businessId }).lean())!;
    expect(d).toMatchObject({ status: "scheduled", open: true, businessName: "Harbour Birds" });
    expect(d.scheduledFor.getTime() - NOW.getTime()).toBe(NOTICE_DAYS * DAY);
    expect(await DataDeletionModel.countDocuments({ businessId: recent.businessId })).toBe(0);
    const notice = outbox().find((m) => m.to === ada.email)!;
    expect(notice.subject).toMatch(/^Harbour Birds's data on Fowlex is to be deleted on \d+ \w+ \d{4}$/);
    expect((await businessBilling(ada.businessId, NOW)).deletion).toMatchObject({ status: "scheduled" });

    // Not before its day, and not without staff: the job only marks it due.
    await signInAs("super_admin");
    const early = await deletion(
      post({ action: "confirm", reason: "Kept a year, as agreed", confirmName: "Harbour Birds" }),
      ctx(ada.businessId),
    );
    expect(early.status).toBe(409);
    // Its day comes.
    await DataDeletionModel.updateOne({ _id: d._id }, { scheduledFor: new Date(Date.now() - 1000) });
    await scheduleDeletions(new Date(), APP);
    expect((await DataDeletionModel.findById(d._id).lean())!.status).toBe("due");
    expect(await CustomerModel.countDocuments({ businessId: ada.businessId })).toBe(1);

    // Only with the name typed, a reason, and data.delete.
    await signInAs("billing");
    expect(
      (
        await deletion(
          post({ action: "confirm", reason: "Kept a year, as agreed", confirmName: "Harbour Birds" }),
          ctx(ada.businessId),
        )
      ).status,
    ).toBe(403);
    await signInAs("super_admin");
    expect(
      (
        await deletion(
          post({ action: "confirm", reason: "Kept a year, as agreed", confirmName: "Harbour" }),
          ctx(ada.businessId),
        )
      ).status,
    ).toBe(400);
    expect(
      (await deletion(post({ action: "confirm", reason: "short", confirmName: "Harbour Birds" }), ctx(ada.businessId)))
        .status,
    ).toBe(400);
    const res = await deletion(
      post({ action: "confirm", reason: "Kept a year, as agreed", confirmName: "Harbour Birds" }),
      ctx(ada.businessId),
    );
    expect(res.status).toBe(200);
    expect((await res.json()).deleted).toMatchObject({ customers: 1, farms: 1, users: 1, subscriptions: 1 });
    expect(await CustomerModel.countDocuments({ businessId: ada.businessId })).toBe(0);
    expect(
      await db()
        .collection("businesses")
        .findOne({ _id: new Types.ObjectId(ada.businessId) }),
    ).toMatchObject({
      status: "closed",
      deletedAt: expect.any(Date),
    });
    expect((await DataDeletionModel.findById(d._id).lean())!).toMatchObject({ status: "done", open: false });
    expect(await AdminAuditModel.findOne({ action: "data.delete", kind: "confirm" }).lean()).toMatchObject({
      reason: "Kept a year, as agreed",
    });
    // The other business is untouched.
    expect(await CustomerModel.countDocuments({ businessId: recent.businessId })).toBe(1);
    // Done: nothing open to change, and it isn't scheduled again.
    expect((await deletion(post({ action: "stop", reason: "Too late for this" }), ctx(ada.businessId))).status).toBe(
      404,
    );
  });

  it("staff stop it (data.delete) or pause and resume it (business.suspend), each with a reason", async () => {
    const ada = await cancelled(new Date(NOW.getTime() - 400 * DAY));
    await scheduleDeletions(NOW, APP);
    await signInAs("support");
    expect((await deletion(post({ action: "pause", reason: "They asked for time" }), ctx(ada.businessId))).status).toBe(
      403,
    );
    await signInAs("super_admin");
    expect((await deletion(post({ action: "pause", reason: "They asked for time" }), ctx(ada.businessId))).status).toBe(
      200,
    );
    expect((await deletion(post({ action: "pause", reason: "They asked for time" }), ctx(ada.businessId))).status).toBe(
      409,
    );
    // Paused: its day passing doesn't make it due.
    await scheduleDeletions(new Date(NOW.getTime() + 40 * DAY), APP);
    expect((await DataDeletionModel.findOne({ businessId: ada.businessId }).lean())!.status).toBe("paused");
    await DataDeletionModel.updateOne({ businessId: ada.businessId }, { scheduledFor: new Date(Date.now() - 1000) });
    const resumed = await deletion(post({ action: "resume", reason: "Talked to them, go on" }), ctx(ada.businessId));
    expect(await resumed.json()).toMatchObject({ status: "due" });
    expect(
      (await deletion(post({ action: "resume", reason: "Talked to them, go on" }), ctx(ada.businessId))).status,
    ).toBe(409);
    expect(
      (await deletion(post({ action: "nope", reason: "Talked to them, go on" }), ctx(ada.businessId))).status,
    ).toBe(400);
    expect((await deletion(post({ action: "stop", reason: "They're coming back" }), ctx(ada.businessId))).status).toBe(
      200,
    );
    expect((await DataDeletionModel.findOne({ businessId: ada.businessId }).lean())!).toMatchObject({
      status: "stopped",
      open: false,
      note: "They're coming back",
    });
    // Stopped for this time it reads only: not scheduled again.
    expect(await scheduleDeletions(new Date(NOW.getTime() + 50 * DAY), APP)).toBe(0);
    expect((await deletion(post({ action: "stop", reason: "They're coming back" }), ctx("nonsense"))).status).toBe(404);
    // Paused before its day: resumes as scheduled.
    await DataDeletionModel.create({
      businessId: ada.businessId,
      status: "paused",
      readOnlySince: NOW,
      scheduledFor: new Date(Date.now() + 10 * DAY),
    });
    expect(
      await (await deletion(post({ action: "resume", reason: "Talked to them, go on" }), ctx(ada.businessId))).json(),
    ).toMatchObject({ status: "scheduled" });
  });

  it("paying stops a deletion on its way", async () => {
    mockPaystack();
    const ada = await cancelled(new Date(NOW.getTime() - 400 * DAY));
    await scheduleDeletions(NOW, APP);
    const { reference } = await startCheckout(ada, { plan: "starter", interval: "monthly", farms: 1 }, APP);
    expect(await settleBillingPayment(reference!, NOW)).toBe("success");
    expect((await DataDeletionModel.findOne({ businessId: ada.businessId }).lean())!).toMatchObject({
      status: "stopped",
      note: "The business paid.",
    });
  });

  it("keeps a read-only business with a shorter retention, and says when it started reading only", async () => {
    await PlatformSettingsModel.create({ key: "platform", retentionDays: 30 });
    const ada = actor({ email: "ro@f.com" });
    await seatMember(ada);
    const starter = (await currentPlan("starter"))!;
    await SubscriptionModel.create({
      businessId: ada.businessId,
      planId: starter.id,
      status: "read_only",
      statusChangedAt: new Date(NOW.getTime() - 31 * DAY),
    });
    expect(await scheduleDeletions(NOW, APP)).toBe(1);
    expect(readOnlySince({ status: "active" }, NOW)).toBeNull();
    expect(readOnlySince({ status: "read_only", statusChangedAt: null }, NOW)).toBeNull();
    expect(readOnlySince({ status: "cancelled", currentPeriodEnd: new Date(NOW.getTime() + DAY) }, NOW)).toBeNull();
    expect(readOnlySince({ status: "cancelled", statusChangedAt: NOW }, NOW)).toEqual(NOW);
    expect(readOnlySince({ status: "cancelled" }, NOW)).toBeNull();
  });

  it("deletes from every collection a business owns: the frozen list covers every model", async () => {
    const owned = ALL_MODELS.filter((m) => m.schema.pathType("businessId") === "real").map((m) => m.collection.name);
    expect([...DELETED_COLLECTIONS, ...KEPT_ON_DELETION].sort()).toEqual(owned.sort());
    const ada = await cancelled(NOW);
    await BillingPaymentModel.create({ businessId: ada.businessId, reference: "bill_kept", status: "success" });
    const deleted = await deleteBusinessData(ada.businessId, NOW);
    expect(deleted).toMatchObject({ customers: 1, farms: 1 });
    for (const name of DELETED_COLLECTIONS)
      expect(
        await db()
          .collection(name)
          .countDocuments({ businessId: new Types.ObjectId(ada.businessId) }),
      ).toBe(0);
    expect(
      await db()
        .collection("billingpayments")
        .countDocuments({ businessId: new Types.ObjectId(ada.businessId) }),
    ).toBe(1);
  });
});
