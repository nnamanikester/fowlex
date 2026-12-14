import { describe, expect, it, vi } from "vitest";

import {
  asPlatform,
  currentBusiness,
  inBusiness,
  isPlatform,
  setBusiness,
  TenantError,
  withTenantContext,
} from "./context";
import { everyBusiness } from "./jobs";
import { apiRoute } from "@/lib/auth/guard";
import { BusinessModel } from "@/models/business";
import { setupTestDb } from "@/test/db";
import { makeFarm } from "@/test/farm";

setupTestDb();

describe("the business context", () => {
  it("holds a request to the business the guard sets, once", async () => {
    expect(currentBusiness()).toBeNull();
    await withTenantContext(async () => {
      expect(currentBusiness()).toBeNull();
      setBusiness("b1");
      setBusiness("b1"); // The same again is fine.
      expect(currentBusiness()).toBe("b1");
      expect(() => setBusiness("b2")).toThrow(TenantError);
    });
    // Outside a request it's a no-op.
    setBusiness("b3");
    expect(currentBusiness()).toBeNull();
  });

  it("runs a job's turn for one business, or across all of them on purpose", async () => {
    expect(await inBusiness("b1", async () => [currentBusiness(), isPlatform()])).toEqual(["b1", false]);
    expect(await asPlatform(async () => [currentBusiness(), isPlatform()])).toEqual([null, true]);
    expect(isPlatform()).toBe(false);
    await expect(inBusiness(null, async () => 1)).rejects.toThrow("A business is needed here.");
  });
});

describe("everyBusiness", () => {
  it("runs once inside each active business and adds up what each counted", async () => {
    const one = await makeFarm({ name: "Green Acres" });
    const two = await makeFarm({ name: "Sunrise Poultry" });
    const resting = await makeFarm({ name: "Closed down" });
    await BusinessModel.updateOne({ _id: resting.businessId }, { status: "suspended" });

    const seen: (string | null)[] = [];
    const total = await everyBusiness(async () => {
      seen.push(currentBusiness());
      return 2;
    });
    expect(total).toBe(4);
    expect(seen.sort()).toEqual([String(one.businessId), String(two.businessId)].sort());
  });
});

describe("apiRoute", () => {
  it("answers a reach into another business as 'not found', and says nothing more", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const route = apiRoute(async () => {
      throw new TenantError("Invoice.findOne asked for another business's records.");
    });
    const response = await route();
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: { code: "not_found", message: "Not found." } });
    expect(log).toHaveBeenCalled();
  });

  it("lets any other error through", async () => {
    await expect(apiRoute(async () => Promise.reject(new Error("boom")))()).rejects.toThrow("boom");
  });
});
