import { Types } from "mongoose";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { CurrentUser } from "@/lib/auth/current-user";
import { READ_ONLY_ALLOWED } from "@/lib/auth/guard";
import { createPlan } from "@/lib/plans/service";
import { SubscriptionModel } from "@/models/subscription";
import { actor, seatActors } from "@/test/actors";
import { setupTestDb } from "@/test/db";

const session = vi.hoisted(() => ({ user: null as CurrentUser | null }));
vi.mock("@/lib/auth/current-user", () => ({
  getSessionUser: async () => session.user,
  getCurrentUser: async () => session.user,
}));

setupTestDb();

/** Every API route, by its file (e.g. "./customers/[id]/route.ts"). */
const routes = import.meta.glob<Record<string, unknown>>("./**/route.ts");

/**
 * Routes that aren't a business's own: signing in and the account (/api/auth), Fowlex's console
 * (/api/admin, its own staff sign-in), the daily jobs (a cron secret), Paystack's and Resend's
 * webhooks, the dev outbox, and the public pages a customer uses without signing in (paying an
 * invoice, a shop's page).
 */
const NOT_A_BUSINESS = ["/api/auth", "/api/admin", "/api/cron", "/api/webhooks", "/api/dev", "/api/public"];

const WRITES = ["POST", "PUT", "PATCH", "DELETE"] as const;

/** "./customers/[id]/route.ts" → "/api/customers/<id>", with each segment filled in. */
function pathOf(file: string) {
  const params: Record<string, string> = {};
  const path = file
    .replace(/^\.\//, "/api/")
    .replace(/\/route\.ts$/, "")
    .replace(/\[(?:\.\.\.)?([^\]]+)\]/g, (_, name: string) => {
      params[name] = name === "slug" || name === "key" || name === "kind" ? "eggs" : String(new Types.ObjectId());
      return params[name];
    });
  return { path, params };
}

const allowed = (path: string) =>
  [...READ_ONLY_ALLOWED, ...NOT_A_BUSINESS].some((p) => path === p || path.startsWith(`${p}/`));

const walked = Object.keys(routes)
  .map((file) => ({ file, ...pathOf(file) }))
  .filter(({ path }) => !allowed(path));

let ada: CurrentUser;
beforeEach(async () => {
  ada = actor({ email: "ada@f.com" });
  session.user = ada;
  await seatActors();
  const plan = await createPlan({ name: "Starter", monthlyKobo: 2_500_000, yearlyKobo: 25_000_000, limits: {} });
  // A trial that ended without a card.
  await SubscriptionModel.create({ businessId: ada.businessId, planId: plan.id, status: "read_only" });
});

describe("every change to a read-only business's books", () => {
  it("walks the routes (the glob found them)", () => {
    expect(walked.length).toBeGreaterThan(100);
  });

  it.each(walked)("$path refuses with 403 read_only", async ({ file, path, params }) => {
    const mod = await routes[file]!();
    for (const method of WRITES.filter((m) => typeof mod[m] === "function")) {
      const handler = mod[method] as (request: Request, context: unknown) => Promise<Response>;
      const res = await handler(
        new Request(`https://app.fowlex.com${path}`, {
          method,
          headers: { "content-type": "application/json" },
          body: method === "DELETE" ? undefined : "{}",
        }),
        { params: Promise.resolve(params) },
      );
      const body = await res.json().catch(() => null);
      expect({ method, status: res.status, code: body?.error?.code }).toEqual({
        method,
        status: 403,
        code: "read_only",
      });
    }
  });
});
