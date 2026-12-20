import { beforeEach, describe, expect, it, vi } from "vitest";

import { GET as billing } from "./businesses/[id]/billing/route";
import { DELETE as end, POST as agree } from "./businesses/[id]/deal/route";
import { GET as one, PATCH as move } from "./deals/[id]/route";
import { GET as inForce } from "./deals/route";
import { GET as terms } from "./deals/terms/route";
import type { AdminRole } from "@/lib/admin/permissions";
import { ADMIN_COOKIE, signAdminSession } from "@/lib/admin/session";
import { dealAt } from "@/lib/billing/deals";
import { createBusiness } from "@/lib/businesses/service";
import { plansMigration } from "@/lib/migrations/2026-12-21-plans";
import { subscriptionsMigration } from "@/lib/migrations/2026-12-22-subscriptions";
import { AdminAuditModel } from "@/models/admin-audit";
import { DealModel } from "@/models/deal";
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

const json = (method: string, body?: unknown) =>
  new Request("https://admin.fowlex.com/x", { method, body: body === undefined ? undefined : JSON.stringify(body) });
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });

async function signInAs(role: AdminRole) {
  const user = await makePlatformUser({ role, email: `${role}@fowlex.com`, name: "Ada Obi" });
  jar.set(
    ADMIN_COOKIE,
    await signAdminSession({
      adminId: user.id,
      sessionVersion: user.sessionVersion,
      authTime: Math.floor(Date.now() / 1000),
    }),
  );
}

/** A business on Pro since before billing: an active subscription and a 100% deal. */
async function launched() {
  const green = await createBusiness({ name: "Green Acres" });
  await plansMigration.up({ dryRun: false, log: () => {} });
  await subscriptionsMigration.up({ dryRun: false, log: () => {} });
  return String(green._id);
}

const IN_A_MONTH = new Date(Date.now() + 30 * 86_400_000).toISOString();

