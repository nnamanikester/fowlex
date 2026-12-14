import { describe, expect, it } from "vitest";

import { ALL_FARMS, canSeeAllFarms, canSwitchFarms, resolveFarm } from "./view";

const farms = [
  { id: "f1", name: "North site", state: "Ogun" },
  { id: "f2", name: "South site", state: "Oyo" },
];

describe("which farm someone is looking at", () => {
  it("lets owners, finance and managers move between farms; owners and finance see them all", () => {
    expect(["owner", "finance", "manager"].every((r) => canSwitchFarms(r as never))).toBe(true);
    expect(["sales", "staff", "customer"].some((r) => canSwitchFarms(r as never))).toBe(false);
    expect(canSeeAllFarms("owner") && canSeeAllFarms("finance")).toBe(true);
    expect(canSeeAllFarms("manager")).toBe(false);
  });

  it("follows the choice when it's allowed, and their own farm otherwise", () => {
    const owner = { farmId: "f1", role: "owner" as const };
    expect(resolveFarm(owner, farms, "f2")).toEqual({ farmId: "f2", allFarms: false });
    expect(resolveFarm(owner, farms, ALL_FARMS)).toEqual({ farmId: "f1", allFarms: true });
    expect(resolveFarm(owner, farms, undefined)).toEqual({ farmId: "f1", allFarms: false });
    // A farm that isn't the business's (or was closed) is ignored.
    expect(resolveFarm(owner, farms, "elsewhere")).toEqual({ farmId: "f1", allFarms: false });
    // A manager can move, but not see every farm at once.
    expect(resolveFarm({ farmId: "f1", role: "manager" }, farms, ALL_FARMS)).toEqual({ farmId: "f1", allFarms: false });
    expect(resolveFarm({ farmId: "f1", role: "manager" }, farms, "f2").farmId).toBe("f2");
    // Staff stay on their own farm whatever the cookie says.
    expect(resolveFarm({ farmId: "f1", role: "staff" }, farms, "f2")).toEqual({ farmId: "f1", allFarms: false });
  });

  it("has nothing to add up with one farm, and falls back when their own farm is gone", () => {
    expect(resolveFarm({ farmId: "f1", role: "owner" }, farms.slice(0, 1), ALL_FARMS).allFarms).toBe(false);
    expect(resolveFarm({ farmId: "closed", role: "staff" }, farms, null).farmId).toBe("f1");
    expect(resolveFarm({ farmId: "f9", role: "owner" }, [], null).farmId).toBe("f9");
  });
});
