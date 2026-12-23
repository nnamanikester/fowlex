import { describe, expect, it } from "vitest";

import { addFarm, assertCanAddFarm, closeFarm, listFarms, reopenFarm, updateFarm } from "./manage";
import { farmOptions } from "./options";
import { validateFarm } from "./rules";
import type { CurrentUser } from "@/lib/auth/current-user";
import { createBatch } from "@/lib/batches/service";
import { createHouse } from "@/lib/houses/service";
import { FarmModel } from "@/models/farm";
import { actor, seatActors } from "@/test/actors";
import { setupTestDb } from "@/test/db";

setupTestDb();

/** An owner whose first farm has a house with 1,000 birds in it, and a stranger's business. */
async function ownerWithBirds() {
  const owner = actor();
  const stranger = actor();
  await seatActors();
  const house = await createHouse(owner, { name: "House 1", capacity: 5000 });
  await createHouse(owner, { name: "House 2", capacity: 5000 });
  await createBatch(
    owner,
    {
      houseId: house.id,
      placedOn: "2026-11-10",
      breed: "Ross 308",
      delivered: 1000,
      pricePerChickKobo: 85_000,
      targetSellAgeDays: 42,
      targetWeightGrams: 2200,
    },
    {},
    "2026-12-01",
  );
  return { owner, stranger };
}

describe("farm rules", () => {
  it("asks for a name and keeps the rest short", () => {
    expect(validateFarm({ name: "South site", state: "Oyo", address: "" })).toEqual({});
    expect(validateFarm({ name: "  " }).name).toBe("Give the farm a name, like South site.");
    expect(validateFarm({ name: "x".repeat(61) }).name).toBe("Use at most 60 characters.");
    expect(validateFarm({ name: "A", state: 4 }).state).toBe("Enter the state.");
    expect(validateFarm({ name: "A", state: "x".repeat(41) }).state).toBe("Use at most 40 characters.");
    expect(validateFarm({ name: "A", address: 4 }).address).toBe("Enter the address.");
    expect(validateFarm({ name: "A", address: "x".repeat(201) }).address).toBe("Use at most 200 characters.");
    expect(validateFarm({ name: "A", logTime: "05:00" })).toEqual({});
    expect(validateFarm({ name: "A", logTime: "12:30" }).logTime).toBe("Choose a time between 05:00 and 12:00.");
  });
});

describe("the business's farms", () => {
  it("lists each farm with its houses and live birds", async () => {
    const { owner } = await ownerWithBirds();
    const south = await addFarm(owner, { name: "  South   site ", state: "Oyo", address: " 4 Ring Road " });
    expect(south).toMatchObject({ name: "South site", state: "Oyo", address: "4 Ring Road", status: "active" });
    expect(await listFarms(owner.businessId)).toEqual([
      expect.objectContaining({ id: owner.farmId, houses: 2, liveBirds: 1000, status: "active" }),
      expect.objectContaining({ id: south.id, houses: 0, liveBirds: 0 }),
    ]);
    // A new farm is in the switcher straight away.
    expect((await farmOptions(owner.businessId)).map((f) => f.id)).toContain(south.id);
  });

  it("refuses a farm with no name, or a name another farm has", async () => {
    const { owner } = await ownerWithBirds();
    await expect(addFarm(owner, { name: "" })).rejects.toMatchObject({ status: 400, field: "name" });
    await addFarm(owner, { name: "South site" });
    await expect(addFarm(owner, { name: "SOUTH SITE" })).rejects.toMatchObject({ status: 409, field: "name" });
    // Another business may use the same name.
    const other = actor();
    await seatActors();
    await expect(addFarm(other, { name: "South site" })).resolves.toMatchObject({ name: "South site" });
  });

  it("lets every business add farms, until plans set a limit", async () => {
    const { owner } = await ownerWithBirds();
    await expect(assertCanAddFarm(owner)).resolves.toBeUndefined();
  });

  it("saves a farm's details", async () => {
    const { owner } = await ownerWithBirds();
    const south = await addFarm(owner, { name: "South site" });
    const saved = await updateFarm(owner, south.id, { name: "South farm", state: "Ogun", address: "Km 4" });
    expect(saved).toMatchObject({ id: south.id, name: "South farm", state: "Ogun", address: "Km 4", logTime: "07:00" });
    // Its daily log time: kept when not given, changed when it is, refused off the list.
    expect(await updateFarm(owner, south.id, { name: "South farm", logTime: "06:30" })).toMatchObject({
      logTime: "06:30",
    });
    expect(await updateFarm(owner, south.id, { name: "South farm" })).toMatchObject({ logTime: "06:30" });
    await expect(updateFarm(owner, south.id, { name: "South farm", logTime: "23:00" })).rejects.toMatchObject({
      status: 400,
      field: "logTime",
    });
    // Keeping its own name is fine; taking another farm's isn't.
    await expect(updateFarm(owner, south.id, { name: "South farm" })).resolves.toMatchObject({ name: "South farm" });
    await expect(updateFarm(owner, south.id, { name: "fowlex farms" })).rejects.toMatchObject({ status: 409 });
    await expect(updateFarm(owner, south.id, { name: "" })).rejects.toMatchObject({ status: 400 });
  });

  it("never reaches another business's farm", async () => {
    const { owner, stranger } = await ownerWithBirds();
    for (const act of [
      () => updateFarm(owner, stranger.farmId, { name: "Mine now" }),
      () => closeFarm(owner, stranger.farmId),
      () => reopenFarm(owner, stranger.farmId),
      () => closeFarm(owner, "not-an-id"),
    ])
      await expect(act()).rejects.toMatchObject({ status: 404 });
    const theirs = await FarmModel.findOne({ _id: stranger.farmId, businessId: stranger.businessId }).lean();
    expect(theirs).toMatchObject({ name: "Fowlex Farms", status: "active" });
    expect((await listFarms(owner.businessId)).map((f) => f.id)).not.toContain(stranger.farmId);
  });

  it("closes a farm only once its birds are gone, and keeps the last one open", async () => {
    const { owner } = await ownerWithBirds();
    await expect(closeFarm(owner, owner.farmId)).rejects.toMatchObject({
      status: 409,
      message: "Fowlex Farms still has 1,000 live birds. Sell or close its batches first.",
    });

    const south = await addFarm(owner, { name: "South site" });
    const closed = await closeFarm(owner, south.id);
    expect(closed).toMatchObject({ id: south.id, status: "closed" });
    // Closed farms leave the switcher but stay on the list, last.
    expect((await farmOptions(owner.businessId)).map((f) => f.id)).toEqual([owner.farmId]);
    expect((await listFarms(owner.businessId)).map((f) => f.status)).toEqual(["active", "closed"]);
    // Closing it again changes nothing.
    await expect(closeFarm(owner, south.id)).resolves.toMatchObject({ status: "closed" });

    // With no birds anywhere, the only working farm still stays open.
    const lone: CurrentUser = actor();
    await seatActors();
    await expect(closeFarm(lone, lone.farmId)).rejects.toMatchObject({ status: 409, code: "last_farm" });
  });

  it("opens a closed farm again", async () => {
    const { owner } = await ownerWithBirds();
    const south = await addFarm(owner, { name: "South site" });
    await closeFarm(owner, south.id);
    expect(await reopenFarm(owner, south.id)).toMatchObject({ status: "active" });
    expect((await farmOptions(owner.businessId)).map((f) => f.id)).toEqual([owner.farmId, south.id]);
    await expect(reopenFarm(owner, south.id)).resolves.toMatchObject({ status: "active" });
  });
});
