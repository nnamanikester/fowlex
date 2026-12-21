import { beforeEach, describe, expect, it, vi } from "vitest";

import { DELETE as remove } from "./businesses/[id]/features/[key]/route";
import { GET as read, POST as set } from "./businesses/[id]/features/route";
import { GET as exportCsv } from "./businesses/export/route";
import { GET as list } from "./businesses/route";
import type { AdminRole } from "@/lib/admin/permissions";
import { ADMIN_COOKIE, signAdminSession } from "@/lib/admin/session";
import { createBusiness } from "@/lib/businesses/service";
import { allows, workOutEntitlements } from "@/lib/plans/entitlements";
import { assignPlan, createPlan } from "@/lib/plans/service";
import { AdminAuditModel } from "@/models/admin-audit";
import { FeatureOverrideModel } from "@/models/feature-override";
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

const ORIGIN = "https://admin.fowlex.com";
const json = (method: string, path: string, body?: unknown) =>
  new Request(`${ORIGIN}${path}`, { method, body: body === undefined ? undefined : JSON.stringify(body) });
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const keyCtx = (id: string, key: string) => ({ params: Promise.resolve({ id, key }) });

async function signInAs(role: AdminRole) {
  const user = await makePlatformUser({ role, email: `${role}@fowlex.com`, name: `${role} person` });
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

/** A Starter business, and Green Acres on no plan of its own. */
async function businesses() {
  const starter = await createPlan({
    name: "Starter",
    monthlyKobo: 2_500_000,
    yearlyKobo: 25_000_000,
    farmsIncluded: 1,
    extraFarmKobo: null,
    limits: { team: 5, houses: 10, active_batches: 10 },
    features: [],
  });
  const harbour = await createBusiness({ name: "Harbour Birds" });
  await assignPlan(harbour._id, starter.id);
  const green = await createBusiness({ name: "Green Acres" });
  return { harbour: String(harbour._id), green: String(green._id) };
}

describe("the businesses routes", () => {
  it("list businesses by name with their plan, and search them", async () => {
    await businesses();
    await signInAs("read_only");
    const all = await (await list(json("GET", "/api/businesses"))).json();
    expect(
      all.businesses.map((b: { name: string; plan: { name: string } | null }) => [b.name, b.plan?.name ?? null]),
    ).toEqual([
      ["Green Acres", null],
      ["Harbour Birds", "Starter"],
    ]);
    const found = await (await list(json("GET", "/api/businesses?q=harb"))).json();
    expect(found.businesses.map((b: { name: string }) => b.name)).toEqual(["Harbour Birds"]);
    // Search text is taken literally.
    expect((await (await list(json("GET", "/api/businesses?q=.*"))).json()).businesses).toEqual([]);
  });

  it("answer a page of businesses with the total, and refuse a page that can't be", async () => {
    await businesses();
    await signInAs("read_only");
    const second = await (await list(json("GET", "/api/businesses?page=2&size=1"))).json();
    expect(second).toMatchObject({ total: 2, page: 2, size: 1, counts: { all: 2 } });
    expect(second.businesses.map((b: { name: string }) => b.name)).toEqual(["Harbour Birds"]);
    expect((await list(json("GET", "/api/businesses?size=500"))).status).toBe(400);
  });

  it("sort the whole list by a field the database orders, and refuse one it can't", async () => {
    await businesses();
    await signInAs("read_only");
    const desc = await (await list(json("GET", "/api/businesses?sort=name&dir=desc&size=1"))).json();
    expect(desc.businesses.map((b: { name: string }) => b.name)).toEqual(["Harbour Birds"]);
    expect(desc.total).toBe(2);
    const refused = await list(json("GET", "/api/businesses?sort=mrr"));
    expect(refused.status).toBe(400);
    expect((await refused.json()).error.field).toBe("sort");
  });

  it("export every business that matches as CSV, in its order, and keep the export in the audit log", async () => {
    await businesses();
    expect((await exportCsv(json("GET", "/api/businesses/export"))).status).toBe(401);
    const staff = await signInAs("sales");
    const res = await exportCsv(json("GET", "/api/businesses/export?sort=name&dir=desc&q=a"));
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("text/csv; charset=utf-8");
    expect(res.headers.get("Content-Disposition")).toContain("fowlex-businesses.csv");
    const lines = (await res.text()).trim().split("\r\n");
    expect(lines.slice(1).map((l) => l.split(",")[0])).toEqual(['"Harbour Birds"', '"Green Acres"']);
    const audit = await AdminAuditModel.findOne({ action: "businesses.read", kind: "export" }).lean();
    expect(audit).toMatchObject({ adminId: staff._id, after: { list: "businesses", q: "a", sort: "name", dir: -1 } });
    expect((await exportCsv(json("GET", "/api/businesses/export?sort=owner"))).status).toBe(400);
  });

  it("let staff with features.override switch payroll on for a Starter business, with a reason, and audit it", async () => {
    const { harbour } = await businesses();
    await signInAs("super_admin");
    const on = await set(
      json("POST", "/x", { key: "payroll", on: true, reason: "Trying payroll for a month", endsAt: null }),
      ctx(harbour),
    );
    expect(on.status).toBe(200);
    expect(await on.json()).toMatchObject({ key: "payroll", on: true, byName: "super_admin person", endsAt: null });
    expect(allows(await workOutEntitlements(harbour), "payroll")).toBe(true);

    // Shown with who set it.
    const page = await (await read(json("GET", "/x"), ctx(harbour))).json();
    expect(page.business.name).toBe("Harbour Birds");
    expect(page.entitlements.extras).toEqual(["payroll"]);
    expect(page.planFeatures).not.toContain("payroll");
    expect(page.overrides).toMatchObject([{ key: "payroll", reason: "Trying payroll for a month", ended: false }]);

    // Set again: replaced, not doubled. A limit, until a date.
    const ends = new Date(Date.now() + 30 * 86_400_000).toISOString();
    await set(json("POST", "/x", { key: "payroll", on: false, reason: "Not needed after all" }), ctx(harbour));
    await set(
      json("POST", "/x", { key: "houses", value: 25, endsAt: ends, reason: "Building two more" }),
      ctx(harbour),
    );
    expect(await FeatureOverrideModel.countDocuments({ businessId: harbour })).toBe(2);
    expect((await workOutEntitlements(harbour)).limits.houses).toBe(25);

    // Removed: back to the plan, and the removal is kept.
    expect((await remove(json("DELETE", "/x", { reason: "Back to the plan" }), keyCtx(harbour, "houses"))).status).toBe(
      204,
    );
    expect((await workOutEntitlements(harbour)).limits.houses).toBe(10);
    expect(
      await remove(json("DELETE", "/x", { reason: "Back to the plan" }), keyCtx(harbour, "houses")),
    ).toHaveProperty("status", 404);

    const audit = await AdminAuditModel.find({ action: "features.override" }).sort({ at: 1, _id: 1 }).lean();
    expect(audit.map((a) => [a.kind, a.target?.id, a.reason])).toEqual([
      ["set", "payroll", "Trying payroll for a month"],
      ["replace", "payroll", "Not needed after all"],
      ["set", "houses", "Building two more"],
      ["remove", "houses", "Back to the plan"],
    ]);
    expect(String(audit[0].target?.businessId)).toBe(harbour);
  });

  it("refuse a change without a reason, a core feature, an unknown key, a bad limit or a past end", async () => {
    const { harbour } = await businesses();
    await signInAs("super_admin");
    const refused = async (body: Record<string, unknown>) => {
      const response = await set(
        json("POST", "/x", { reason: "A good enough reason", on: true, ...body }),
        ctx(harbour),
      );
      return { status: response.status, field: (await response.json()).error.field };
    };
    expect(await refused({ key: "payroll", reason: "short" })).toEqual({ status: 400, field: "reason" });
    expect(await refused({ key: "sales" })).toEqual({ status: 400, field: "key" });
    expect(await refused({ key: "teleport" })).toEqual({ status: 400, field: "key" });
    expect(await refused({ key: "payroll", on: "yes" })).toEqual({ status: 400, field: "on" });
    expect(await refused({ key: "houses", value: -1 })).toEqual({ status: 400, field: "value" });
    expect(await refused({ key: "houses", value: 2, endsAt: "2020-01-01" })).toEqual({ status: 400, field: "endsAt" });
    expect(await refused({ key: "houses", value: 2, endsAt: "not a date" })).toEqual({ status: 400, field: "endsAt" });
    expect((await remove(json("DELETE", "/x", {}), keyCtx(harbour, "payroll"))).status).toBe(400);
    expect((await remove(json("DELETE", "/x", { reason: "Long enough reason" }), keyCtx(harbour, "nope"))).status).toBe(
      404,
    );
    expect((await read(json("GET", "/x"), ctx("not-an-id"))).status).toBe(404);
    expect(await FeatureOverrideModel.countDocuments({ businessId: harbour })).toBe(0);
  });

  it("are for those who may: support reads but can't switch, and nobody signed out gets in", async () => {
    const { harbour } = await businesses();
    expect((await list(json("GET", "/api/businesses"))).status).toBe(401);
    await signInAs("support");
    expect((await read(json("GET", "/x"), ctx(harbour))).status).toBe(200);
    const body = { key: "payroll", on: true, reason: "Trying payroll for a month" };
    expect((await set(json("POST", "/x", body), ctx(harbour))).status).toBe(403);
    expect((await remove(json("DELETE", "/x", body), keyCtx(harbour, "payroll"))).status).toBe(403);
  });
});
