import { beforeEach, describe, expect, it, vi } from "vitest";

import { POST } from "./home-screen/route";
import type { CurrentUser } from "@/lib/auth/current-user";
import { createPlan } from "@/lib/plans/service";
import { AccountModel } from "@/models/account";
import { SubscriptionModel } from "@/models/subscription";
import { actor, seatMember } from "@/test/actors";
import { setupTestDb } from "@/test/db";

const session = vi.hoisted(() => ({ user: null as CurrentUser | null }));
vi.mock("@/lib/auth/current-user", () => ({
  getSessionUser: async () => session.user,
  getCurrentUser: async () => session.user,
}));

setupTestDb();
beforeEach(() => {
  session.user = null;
});

// Next hands the route its request (the read-only check reads its path).
const report = () =>
  (POST as (request: Request) => Promise<Response>)(
    new Request("https://app.fowlex.com/api/home-screen", { method: "POST" }),
  );
const openedAt = async (who: CurrentUser) => (await AccountModel.findById(who.accountId).lean())?.homeScreenAt;

describe("/api/home-screen", () => {
  it("needs someone signed in", async () => {
    expect((await report()).status).toBe(401);
  });

  it("keeps the first time a person opened Fowlex from the home screen; again changes nothing", async () => {
    const musa = actor({ role: "staff", name: "Musa", email: "musa@farm.ng" });
    await seatMember(musa);
    session.user = musa;
    expect(await openedAt(musa)).toBeNull();

    const first = await report();
    expect(first.status).toBe(200);
    expect(await first.json()).toEqual({ first: true });
    const at = await openedAt(musa);
    expect(at).toBeInstanceOf(Date);

    const again = await report();
    expect(again.status).toBe(200);
    expect(await again.json()).toEqual({ first: false });
    expect(await openedAt(musa)).toEqual(at);
  });

  it("is kept for the person, not the business: their other memberships see it too", async () => {
    const ada = actor({ email: "ada@farm.ng" });
    await seatMember(ada);
    session.user = ada;
    await report();
    expect(await AccountModel.countDocuments({ homeScreenAt: { $ne: null } })).toBe(1);
  });

  it("still works for a read-only business: it's a fact about the phone, not a change to the books", async () => {
    const ada = actor({ email: "ada@farm.ng" });
    await seatMember(ada);
    session.user = ada;
    const plan = await createPlan({ name: "Starter", monthlyKobo: 2_500_000, yearlyKobo: 25_000_000, limits: {} });
    await SubscriptionModel.create({ businessId: ada.businessId, planId: plan.id, status: "read_only" });
    expect((await report()).status).toBe(200);
    expect(await openedAt(ada)).toBeInstanceOf(Date);
  });
});