describe("deals in the console", () => {
  it("shows a business's billing: its subscription, price now and deal", async () => {
    const green = await launched();
    await signInAs("read_only");
    const data = await (await billing(json("GET"), ctx(green))).json();
    expect(data.subscription).toMatchObject({ status: "active", interval: "monthly", farmsPaidFor: 1 });
    expect(data.plan).toMatchObject({ name: "Pro", version: 1 });
    expect(data.price).toMatchObject({ base: 12_000_000, discount: 12_000_000, total: 0 });
    expect(data.deal).toMatchObject({ kind: "percent", value: 100, reason: "On Fowlex before billing started" });
    expect(data.deals).toHaveLength(1);
  });

  it("agrees a new deal that replaces the old one, then ends it, each with a reason", async () => {
    const green = await launched();
    await signInAs("sales");
    const made = await agree(
      json("POST", { kind: "percent", value: 30, applies: "yearly", endsAt: IN_A_MONTH, reason: "Agreed at the expo" }),
      ctx(green),
    );
    expect(made.status).toBe(201);
    expect(await made.json()).toMatchObject({ kind: "percent", value: 30, applies: "yearly", byName: "Ada Obi" });
    expect((await dealAt(green))!.value).toBe(30);
    // The launch deal ended when this one began.
    expect(await DealModel.countDocuments({ businessId: green, endedAt: null })).toBe(1);

    const { rows } = await (await inForce(new Request("https://admin.fowlex.com/api/deals?view=active"))).json();
    expect(rows.map((d: { value: number; business: string }) => [d.business, d.value])).toEqual([["Green Acres", 30]]);

    expect((await end(json("DELETE", { reason: "short" }), ctx(green))).status).toBe(400);
    expect((await end(json("DELETE", { reason: "The expo offer was withdrawn" }), ctx(green))).status).toBe(204);
    expect(await dealAt(green)).toBeNull();
    expect((await end(json("DELETE", { reason: "The expo offer was withdrawn" }), ctx(green))).status).toBe(404);

    const audit = await AdminAuditModel.find({ action: "deal.create" }).sort({ at: 1, _id: 1 }).lean();
    expect(audit.map((a) => [a.kind, a.reason])).toEqual([
      ["replace", "Agreed at the expo"],
      ["end", "The expo offer was withdrawn"],
    ]);
    expect(audit[0].before).toMatchObject({ value: 100 });
  });

  it("agrees a fixed price, first deal for a business", async () => {
    const green = await launched();
    await DealModel.updateMany({ businessId: green }, { endedAt: new Date() });
    await signInAs("billing");
    const made = await agree(
      json("POST", { kind: "fixed", value: 9_000_000, reason: "Cooperative price for members" }),
      ctx(green),
    );
    expect(made.status).toBe(201);
    const data = await (await billing(json("GET"), ctx(green))).json();
    expect(data.price).toMatchObject({ afterDeal: 9_000_000, vat: 675_000, total: 9_675_000 });
    const audit = await AdminAuditModel.findOne({ action: "deal.create" }).lean();
    expect(audit!.kind).toBe("create");
  });

  it.each([
    [{ kind: "free" }, "kind"],
    [{ value: 1.5 }, "value"],
    [{ value: 0 }, "value"],
    [{ value: 101 }, "value"],
    [{ applies: "weekly" }, "applies"],
    [{ startsAt: "soon" }, "startsAt"],
    [{ endsAt: "2020-01-01" }, "endsAt"],
    [{ reason: "short" }, "reason"],
  ])("refuses %j on %s", async (patch, field) => {
    const green = await launched();
    await signInAs("super_admin");
    const res = await agree(
      json("POST", { kind: "percent", value: 20, reason: "A good enough reason", ...patch }),
      ctx(green),
    );
    expect(res.status).toBe(400);
    expect((await res.json()).error.field).toBe(field);
  });

  it("is for staff who make deals; a business that doesn't exist is a 404", async () => {
    const green = await launched();
    await signInAs("support");
    expect(
      (await agree(json("POST", { kind: "percent", value: 20, reason: "A good reason" }), ctx(green))).status,
    ).toBe(403);
    expect((await inForce(new Request("https://admin.fowlex.com/api/deals"))).status).toBe(403);
    jar.clear();
    await signInAs("super_admin");
    expect((await billing(json("GET"), ctx("nope"))).status).toBe(404);
    expect(
      (await agree(json("POST", { kind: "percent", value: 20, reason: "A good reason" }), ctx("nope"))).status,
    ).toBe(404);
  });
});

describe("the Deals desk API", () => {
  it("pages and filters the desk, gives a business's terms, tells a deal's story and moves its dates", async () => {
    const green = await launched();
    const termsOf = (query: string) => terms(new Request(`https://admin.fowlex.com/api/deals/terms${query}`));
    await signInAs("support");
    expect((await termsOf(`?businessId=${green}`)).status).toBe(403);
    jar.clear();
    await signInAs("super_admin");
    const desk = await (
      await inForce(
        new Request("https://admin.fowlex.com/api/deals?view=active&kind=percent&applies=both&q=green&page=1&size=10"),
      )
    ).json();
    expect(desk).toMatchObject({ total: 1, page: 1, size: 10, counts: { active: 1 } });
    const id = desk.rows[0].id;
    expect(await (await termsOf(`?businessId=${green}`)).json()).toMatchObject({
      business: { name: "Green Acres" },
      current: { value: 100 },
    });
    expect((await termsOf("")).status).toBe(404);
    expect((await (await one(json("GET"), ctx(id))).json()).business.name).toBe("Green Acres");
    expect((await one(json("GET"), ctx("nope"))).status).toBe(404);
    const moved = await move(json("PATCH", { endsAt: IN_A_MONTH, reason: "Ends with the season" }), ctx(id));
    expect(moved.status).toBe(200);
    expect((await moved.json()).endsAt).toBe(IN_A_MONTH);
  });
});
