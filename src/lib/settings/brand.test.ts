import { afterEach, describe, expect, it, vi } from "vitest";
import { Types } from "mongoose";

import { readBrand, readSettings, updateBrand, updateSettings } from "./service";
import type { CurrentUser } from "@/lib/auth/current-user";
import { farmBrand } from "@/lib/emails/send";
import * as features from "@/lib/plans/features";
import { shopOffer, shopSettings, updateShop } from "@/lib/shop/service";
import { SettingsModel } from "@/models/settings";
import { makeFarm } from "@/test/farm";
import { oid, setupTestDb } from "@/test/db";

setupTestDb();
afterEach(() => vi.restoreAllMocks());

async function owner(name = "Green Acres"): Promise<CurrentUser> {
  const farm = await makeFarm({ name });
  return {
    id: String(oid()),
    accountId: String(oid()),
    access: { allFarms: true, farmIds: [] },
    farmId: String(farm._id),
    businessId: String(farm.businessId),
    name: "Ada",
    email: "a@f.com",
    role: "owner",
  };
}

const NONE = { primary: null, accent: null, theme: null };

describe("the business's own colours", () => {
  it("start as none, Fowlex's own look, and are saved as typed codes made tidy", async () => {
    const actor = await owner();
    expect(await readBrand(actor.businessId)).toEqual({ brand: NONE, logoUrl: null });
    expect((await readSettings(actor.businessId)).brand).toEqual(NONE);
    expect((await farmBrand(actor.businessId)).colours).toBeNull();

    expect(await updateBrand(actor, { primary: "1f6f43", accent: "" })).toEqual({
      primary: "#1F6F43",
      accent: null,
      theme: null,
    });
    expect((await readSettings(actor.businessId)).brand.primary).toBe("#1F6F43");
    expect((await farmBrand(actor.businessId)).colours?.primary.base).toBe("#1F6F43");
  });

  it("take a ready theme's two colours, and go back to Fowlex's with none", async () => {
    const actor = await owner();
    expect(await updateBrand(actor, { theme: "harbour" })).toEqual({
      primary: "#1D3F6E",
      accent: "#E4572E",
      theme: "harbour",
    });
    expect(await updateBrand(actor, { primary: "", accent: "", theme: null })).toEqual(NONE);
  });

  it("refuse a code that isn't a colour, naming the field, and change nothing", async () => {
    const actor = await owner();
    await updateBrand(actor, { primary: "#1F6F43" });
    await expect(updateBrand(actor, { primary: "#1F6F43", accent: "orange" })).rejects.toMatchObject({
      status: 400,
      code: "invalid_brand",
      field: "accent",
    });
    expect((await readBrand(actor.businessId)).brand.accent).toBeNull();
  });

  it("are refused when the business's plan doesn't include them", async () => {
    const actor = await owner();
    vi.spyOn(features, "planAllows").mockReturnValue(false);
    await expect(updateBrand(actor, { primary: "#1F6F43" })).rejects.toMatchObject({
      status: 403,
      code: "feature_locked",
    });
  });

  it("stay when the rest of the settings are saved, and belong to one business only", async () => {
    const actor = await owner();
    const other = await owner("Harbour Birds");
    await updateBrand(actor, { primary: "#1F6F43" });
    await updateBrand(other, { primary: "#1D3F6E" });
    const form = await readSettings(actor.businessId);
    await updateSettings(actor, { ...form, brand: NONE, phone: "0803 000 0000" });
    expect((await readSettings(actor.businessId)).brand.primary).toBe("#1F6F43");
    expect((await readSettings(other.businessId)).brand.primary).toBe("#1D3F6E");
  });

  it("reach the order page, and settings saved before there were colours read as none", async () => {
    const actor = await owner();
    await updateShop(actor, { enabled: true, prices: [{ name: "", pricing: "perKg", priceKobo: 320_000 }] });
    const slug = (await shopSettings(actor.businessId)).slug!;
    expect((await shopOffer(slug))!.brand).toEqual(NONE);
    await updateBrand(actor, { primary: "#1F6F43" });
    expect((await shopOffer(slug))!.brand.primary).toBe("#1F6F43");

    // As older settings are stored: no brand at all.
    await SettingsModel.collection.updateOne(
      { businessId: new Types.ObjectId(actor.businessId) },
      { $unset: { brand: "" } },
    );
    expect((await shopOffer(slug))!.brand).toEqual(NONE);
    expect((await farmBrand(actor.businessId)).colours).toBeNull();
  });
});
