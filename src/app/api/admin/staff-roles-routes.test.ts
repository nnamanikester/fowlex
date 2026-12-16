import { Types } from "mongoose";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { POST as refund } from "./businesses/[id]/payments/[paymentId]/refund/route";
import { PATCH as editPlan } from "./plans/[key]/route";
import { GET as plans, POST as addPlan } from "./plans/route";
import { GET as one, PATCH as change } from "./staff/[id]/route";
import { mayOpen, navItem, ADMIN_NAV } from "@/app/admin/_components/admin-nav";
import { logAdminEvent } from "@/lib/admin/audit";
import type { AdminRole } from "@/lib/admin/permissions";
import { ADMIN_COOKIE, signAdminSession } from "@/lib/admin/session";
import { ALL_BUSINESSES } from "@/lib/tenancy/context";
import { AdminAuditModel } from "@/models/admin-audit";
import { BillingPaymentModel } from "@/models/billing-payment";
import { BusinessModel } from "@/models/business";
import { PlatformUserModel } from "@/models/platform-user";
import { makePlatformUser } from "@/test/admin";
import { actor, seatActors } from "@/test/actors";
import { setupTestDb } from "@/test/db";

const jar = vi.hoisted(() => new Map<string, string>());
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (name: string) => (jar.has(name) ? { name, value: jar.get(name) } : undefined) }),
  headers: async () => new Headers({ host: "admin.fowlex.com" }),
}));

setupTestDb();
process.env.JWT_SECRET = "test-secret-that-is-at-least-32-characters-long";
beforeEach(() => jar.clear());

const req = (method: string, body?: unknown) =>
  new Request("https://admin.fowlex.com/x", { method, body: body === undefined ? undefined : JSON.stringify(body) });
const ctx = <T extends Record<string, string>>(params: T) => ({ params: Promise.resolve(params) });

async function signInAs(role: AdminRole, name = "Sade Admin") {
  const user = await makePlatformUser({ role, name, email: `${role}-${new Types.ObjectId()}@fowlex.com` });
  jar.set(
    ADMIN_COOKIE,
    await signAdminSession({
      adminId: user.id,
      sessionVersion: user.sessionVersion,
      authTime: Math.floor(Date.now() / 1000),
    }),
  );
  return user;
}

describe("platform staff (plan step 7.10)", () => {
  it("a support person can't see the plans editor or issue refunds", async () => {
    const owner = actor();
    await seatActors();
    const payment = await BillingPaymentModel.create({
      businessId: owner.businessId,
      reference: "bill_1",
      status: "success",
      amountKobo: 2_500_000,
    });
    await signInAs("support");

    // The Plans page isn't in their menu and opens as a 404 (the page checks mayOpen).
    expect(mayOpen("support", navItem("/plans"))).toBe(false);
    expect(ADMIN_NAV.filter((i) => mayOpen("support", i)).map((i) => i.href)).not.toContain("/plans");
    // Nor do the plans' APIs answer them.
    expect((await plans()).status).toBe(403);
    expect((await addPlan(req("POST", { plan: { name: "Gold" }, reason: "A new plan for big farms" }))).status).toBe(
      403,
    );
    expect((await editPlan(req("PATCH", { reason: "x" }), ctx({ key: "starter" }))).status).toBe(403);

    // And a refund is refused before anything is sent to Paystack.
    const res = await refund(
      req("POST", { amountKobo: 2_500_000, reason: "Charged twice by mistake", key: "k1" }),
      ctx({ id: owner.businessId, paymentId: String(payment._id) }),
    );
    expect(res.status).toBe(403);
    expect((await res.json()).error.message).toBe("Your role can't do this.");
    expect((await BillingPaymentModel.findById(payment._id).lean())!.refundedKobo ?? 0).toBe(0);
    expect(await AdminAuditModel.countDocuments({ action: { $in: ["refund.issue", "plans.edit"] } })).toBe(0);
  });

  it("shows one member of staff: what their role lets them do, and what they did lately", async () => {
    const harbour = actor();
    await seatActors();
    await BusinessModel.updateOne({ _id: harbour.businessId }, { name: "Harbour Birds" }).setOptions(ALL_BUSINESSES);
    const bola = await makePlatformUser({ role: "support", name: "Bola", email: "bola@fowlex.com" });
    await AdminAuditModel.create([
      {
        adminId: bola.id,
        adminName: "Bola",
        adminEmail: "bola@fowlex.com",
        action: "notes.write",
        kind: "create",
        target: { businessId: harbour.businessId, type: "note" },
        reason: "",
        at: new Date(Date.now() - 60_000),
      },
      {
        adminId: bola.id,
        adminName: "Bola",
        adminEmail: "bola@fowlex.com",
        action: "impersonate",
        kind: "start",
        target: { businessId: new Types.ObjectId(), type: "visit" },
        reason: "Owner can't find her invoices",
        at: new Date(),
      },
    ]);
    await logAdminEvent("sign_in", { id: bola.id, name: "Bola", email: "bola@fowlex.com" });
    const me = await signInAs("super_admin");

    const res = await one(req("GET"), ctx({ id: bola.id }));
    const { member } = await res.json();
    expect(member).toMatchObject({ name: "Bola", role: "support", status: "active", isYou: false });
    expect(member.can.map((c: { action: string }) => c.action)).toEqual([
      "impersonate",
      "help.edit",
      "support.reply",
      "messages.send",
      "notes.write",
      "businesses.read",
    ]);
    expect(member.can[0].label).toBe("Look as a business, read-only");
    expect(member.recent.map((r: { action: string }) => r.action)).toEqual(["sign_in", "impersonate", "notes.write"]);
    expect(member.recent[1]).toMatchObject({ businessName: null, reason: "Owner can't find her invoices" });
    expect(member.recent[2]).toMatchObject({ businessId: harbour.businessId, businessName: "Harbour Birds" });

    expect((await (await one(req("GET"), ctx({ id: me.id }))).json()).member.isYou).toBe(true);
    expect((await one(req("GET"), ctx({ id: "nope" }))).status).toBe(404);
    await signInAs("support");
    expect((await one(req("GET"), ctx({ id: bola.id }))).status).toBe(403);
  });

  it("never loses its last super admin, however it's tried", async () => {
    const me = await signInAs("super_admin");
    for (const body of [{ role: "support" }, { status: "disabled" }]) {
      const res = await change(req("PATCH", body), ctx({ id: me.id }));
      expect(res.status).toBe(409);
      expect((await res.json()).error.code).toBe("last_super_admin");
    }
    // With a second one, either can step down; then the other is the last.
    const two = await makePlatformUser({ role: "super_admin", email: "two@fowlex.com" });
    expect((await change(req("PATCH", { role: "billing" }), ctx({ id: two.id }))).status).toBe(204);
    expect((await change(req("PATCH", { status: "disabled" }), ctx({ id: me.id }))).status).toBe(409);
    // A turned-off super admin doesn't count.
    await PlatformUserModel.updateOne({ _id: two.id }, { role: "super_admin", status: "disabled" });
    expect((await change(req("PATCH", { role: "read_only" }), ctx({ id: me.id }))).status).toBe(409);
    expect((await PlatformUserModel.findById(me.id).lean())!).toMatchObject({ role: "super_admin", status: "active" });
  });
});
