import { describe, expect, it } from "vitest";

import { chicksOptions } from "./chicks-options";
import { createHouse } from "@/lib/houses/service";
import { createSupplier } from "@/lib/suppliers/service";
import { actor, seatActors } from "@/test/actors";
import { setupTestDb } from "@/test/db";

setupTestDb();

describe("what adding a batch starts from", () => {
  it("gives the farm's houses with their farm, the open hatcheries, and what the role may do", async () => {
    const owner = actor({ email: "a@f.com" });
    await seatActors();
    await createHouse(owner, { name: "House 1", capacity: 1000 });
    const zartech = await createSupplier(owner, { name: "Zartech", supplies: ["chicks"] });
    await createSupplier(owner, { name: "Feed mill", supplies: ["feed"] });

    const options = await chicksOptions(owner);
    expect(options.houses).toEqual([expect.objectContaining({ name: "House 1", farmId: owner.farmId, occupied: 0 })]);
    expect(options.hatcheries).toHaveLength(2);
    expect(options.hatcheries).toEqual(
      expect.arrayContaining([
        { id: zartech.id, name: "Zartech", chicks: true, payable: false },
        expect.objectContaining({ name: "Feed mill", chicks: false }),
      ]),
    );
    expect(options).toMatchObject({ last: null, canPay: true, canManageHouses: true });
  });

  it("gives no hatcheries to a role that can't see suppliers, and no houses to manage", async () => {
    const staff = actor({ email: "s@f.com", role: "staff" });
    await seatActors();
    const options = await chicksOptions(staff);
    expect(options).toMatchObject({ hatcheries: [], canPay: false, canManageHouses: false });
  });
});
