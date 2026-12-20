import { beforeEach, describe, expect, it, vi } from "vitest";

import { GET as listCustomers, POST as addCustomer } from "./customers/route";
import { POST as chooseFarm } from "./farms/current/route";
import type { CurrentUser } from "@/lib/auth/current-user";
import type { SubscriptionStatus } from "@/lib/billing/status";
import { createPlan } from "@/lib/plans/service";
import { CustomerModel } from "@/models/customer";
import { SubscriptionModel } from "@/models/subscription";
import { actor, seatActors } from "@/test/actors";
import { setupTestDb } from "@/test/db";

const session = vi.hoisted(() => ({ user: null as CurrentUser | null }));
vi.mock("@/lib/auth/current-user", () => ({
  getSessionUser: async () => session.user,
  getCurrentUser: async () => session.user,
}));

setupTestDb();

const at = (path: string, method: string, body?: unknown) =>
  new Request(`https://app.fowlex.com${path}`, {
    method,
    body: body === undefined ? undefined : JSON.stringify(body),
  });

let ada: CurrentUser;
beforeEach(async () => {
  ada = actor({ email: "ada@f.com" });
  session.user = ada;
  await seatActors();
});

async function subscription(status: SubscriptionStatus, fields: Record<string, unknown> = {}) {
  const plan = await createPlan({ name: "Starter", monthlyKobo: 2_500_000, yearlyKobo: 25_000_000, limits: {} });
  await SubscriptionModel.create({ businessId: ada.businessId, planId: plan.id, status, ...fields });
}

describe("a read-only business", () => {
  it("can't change anything: every write answers 403 read_only, with the way to billing", async () => {
    await subscription("read_only");
    const res = await addCustomer(at("/api/customers", "POST", { name: "Mama Chidi", type: "individual" }));
    expect(res.status).toBe(403);
    const { error } = await res.json();
    expect(error.code).toBe("read_only");
    expect(error.message).toMatch(/read-only .* until the subscription is paid/);
    expect(error.details).toEqual({ billing: "/settings/billing" });
    expect(await CustomerModel.countDocuments({ businessId: ada.businessId })).toBe(0);
  });

  it("still reads everything, and still moves between its farms", async () => {
    await subscription("read_only");
    expect((await listCustomers()).status).toBe(200);
    const moved = await chooseFarm(at("/api/farms/current", "POST", { farm: ada.farmId }));
    expect(moved.status).toBe(200);
  });

  it("is a cancelled one whose paid period is over; until then it works", async () => {
    await subscription("cancelled", { currentPeriodEnd: new Date(Date.now() + 86_400_000) });
    expect((await addCustomer(at("/api/customers", "POST", { name: "Mama Chidi", type: "individual" }))).status).toBe(
      201,
    );
    await SubscriptionModel.updateOne({ businessId: ada.businessId }, { currentPeriodEnd: new Date(Date.now() - 1) });
    expect((await addCustomer(at("/api/customers", "POST", { name: "Baba Tunde", type: "individual" }))).status).toBe(
      403,
    );
  });

  it("reads only the moment a trial with no card ends, before the daily job comes round", async () => {
    await subscription("trialing", { trialEndsAt: new Date(Date.now() - 60_000) });
    const res = await addCustomer(at("/api/customers", "POST", { name: "Mama Chidi", type: "individual" }));
    expect(res.status).toBe(403);
    expect((await res.json()).error.code).toBe("read_only");
    // With a card on file the job charges it: until then, it carries on.
    await SubscriptionModel.updateOne({ businessId: ada.businessId }, { authorizationCode: "AUTH_x" });
    expect((await addCustomer(at("/api/customers", "POST", { name: "Baba Tunde", type: "individual" }))).status).toBe(
      201,
    );
  });

  it("reads only the moment its grace days are over", async () => {
    await subscription("grace", { graceEndsAt: new Date(Date.now() - 60_000), pastDueSince: new Date() });
    expect((await addCustomer(at("/api/customers", "POST", { name: "Mama Chidi", type: "individual" }))).status).toBe(
      403,
    );
  });

  it("works as before when it's paid up, on trial or has no subscription yet", async () => {
    expect((await addCustomer(at("/api/customers", "POST", { name: "One", type: "individual" }))).status).toBe(201);
    await subscription("trialing");
    expect((await addCustomer(at("/api/customers", "POST", { name: "Two", type: "individual" }))).status).toBe(201);
    await SubscriptionModel.updateOne({ businessId: ada.businessId }, { status: "past_due" });
    expect((await addCustomer(at("/api/customers", "POST", { name: "Three", type: "individual" }))).status).toBe(201);
  });
});
