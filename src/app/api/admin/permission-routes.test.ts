import { NextResponse } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { GET as me } from "./me/route";
import { adminRoute, requireAdminPagePermission, requireAdminPermission } from "@/lib/admin/guard";
import { ADMIN_ACTIONS, ADMIN_ROLES, type AdminAction, type AdminRole, canAdmin } from "@/lib/admin/permissions";
import { ADMIN_COOKIE, signAdminSession } from "@/lib/admin/session";
import { makePlatformUser } from "@/test/admin";
import { setupTestDb } from "@/test/db";

const jar = vi.hoisted(() => new Map<string, string>());
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (name: string) => (jar.has(name) ? { name, value: jar.get(name) } : undefined) }),
  headers: async () => new Headers({ host: "admin.fowlex.com" }),
}));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
  redirect: (to: string) => {
    throw new Error(`NEXT_REDIRECT ${to}`);
  },
}));

setupTestDb();
process.env.JWT_SECRET = "test-secret-that-is-at-least-32-characters-long";
beforeEach(() => jar.clear());

async function signInAs(role: AdminRole) {
  const user = await makePlatformUser({ role, email: `${role}@fowlex.com` });
  jar.set(
    ADMIN_COOKIE,
    await signAdminSession({ adminId: user.id, sessionVersion: 0, authTime: Math.floor(Date.now() / 1000) }),
  );
  return user;
}

/** A route that does one admin action, as every console route will: the guard first. */
const routeFor = (action: AdminAction) =>
  adminRoute(async () => {
    await requireAdminPermission(action);
    return NextResponse.json({ done: action });
  });

describe("admin routes check the role", () => {
  it("refuses a support user a billing action with 403, and lets billing do it", async () => {
    const refund = routeFor("refund.issue");
    await signInAs("support");
    const refused = await refund();
    expect(refused.status).toBe(403);
    expect(await refused.json()).toEqual({ error: { code: "forbidden", message: "Your role can't do this." } });

    jar.clear();
    await signInAs("billing");
    expect(await (await refund()).json()).toEqual({ done: "refund.issue" });
  });

  it("answers every role and action as the table says, and 401 when signed out", async () => {
    for (const role of ADMIN_ROLES) {
      jar.clear();
      await signInAs(role);
      for (const action of ADMIN_ACTIONS)
        expect((await routeFor(action)()).status, `${role} ${action}`).toBe(canAdmin(role, action) ? 200 : 403);
    }
    jar.clear();
    expect((await routeFor("businesses.read")()).status).toBe(401);
  });

  it("shows a page only to roles that may, and a 404 to the rest", async () => {
    await signInAs("sales");
    await expect(requireAdminPagePermission("audit.read")).rejects.toThrow("NEXT_NOT_FOUND");
    expect((await requireAdminPagePermission("deal.create")).role).toBe("sales");
  });
});

describe("GET /api/me", () => {
  it("says who is signed in and what their role may do", async () => {
    const user = await signInAs("sales");
    expect(await (await me()).json()).toEqual({
      id: user.id,
      name: "Ada Obi",
      email: "sales@fowlex.com",
      role: "sales",
      actions: ["deal.create", "notes.write", "businesses.read"],
    });
  });
});
