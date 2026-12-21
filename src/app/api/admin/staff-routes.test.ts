import { beforeEach, describe, expect, it, vi } from "vitest";

import { DELETE as reset } from "./staff/[id]/authenticator/route";
import { PATCH as change } from "./staff/[id]/route";
import { GET as list, POST as invite } from "./staff/route";
import { getAdmin } from "@/lib/admin/guard";
import type { AdminRole } from "@/lib/admin/permissions";
import { ADMIN_COOKIE, signAdminSession } from "@/lib/admin/session";
import { PlatformUserModel } from "@/models/platform-user";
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

async function signInAs(role: AdminRole, email = `${role}@fowlex.com`) {
  const user = await makePlatformUser({ role, email });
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

describe("the staff routes", () => {
  it("are only for super admins: support gets 403 for every one", async () => {
    const other = await makePlatformUser({ email: "x@fowlex.com", role: "sales" });
    await signInAs("support");
    expect((await list(json("GET", "/api/staff"))).status).toBe(403);
    expect((await invite(json("POST", "/api/staff", { name: "X", email: "y@fowlex.com", role: "sales" }))).status).toBe(
      403,
    );
    expect((await change(json("PATCH", "/x", { role: "billing" }), ctx(other.id))).status).toBe(403);
    expect((await reset(json("DELETE", "/x"), ctx(other.id))).status).toBe(403);
    expect((await PlatformUserModel.findById(other.id))!.role).toBe("sales");
  });

  it("list, add, change and reset", async () => {
    await signInAs("super_admin");
    const added = await invite(json("POST", "/api/staff", { name: "Bo", email: "bo@fowlex.com", role: "sales" }));
    expect(added.status).toBe(201);
    expect(added.headers.get("cache-control")).toBe("no-store");
    const { id, password } = await added.json();
    expect(password).toHaveLength(16);
    const all = await (await list(json("GET", "/api/staff"))).json();
    expect(all).toMatchObject({ total: 2, page: 1, size: 50 });
    expect(all.rows.map((s: { email: string }) => s.email)).toEqual([
      // By name: Ada Obi, then Bo.
      "super_admin@fowlex.com",
      "bo@fowlex.com",
    ]);
    const found = await (await list(json("GET", "/api/staff?q=BO%40&size=1"))).json();
    expect(found).toMatchObject({ total: 1, size: 1, rows: [{ email: "bo@fowlex.com" }] });
    expect((await list(json("GET", "/api/staff?size=999"))).status).toBe(400);

    expect((await change(json("PATCH", "/x", { role: "billing" }), ctx(id))).status).toBe(204);
    expect((await change(json("PATCH", "/x", { status: "disabled" }), ctx(id))).status).toBe(204);
    expect((await change(json("PATCH", "/x", {}), ctx(id))).status).toBe(400);
    expect((await reset(json("DELETE", "/x", { reason: "Lost her phone at the market" }), ctx(id))).status).toBe(204);
    expect(await PlatformUserModel.findById(id).lean()).toMatchObject({ role: "billing", status: "disabled" });
  });

  it("keep the last super admin: demoting yourself is a 409 that says why", async () => {
    const me = await signInAs("super_admin");
    const response = await change(json("PATCH", "/x", { role: "read_only" }), ctx(me.id));
    expect(response.status).toBe(409);
    expect((await response.json()).error.message).toMatch(/at least one active super admin/);
    expect(await getAdmin()).not.toBeNull();
  });

  it("resetting your own authenticator signs you out", async () => {
    const me = await signInAs("super_admin");
    await makePlatformUser({ email: "two@fowlex.com" });
    expect((await reset(json("DELETE", "/x"), ctx(me.id))).status).toBe(400);
    expect((await reset(json("DELETE", "/x", { reason: "Testing a lost phone" }), ctx(me.id))).status).toBe(204);
    expect(await getAdmin()).toBeNull();
  });
});
