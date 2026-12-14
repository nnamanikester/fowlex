import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { appOrigin, farmBrand, sendTemplate } from "./send";
import { passwordReset } from "./templates";
import { outbox } from "@/lib/email";
import { makeFarm } from "@/test/farm";
import { SettingsModel } from "@/models/settings";
import { oid, setupTestDb } from "@/test/db";

setupTestDb();
beforeEach(() => outbox().splice(0));
afterEach(() => vi.unstubAllEnvs());

describe("sending in the farm's brand", () => {
  it("uses the farm's name until the business name is set, and only a PNG or JPEG logo", async () => {
    const farm = await makeFarm({ name: "Green Acres" });
    const farmId = String(farm._id);
    const businessId = String(farm.businessId);
    expect(await farmBrand(businessId)).toMatchObject({
      name: "Green Acres",
      logoUrl: null,
      origin: "https://app.fowlex.com",
    });
    // New settings name no business: the business's own name is used.
    await SettingsModel.create({ businessId, logoUrl: "https://blob.example/logo.svg" });
    expect(await farmBrand(businessId)).toMatchObject({ name: "Green Acres", logoUrl: null });
    await SettingsModel.updateOne(
      { businessId },
      {
        businessName: "Green Acres Ltd",
        logoUrl: "https://blob.example/logo.PNG?v=2",
        phone: "0803",
        email: "hi@ga.ng",
      },
    );
    expect(await farmBrand(businessId, "http://localhost:3000")).toEqual({
      name: "Green Acres Ltd",
      logoUrl: "https://blob.example/logo.PNG?v=2",
      origin: "http://localhost:3000",
      address: undefined,
      phone: "0803",
      email: "hi@ga.ng",
      // No colours of its own: Fowlex's.
      colours: null,
    });
    // A farm's id is taken for its business.
    expect((await farmBrand(farmId)).name).toBe("Green Acres Ltd");
    // A business with no records at all still gets a name: never another business's.
    expect((await farmBrand(String(oid()))).name).toBe("Fowlex");
  });

  it("sends HTML and plain text, with replies going to the farm", async () => {
    const farm = await makeFarm({ name: "Green Acres" });
    await sendTemplate(
      String(farm.businessId),
      "ada@x.ng",
      passwordReset({ name: "Ada", link: "https://a/b", minutes: 30 }),
      {
        attachments: [{ filename: "a.pdf", content: "AA==" }],
      },
    );
    expect(outbox()[0]).toMatchObject({
      to: "ada@x.ng",
      subject: "Reset your Fowlex password",
      attachments: [{ filename: "a.pdf" }],
    });
    expect(outbox()[0].html).toContain("<!DOCTYPE html>");
    expect(outbox()[0].text).toContain("Choose a new password: https://a/b");
    expect(outbox()[0].replyTo).toBeUndefined();
    await SettingsModel.create({ businessId: farm.businessId, email: "hi@ga.ng" });
    await sendTemplate(
      String(farm.businessId),
      "ada@x.ng",
      passwordReset({ name: "Ada", link: "https://a/b", minutes: 30 }),
    );
    expect(outbox()[1]).toMatchObject({ replyTo: "hi@ga.ng" });
    expect(outbox()[1].attachments).toBeUndefined();
  });

  it("knows where the app lives", () => {
    expect(appOrigin()).toBe("https://app.fowlex.com");
    vi.stubEnv("APP_URL", "https://farm.example/");
    expect(appOrigin()).toBe("https://farm.example");
  });
});
