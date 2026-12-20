import { describe, expect, it, vi } from "vitest";

import { GET as listCustomers, POST as addCustomer } from "./customers/route";
import { FeatureUseModel } from "@/models/feature-use";
import { actor } from "@/test/actors";
import { setupTestDb } from "@/test/db";

const session = vi.hoisted(() => ({ user: null as unknown }));
vi.mock("@/lib/auth/current-user", async (load) => ({
  ...(await load<typeof import("@/lib/auth/current-user")>()),
  getSessionUser: async () => session.user,
}));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));

setupTestDb();

const uses = () => FeatureUseModel.find().setOptions({ allBusinesses: true }).lean();
const get = listCustomers as unknown as (request: Request) => Promise<Response>;
const request = (method = "GET", body?: unknown) =>
  new Request("https://app.fowlex.com/api/customers", {
    method,
    ...(body !== undefined && { body: JSON.stringify(body) }),
  });

describe("feature usage from the API", () => {
  it("counts a request that went through, for the person's business and the route's area", async () => {
    const ada = actor({ role: "owner" });
    session.user = ada;
    expect((await get(request())).status).toBe(200);
    await vi.waitFor(async () => expect(await uses()).toHaveLength(1));
    const [use] = await uses();
    expect(use).toMatchObject({ area: "customers", count: 1 });
    expect(String(use.businessId)).toBe(ada.businessId);
  });

  it("doesn't count a refusal, nor Fowlex's support looking as the business", async () => {
    session.user = actor({ role: "owner" });
    // Refused: no name.
    expect((await addCustomer(request("POST", {}))).status).toBe(400);
    session.user = {
      ...actor({ role: "owner" }),
      visit: { id: "v1", byName: "Sade", readOnly: true, endsAt: new Date(Date.now() + 60_000).toISOString() },
    };
    expect((await get(request())).status).toBe(200);
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(await uses()).toEqual([]);
  });
});
