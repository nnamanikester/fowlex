import { beforeEach, describe, expect, it, vi } from "vitest";

import { POST as reorder } from "./plans/order/route";
import { POST as preview } from "./plans/[key]/preview/route";
import { PATCH as edit } from "./plans/[key]/route";
import { POST as shown } from "./plans/[key]/shown/route";
import { GET as list, POST as add } from "./plans/route";
import type { AdminRole } from "@/lib/admin/permissions";
import { ADMIN_COOKIE, signAdminSession } from "@/lib/admin/session";
import { createBusiness } from "@/lib/businesses/service";
import { plansMigration } from "@/lib/migrations/2026-12-21-plans";
import { currentPlan, planOf, publicPlans } from "@/lib/plans/service";
import { AdminAuditModel } from "@/models/admin-audit";
import { BusinessModel } from "@/models/business";
import { SubscriptionModel } from "@/models/subscription";
import { makePlatformUser } from "@/test/admin";
import { setupTestDb } from "@/test/db";

const jar = vi.hoisted(() => new Map<string, string>());
// The pricing page reads the plans afresh after each save (src/lib/site/pricing.ts).
const pricingChanged = vi.hoisted(() => vi.fn(() => true));
vi.mock("@/lib/site/pricing", () => ({ pricingChanged }));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (name: string) => (jar.has(name) ? { name, value: jar.get(name) } : undefined) }),
  headers: async () => new Headers({ host: "admin.fowlex.com" }),
}));

setupTestDb();
process.env.JWT_SECRET = "test-secret-that-is-at-least-32-characters-long";
beforeEach(() => jar.clear());

const json = (method: string, body?: unknown) =>
  new Request("https://admin.fowlex.com/x", { method, body: body === undefined ? undefined : JSON.stringify(body) });
const ctx = (key: string) => ({ params: Promise.resolve({ key }) });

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

/** The launch plans, and two businesses on Pro. */
async function launch() {
  const green = await createBusiness({ name: "Green Acres" });
  const harbour = await createBusiness({ name: "Harbour Birds" });
  await plansMigration.up({ dryRun: false, log: () => {} });
  return { green: String(green._id), harbour: String(harbour._id) };
}

/** A plan as the editor sends it back, with changes. */
async function proWith(patch: Record<string, unknown>) {
  const pro = (await currentPlan("pro"))!;
  return { ...pro, ...patch };
}

