import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { POST as correct } from "./treasury/correct/route";
import { POST as link } from "./treasury/link/route";
import { POST as open } from "./treasury/open/route";
import { POST as reconcile } from "./treasury/reconcile/route";
import { POST as reverse } from "./treasury/reverse/route";
import type { AdminRole } from "@/lib/admin/permissions";
import { ADMIN_COOKIE, signAdminSession } from "@/lib/admin/session";
import { resetSimulator, simulateLedger } from "@/lib/paystack/simulator";
import { makePlatformUser } from "@/test/admin";
import { setupTestDb } from "@/test/db";

const jar = vi.hoisted(() => new Map<string, string>());
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (name: string) => (jar.has(name) ? { name, value: jar.get(name) } : undefined) }),
  headers: async () => new Headers({ host: "admin.fowlex.com" }),
}));

setupTestDb();
process.env.JWT_SECRET = "test-secret-that-is-at-least-32-characters-long";
beforeEach(() => {
  jar.clear();
  vi.stubEnv("PAYSTACK_SECRET_KEY", "");
  vi.stubEnv("PAYSTACK_SIMULATE", "1");
  resetSimulator({ balance: 50_000_000 });
});
afterEach(() => vi.unstubAllEnvs());

const post = (body?: unknown) =>
  new Request("https://admin.fowlex.com/api/x", {
    method: "POST",
    body: body === undefined ? undefined : JSON.stringify(body),
  });
let staff = 0;
async function signInAs(role: AdminRole) {
  const user = await makePlatformUser({ role, email: `${role}${++staff}@fowlex.com` });
  jar.set(
    ADMIN_COOKIE,
    await signAdminSession({
      adminId: user.id,
      sessionVersion: user.sessionVersion,
      authTime: Math.floor(Date.now() / 1000),
    }),
  );
}

describe("reconciling from the console", () => {
  it("runs a reconcile, and puts a difference right; only staff who may", async () => {
    await signInAs("super_admin");
    expect((await open(post({ reason: "Opening the wallets at go-live" }))).status).toBe(201);
    simulateLedger(-200_000, "Paystack service charge", "Integration");
    await signInAs("support");
    expect((await reconcile()).status).toBe(403);
    await signInAs("treasury");
    const r = await (await reconcile()).json();
    expect(r.differences).toHaveLength(1);
    const [d] = r.differences;
    expect((await link(post({ key: d.key, toKey: "x", reason: "Booked by hand" }))).status).toBe(400);
    expect((await reverse(post({ lineId: "nope", reason: "Booked by mistake" }))).status).toBe(404);
    const fixed = await (await correct(post({ key: d.key, reason: "Paystack's monthly charge" }))).json();
    expect(fixed.differences).toEqual([]);
    expect(fixed.differenceKobo).toBe(0);
    await signInAs("billing");
    expect((await correct(post({ key: d.key, reason: "Paystack's monthly charge" }))).status).toBe(403);
  });
});
