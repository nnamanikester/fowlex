import { describe, expect, it } from "vitest";

import { ALL_FARMS, canSeeAllFarms, describeAccess, farmsWithin, NO_FARM, ownFarm, resolveFarm } from "./view";

const farms = [
  { id: "f1", name: "North site", state: "Ogun" },
  { id: "f2", name: "South site", state: "Oyo" },
  { id: "f3", name: "East site", state: "Lagos" },
];
const EVERY = { allFarms: true, farmIds: [] };
const FIRST_TWO = { allFarms: false, farmIds: ["f1", "f2"] };

describe("a member's farms", () => {
  it("are every working farm, or the ones chosen for them", () => {
    expect(farmsWithin(EVERY, farms)).toEqual(farms);
    expect(farmsWithin(FIRST_TWO, farms).map((f) => f.id)).toEqual(["f1", "f2"]);
    // A chosen farm that closed (left out of the working farms) is gone from theirs.
    expect(farmsWithin({ allFarms: false, farmIds: ["f9", "f2"] }, farms).map((f) => f.id)).toEqual(["f2"]);
  });

  it("read as 'All farms' or their names on the team page", () => {
    expect(describeAccess(EVERY, farms)).toBe("All farms");
    expect(describeAccess(FIRST_TWO, farms)).toBe("North site, South site");
    expect(describeAccess({ allFarms: false, farmIds: [] }, farms)).toBe("No farm");
  });

  it("let owners and finance on every farm see them all at once; nobody else", () => {
    expect(canSeeAllFarms("owner", EVERY) && canSeeAllFarms("finance", EVERY)).toBe(true);
    expect(canSeeAllFarms("owner", FIRST_TWO)).toBe(false);
    expect(["manager", "sales", "staff", "customer"].some((r) => canSeeAllFarms(r as never, EVERY))).toBe(false);
  });
});

describe("which farm someone is looking at", () => {
  it("follows the choice when it's one of theirs, else the whole business for those who may see it", () => {
    const owner = { role: "owner" as const, access: EVERY };
    expect(resolveFarm(owner, farms, "f3")).toEqual({ farmId: "f3", allFarms: false, noFarm: false });
    expect(resolveFarm(owner, farms, ALL_FARMS)).toEqual({ farmId: "f1", allFarms: true, noFarm: false });
    // Nothing chosen yet: the whole business first, for those who may see it.
    expect(resolveFarm(owner, farms, undefined)).toEqual({ farmId: "f1", allFarms: true, noFarm: false });
    // A farm that isn't the business's (or was closed) is ignored.
    expect(resolveFarm(owner, farms, "elsewhere")).toEqual({ farmId: "f1", allFarms: true, noFarm: false });
    // Finance on every farm too; a manager on every farm lands on the first.
    expect(resolveFarm({ role: "finance", access: EVERY }, farms, null).allFarms).toBe(true);
    expect(resolveFarm({ role: "manager", access: EVERY }, farms, null)).toEqual({
      farmId: "f1",
      allFarms: false,
      noFarm: false,
    });
  });

  it("never lands a member on a farm that isn't theirs, whatever the cookie says", () => {
    const manager = { role: "manager" as const, access: FIRST_TWO };
    expect(resolveFarm(manager, farms, "f2").farmId).toBe("f2");
    expect(resolveFarm(manager, farms, "f3")).toEqual({ farmId: "f1", allFarms: false, noFarm: false });
    expect(resolveFarm(manager, farms, ALL_FARMS)).toEqual({ farmId: "f1", allFarms: false, noFarm: false });
    // An owner on some farms can't see every farm at once either.
    expect(resolveFarm({ role: "owner", access: FIRST_TWO }, farms, ALL_FARMS).allFarms).toBe(false);
    const staff = { role: "staff" as const, access: { allFarms: false, farmIds: ["f2"] } };
    expect(resolveFarm(staff, farms, "f1").farmId).toBe("f2");
  });

  it("has nothing to add up with one farm, and no farm when theirs are gone", () => {
    expect(resolveFarm({ role: "owner", access: EVERY }, farms.slice(0, 1), ALL_FARMS).allFarms).toBe(false);
    const gone = { role: "staff" as const, access: { allFarms: false, farmIds: ["closed"] } };
    expect(resolveFarm(gone, farms, null)).toEqual({ farmId: NO_FARM, allFarms: false, noFarm: true });
    expect(resolveFarm({ role: "owner", access: EVERY }, [], null)).toEqual({
      farmId: NO_FARM,
      allFarms: false,
      noFarm: true,
    });
    expect(resolveFarm({ role: "customer", access: { allFarms: false, farmIds: [] } }, farms, "f1").noFarm).toBe(true);
  });
});

describe("the farm a record goes to while every farm is in view", () => {
  it("is the one chosen, when it's one of theirs", () => {
    const mine = farmsWithin(FIRST_TWO, farms);
    expect(ownFarm(mine, "f2")?.id).toBe("f2");
    expect(ownFarm(mine, "f3")).toBeUndefined();
    expect(ownFarm(mine, undefined)).toBeUndefined();
    expect(ownFarm(mine, { $ne: null })).toBeUndefined();
  });
});