describe("the plans editor", () => {
  it("turning the trial off on Pro hides it at once from the public plans", async () => {
    await launch();
    await signInAs("super_admin");
    expect((await publicPlans()).find((p) => p.key === "pro")!.trial).toEqual({ days: 14, cardNeeded: false });
    const saved = await edit(
      json("PATCH", {
        plan: await proWith({ trial: { on: false } }),
        reason: "No trial on Pro from today",
        move: "never",
      }),
      ctx("pro"),
    );
    expect(saved.status).toBe(200);
    expect((await publicPlans()).find((p) => p.key === "pro")!.trial).toBeNull();
    expect(pricingChanged).toHaveBeenCalledOnce();
    // A trial isn't what businesses pay or get: no new version.
    expect((await saved.json()).versioned).toBe(false);
  });

  it("lists plans in order with how many businesses are on each; the public list leaves hidden ones out", async () => {
    await launch();
    await signInAs("billing");
    const { plans } = await (await list()).json();
    expect(plans.map((p: { key: string; businesses: number }) => [p.key, p.businesses])).toEqual([
      ["starter", 0],
      ["growth", 0],
      ["pro", 2],
      ["enterprise", 0],
    ]);
    expect((await publicPlans()).map((p) => p.key)).toEqual(["starter", "growth", "pro"]);
  });

  it("shows who a price change affects first, then moves them now, at renewal or never", async () => {
    const { green, harbour } = await launch();
    await signInAs("super_admin");
    const raised = await proWith({ monthlyKobo: 13_000_000 });
    const seen = await (await preview(json("POST", { plan: raised }), ctx("pro"))).json();
    expect(seen).toMatchObject({
      newVersion: true,
      businesses: [
        // Neither has a subscription yet: on the plan, with nothing to price.
        { id: green, name: "Green Acres", version: 1, status: "none", nowKobo: null, afterKobo: null },
        { id: harbour, name: "Harbour Birds", version: 1, status: "none", nowKobo: null, afterKobo: null },
      ],
      monthlyChangeKobo: 0,
    });
    // Nothing saved by looking.
    expect((await currentPlan("pro"))!.monthlyKobo).toBe(12_000_000);

    // At renewal: they stay on version 1, marked to move.
    const renewal = await (
      await edit(json("PATCH", { plan: raised, reason: "Prices rise in January", move: "renewal" }), ctx("pro"))
    ).json();
    expect(renewal).toMatchObject({ versioned: true, moved: 2, plan: { version: 2, monthlyKobo: 13_000_000 } });
    const marked = await BusinessModel.findById(green).lean();
    expect(String(marked!.pendingPlanId)).toBe(renewal.plan.id);
    expect((await planOf(green))!.version).toBe(1);

    // Harbour pays already: its subscription (billing's source for the plan) moves with it.
    await SubscriptionModel.create({ businessId: harbour, planId: marked!.planId!, status: "active" });

    // Now: everyone on an older version moves at once, and nothing is left pending.
    const now = await (
      await edit(
        json("PATCH", { plan: await proWith({ monthlyKobo: 14_000_000 }), reason: "Prices rise again", move: "now" }),
        ctx("pro"),
      )
    ).json();
    expect(now).toMatchObject({ moved: 2, plan: { version: 3 } });
    expect((await planOf(harbour))!.monthlyKobo).toBe(14_000_000);
    expect((await BusinessModel.findById(harbour).lean())!.pendingPlanId).toBeNull();
    const sub = await SubscriptionModel.findOne({ businessId: harbour }).lean();
    expect(String(sub!.planId)).toBe(now.plan.id);

    // Never: they stay where they are.
    const never = await (
      await edit(
        json("PATCH", { plan: await proWith({ monthlyKobo: 15_000_000 }), reason: "One more rise", move: "never" }),
        ctx("pro"),
      )
    ).json();
    expect(never).toMatchObject({ moved: 0, plan: { version: 4 } });
    expect((await planOf(harbour))!.version).toBe(3);

    const audit = await AdminAuditModel.find({ action: "plans.edit" }).sort({ at: 1, _id: 1 }).lean();
    expect(audit.map((a) => [a.kind, a.reason])).toEqual([
      ["price", "Prices rise in January"],
      ["price", "Prices rise again"],
      ["price", "One more rise"],
    ]);
  });

  it("adds a plan, hides and shows one, and reorders them, each with a reason", async () => {
    await launch();
    await signInAs("super_admin");
    const made = await add(
      json("POST", {
        plan: {
          name: "Hatchery only",
          monthlyKobo: 4_000_000,
          yearlyKobo: 40_000_000,
          farmsIncluded: 1,
          features: ["hatchery"],
        },
        reason: "For hatcheries without broilers",
      }),
    );
    expect(made.status).toBe(201);
    expect(await made.json()).toMatchObject({ key: "hatchery-only", version: 1 });
    expect(pricingChanged).toHaveBeenCalledTimes(1);

    expect((await shown(json("POST", { public: false, reason: "Not selling Growth now" }), ctx("growth"))).status).toBe(
      204,
    );
    expect((await publicPlans()).map((p) => p.key)).not.toContain("growth");
    expect((await shown(json("POST", { public: true, reason: "Selling Growth again" }), ctx("growth"))).status).toBe(
      204,
    );

    const keys = ["pro", "growth", "starter", "enterprise", "hatchery-only"];
    expect((await reorder(json("POST", { keys, reason: "Pro first on the page" }))).status).toBe(204);
    expect((await (await list()).json()).plans.map((p: { key: string }) => p.key)).toEqual(keys);
    // Added, hidden, shown and reordered: the pricing page followed each.
    expect(pricingChanged).toHaveBeenCalledTimes(4);
  });

  it("refuses without a reason, with a bad order or move, for an unknown plan, and for roles without plans.edit", async () => {
    await launch();
    await signInAs("super_admin");
    const pro = await proWith({});
    expect((await edit(json("PATCH", { plan: pro, reason: "short" }), ctx("pro"))).status).toBe(400);
    expect(
      (await edit(json("PATCH", { plan: pro, reason: "Long enough reason", move: "later" }), ctx("pro"))).status,
    ).toBe(400);
    expect((await edit(json("PATCH", { plan: pro, reason: "Long enough reason" }), ctx("nope"))).status).toBe(404);
    expect((await preview(json("POST", { plan: pro }), ctx("nope"))).status).toBe(404);
    expect((await reorder(json("POST", { keys: ["pro"], reason: "Long enough reason" }))).status).toBe(400);
    expect((await shown(json("POST", { public: "yes", reason: "Long enough reason" }), ctx("pro"))).status).toBe(400);
    expect((await shown(json("POST", { public: true, reason: "Long enough reason" }), ctx("nope"))).status).toBe(404);
    expect((await add(json("POST", { plan: { name: "" }, reason: "Long enough reason" }))).status).toBe(400);

    jar.clear();
    await signInAs("support");
    expect((await list()).status).toBe(403);
    await signInAs("billing");
    expect((await list()).status).toBe(200);
    expect((await edit(json("PATCH", { plan: pro, reason: "Long enough reason" }), ctx("pro"))).status).toBe(403);
  });
});
