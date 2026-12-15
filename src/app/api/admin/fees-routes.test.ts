import { beforeEach, describe, expect, it, vi } from "vitest";

import { GET, PATCH } from "./settings/fees/route";
import type { AdminRole } from "@/lib/admin/permissions";
import { ADMIN_COOKIE, signAdminSession } from "@/lib/admin/session";
import { plansMigration } from "@/lib/migrations/2026-12-21-plans";
import { defaultSchedule } from "@/lib/money/charges";
import { chargesForBusiness, feeSchedule } from "@/lib/money/schedule";
import { currentPlan } from "@/lib/plans/service";
import { AdminAuditModel } from "@/models/admin-audit";
import { BusinessModel } from "@/models/business";
import { actor } from "@/test/actors";
import { makePlatformUser } from "@/test/admin";
import { setupTestDb } from "@/test/db";

const jar = vi.hoisted(() => new Map<string, string>());
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (name: string) => (jar.has(name) ? { name, value: jar.get(name) } : undefined) }),
  headers: async () => new Headers({ host: "admin.fowlex.com" }),
}));

setupTestDb();
process.env.JWT_SECRET = "test-secret-that-is-at-least-32-characters-long";
beforeEach(() => jar.clear());

const NG = { countryCode: "NG", currency: "NGN" };
const N = (naira: number) => naira * 100;
const farm = actor();

const patch = (body: unknown) =>
  PATCH(new Request("https://admin.fowlex.com/api/settings/fees", { method: "PATCH", body: JSON.stringify(body) }));

async function signInAs(role: AdminRole) {
  const user = await makePlatformUser({ role, email: `${role}@fowlex.com` });
  jar.set(
    ADMIN_COOKIE,
    await signAdminSession({
      adminId: user.id,
      sessionVersion: user.sessionVersion,
      authTime: Math.floor(Date.now() / 1000),
    }),
  );
}

/** Nigeria's schedule as Paystack publishes it, as the console sends it back. */
const SCHEDULE = () => {
  const s = defaultSchedule(NG);
  return { ...s, fowlex: {} as Record<string, unknown> };
};

