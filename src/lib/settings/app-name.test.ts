import { describe, expect, it } from "vitest";

import { appNameOf } from "./rules";
import { readSettings, updateSettings } from "./service";
import type { CurrentUser } from "@/lib/auth/current-user";
import { farmBrand } from "@/lib/emails/send";
import { shopOffer, shopSettings, updateShop } from "@/lib/shop/service";
import { makeFarm } from "@/test/farm";
import { oid, setupTestDb } from "@/test/db";

setupTestDb();

async function owner(): Promise<CurrentUser> {
  const farm = await makeFarm({ name: "Green Acres" });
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

describe("the app name and the business name", () => {
  it("goes by the app name day to day, and the business name until one is set", () => {
    expect(appNameOf({ appName: "Kester Birds", businessName: "Kester Agro Ltd" })).toBe("Kester Birds");
    expect(appNameOf({ appName: "  ", businessName: "Kester Agro Ltd" })).toBe("Kester Agro Ltd");
    expect(appNameOf({ appName: null, businessName: null })).toBe("");
  });

  it("keeps both: the business name for papers, the app name for emails and the order link", async () => {
    const actor = await owner();
    const form = await readSettings(actor.businessId);
    expect(form.appName).toBe("");
    // An older form without the field saves no app name.
    const older: Record<string, unknown> = { ...form };
    delete older.appName;
    await updateSettings(actor, { ...older, businessName: "Kester Agro Ltd" });
    expect(await readSettings(actor.businessId)).toMatchObject({ businessName: "Kester Agro Ltd", appName: "" });
    expect((await farmBrand(actor.businessId)).name).toBe("Kester Agro Ltd");

    await updateSettings(actor, { ...form, businessName: "Kester Agro Ltd", appName: "  Kester Birds " });
    expect(await readSettings(actor.businessId)).toMatchObject({
      businessName: "Kester Agro Ltd",
      appName: "Kester Birds",
    });
    expect((await farmBrand(actor.businessId)).name).toBe("Kester Birds");
    await updateShop(actor, { enabled: true, prices: [{ name: "", pricing: "perKg", priceKobo: 320_000 }] });
    // The order link is the business's slug, whatever it's called.
    const slug = (await shopSettings(actor.businessId)).slug!;
    expect(slug).toBe("green-acres");
    expect((await shopOffer(slug))!.farm.name).toBe("Kester Birds");

    await expect(updateSettings(actor, { ...form, appName: "x".repeat(61) })).rejects.toMatchObject({
      field: "appName",
    });
  });
});
