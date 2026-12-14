import { beforeEach, describe, expect, it, vi } from "vitest";

import { GET, PATCH } from "./settings/route";
import type { AdminRole } from "@/lib/admin/permissions";
import { ADMIN_COOKIE, signAdminSession } from "@/lib/admin/session";
import { PLATFORM_DEFAULTS, platformSettings } from "@/lib/billing/platform";
import { AdminAuditModel } from "@/models/admin-audit";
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

const patch = (body: unknown) =>
  PATCH(new Request("https://admin.fowlex.com/api/settings", { method: "PATCH", body: JSON.stringify(body) }));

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

const SETTINGS = {
  vatOn: true,
  vatRate: 7.5,
  companyName: "Fowlex Technologies Ltd",
  address: "12 Allen Avenue, Ikeja",
  taxNumber: "12345678-0001",
  graceDays: 10,
};

describe("Fowlex's billing settings", () => {
  it("read with the defaults until saved: VAT on at 7.5%, seven grace days", async () => {
    await signInAs("super_admin");
    const { settings } = await (await GET()).json();
    expect(settings).toEqual(PLATFORM_DEFAULTS);
    expect(settings).toMatchObject({ vatOn: true, vatRate: 7.5, graceDays: 7, companyName: "Fowlex" });
  });

  it("saves with a reason, audited with before and after", async () => {
    await signInAs("super_admin");
    const res = await patch({ settings: SETTINGS, reason: "Registered with FIRS this week" });
    expect(res.status).toBe(200);
    expect(await platformSettings()).toEqual({ ...SETTINGS, retentionDays: 365 });
    await patch({ settings: { ...SETTINGS, vatOn: false }, reason: "VAT paused while we re-register" });
    expect((await platformSettings()).vatOn).toBe(false);
    const audit = await AdminAuditModel.find({ action: "plans.edit" }).sort({ at: 1, _id: 1 }).lean();
    expect(audit.map((a) => [a.kind, a.reason])).toEqual([
      ["billing_settings", "Registered with FIRS this week"],
      ["billing_settings", "VAT paused while we re-register"],
    ]);
    expect(audit[0].before).toMatchObject({ graceDays: 7 });
    expect(audit[0].after).toMatchObject({ graceDays: 10, taxNumber: "12345678-0001" });
  });

  it.each([
    [{ reason: "short" }, "reason"],
    [{ settings: { ...SETTINGS, vatRate: 120 } }, "vatRate"],
    [{ settings: { ...SETTINGS, vatRate: "7.5" } }, "vatRate"],
    [{ settings: { ...SETTINGS, vatRate: 7.555 } }, "vatRate"],
    [{ settings: { ...SETTINGS, companyName: "  " } }, "companyName"],
    [{ settings: { ...SETTINGS, companyName: "x".repeat(121) } }, "companyName"],
    [{ settings: { ...SETTINGS, address: "x".repeat(301) } }, "address"],
    [{ settings: { ...SETTINGS, taxNumber: "x".repeat(61) } }, "taxNumber"],
    [{ settings: { ...SETTINGS, graceDays: 1.5 } }, "graceDays"],
    [{ settings: { ...SETTINGS, graceDays: 61 } }, "graceDays"],
    [{ settings: { ...SETTINGS, retentionDays: 10 } }, "retentionDays"],
    [{ settings: { ...SETTINGS, retentionDays: 30.5 } }, "retentionDays"],
  ])("refuses %j on %s", async (body, field) => {
    await signInAs("super_admin");
    const res = await patch({ settings: SETTINGS, reason: "A good enough reason", ...body });
    expect(res.status).toBe(400);
    expect((await res.json()).error.field).toBe(field);
  });

  it("is only for staff who edit plans", async () => {
    await signInAs("billing");
    expect((await GET()).status).toBe(403);
    expect((await patch({ settings: SETTINGS, reason: "A good enough reason" })).status).toBe(403);
  });
});