describe("the fee schedule in the console", () => {
  it("reads Paystack's published schedule and every plan, until changed", async () => {
    await plansMigration.up({ dryRun: false, log: () => {} });
    await signInAs("super_admin");
    const { schedules, plans } = await (await GET()).json();
    expect(schedules).toEqual([defaultSchedule(NG)]);
    expect(plans.map((p: { key: string }) => p.key)).toEqual(["starter", "growth", "pro", "enterprise"]);
  });

  it("changing a rate, or who pays Paystack's fee, changes the charges worked out from then on, audited with a reason", async () => {
    await plansMigration.up({ dryRun: false, log: () => {} });
    const growth = (await currentPlan("growth"))!;
    await BusinessModel.updateOne({ _id: farm.businessId }, { $set: { planId: growth.id } });
    // As Fowlex's Paystack is set: the customer pays Paystack's fee on top, the farm gets the bill.
    expect(await chargesForBusiness(farm.businessId, "payment", N(50_000))).toMatchObject({
      feePaidBy: "customer",
      paystackFee: 86_295,
      fowlexCharge: 0,
      net: N(50_000),
      total: 5_086_295,
    });
    await signInAs("super_admin");
    const res = await patch({
      reason: "Paystack raised its local rate",
      schedule: {
        ...SCHEDULE(),
        feePaidBy: "business",
        payment: { percentBps: 200, flatMinor: N(100), flatFromMinor: N(2_500), capMinor: N(2_000) },
        fowlex: {
          growth: { payment: { percentBps: 50, flatMinor: 0 }, payout: { percentBps: 0, flatMinor: N(20) } },
        },
      },
    });
    expect(res.status).toBe(200);
    // The business pays it now: 2% + ₦100 = ₦1,100 to Paystack; 0.5% = ₦250 to Fowlex.
    expect(await chargesForBusiness(farm.businessId, "payment", N(50_000))).toMatchObject({
      feePaidBy: "business",
      total: N(50_000),
      paystackFee: N(1_100),
      fowlexCharge: N(250),
      net: N(48_650),
    });
    expect(await chargesForBusiness(farm.businessId, "payout", N(10_000))).toMatchObject({
      paystackFee: N(25),
      fowlexCharge: N(20),
      total: N(10_045),
    });
    const audit = await AdminAuditModel.find({ action: "plans.edit", kind: "fee_schedule" }).lean();
    expect(audit).toEqual([
      expect.objectContaining({
        reason: "Paystack raised its local rate",
        target: expect.objectContaining({ type: "fee_schedule", id: "NG:NGN" }),
        before: expect.objectContaining({
          feePaidBy: "customer",
          payment: expect.objectContaining({ percentBps: 150 }),
        }),
        after: expect.objectContaining({
          feePaidBy: "business",
          payment: expect.objectContaining({ percentBps: 200 }),
        }),
      }),
    ]);
    // Saved again, it replaces the country's schedule rather than adding another.
    await patch({ reason: "Back to Paystack's own rate", schedule: SCHEDULE() });
    expect(await feeSchedule(NG)).toEqual(defaultSchedule(NG));
    expect((await chargesForBusiness(farm.businessId, "payment", N(50_000))).net).toBe(N(50_000));
  });

  it("asks why when the body isn't JSON at all", async () => {
    await signInAs("super_admin");
    const res = await PATCH(
      new Request("https://admin.fowlex.com/api/settings/fees", { method: "PATCH", body: "not json" }),
    );
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe("reason_required");
  });

  it("is for plans.edit only", async () => {
    await signInAs("billing");
    expect((await GET()).status).toBe(403);
    expect((await patch({ reason: "Trying my luck here", schedule: SCHEDULE() })).status).toBe(403);
  });

  const bands = (b: unknown) => ({ ...SCHEDULE(), transfer: b });
  it.each([
    [{ reason: "short", schedule: SCHEDULE() }, "reason"],
    [{ schedule: { ...SCHEDULE(), countryCode: "GH", currency: "GHS" } }, undefined],
    [{ schedule: { ...SCHEDULE(), payment: { ...SCHEDULE().payment, percentBps: 10_001 } } }, "payment"],
    [{ schedule: { ...SCHEDULE(), payment: { ...SCHEDULE().payment, flatMinor: 1.5 } } }, "payment"],
    [{ schedule: { ...SCHEDULE(), feePaidBy: "fowlex" } }, "feePaidBy"],
    [{ schedule: bands([{ upToMinor: 5, feeMinor: 1 }]) }, "transfer"],
    [{ schedule: bands("none") }, "transfer"],
    [{ schedule: { ...SCHEDULE(), fowlex: { "Not a plan": {} } } }, "fowlex"],
    [{ schedule: { ...SCHEDULE(), fowlex: { growth: { payment: { percentBps: -1 } } } } }, "fowlex.growth.payment"],
    [{ schedule: { ...SCHEDULE(), fowlex: { growth: { payout: { flatMinor: 2.5 } } } } }, "fowlex.growth.payout"],
  ])("refuses %j", async (body, field) => {
    await signInAs("super_admin");
    const res = await patch({ reason: "A good enough reason", ...body });
    expect(res.status).toBe(400);
    expect((await res.json()).error.field).toBe(field);
  });

  it("keeps Fowlex's charge at nothing for a plan with no rates given", async () => {
    await signInAs("super_admin");
    await patch({ reason: "Starter pays nothing extra", schedule: { ...SCHEDULE(), fowlex: { starter: {} } } });
    expect((await feeSchedule(NG)).fowlex).toEqual({
      starter: { payment: { percentBps: 0, flatMinor: 0 }, payout: { percentBps: 0, flatMinor: 0 } },
    });
    // A business on no plan pays no Fowlex charge.
    expect((await chargesForBusiness(farm.businessId, "payout", N(1_000))).fowlexCharge).toBe(0);
  });
});
