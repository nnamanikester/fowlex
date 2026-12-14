import { beforeEach, describe, expect, it, vi } from "vitest";

import { POST as extend } from "./businesses/[id]/trial/route";
import type { AdminRole } from "@/lib/admin/permissions";
import { ADMIN_COOKIE, signAdminSession } from "@/lib/admin/session";
import { subscriptionOf } from "@/lib/billing/subscriptions";
import { createBusiness } from "@/lib/businesses/service";
import { plansMigration } from "@/lib/migrations/2026-12-21-plans";
import { AdminAuditModel } from "@/models/admin-audit";
import { SubscriptionModel } from "@/models/subscription";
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

const DAY = 86_400_000;
const post = (body: unknown) =>
  new Request("https://admin.fowlex.com/x", { method: "POST", body: JSON.stringify(body) });
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });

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

async function onTrial() {
  await plansMigration.up({ dryRun: false, log: () => {} });
  const business = await createBusiness({ name: "Harbour Birds", plan: "starter" });
  return String(business._id);
}

describe("extending a trial in the console", () => {
  it("adds days to the trial with a reason, audited, and its reminders start again", async () => {
    const id = await onTrial();
    await SubscriptionModel.updateOne({ businessId: id }, { trialRemindersSent: [7] });
    const before = (await subscriptionOf(id))!.trialEndsAt!;
    await signInAs("billing");
    const res = await extend(post({ days: 7, reason: "Harvest week, they asked for more" }), ctx(id));
    expect(res.status).toBe(200);
    const sub = (await subscriptionOf(id))!;
    expect(sub.trialEndsAt!.getTime() - before.getTime()).toBe(7 * DAY);
    expect(sub.trialRemindersSent).toEqual([]);
    const audit = (await AdminAuditModel.findOne({ action: "subscription.change" }).lean())!;
    expect(audit).toMatchObject({ kind: "extend_trial", reason: "Harvest week, they asked for more" });
    expect(audit.before).toEqual({ trialEndsAt: before.toISOString() });
  });

  it.each([
    [{ days: 0 }, "days"],
    [{ days: 91 }, "days"],
    [{ days: 2.5 }, "days"],
    [{ reason: "short" }, "reason"],
  ])("refuses %j on %s", async (patch, field) => {
    const id = await onTrial();
    await signInAs("super_admin");
    const res = await extend(post({ days: 7, reason: "A good enough reason", ...patch }), ctx(id));
    expect(res.status).toBe(400);
    expect((await res.json()).error.field).toBe(field);
  });

  it("only extends a trial that's running, for staff who change subscriptions", async () => {
    const id = await onTrial();
    await SubscriptionModel.updateOne({ businessId: id }, { status: "active" });
    await signInAs("super_admin");
    expect((await extend(post({ days: 7, reason: "A good enough reason" }), ctx(id))).status).toBe(409);
    expect((await extend(post({ days: 7, reason: "A good enough reason" }), ctx("nope"))).status).toBe(404);
    jar.clear();
    await signInAs("sales");
    expect((await extend(post({ days: 7, reason: "A good enough reason" }), ctx(id))).status).toBe(403);
  });
});
