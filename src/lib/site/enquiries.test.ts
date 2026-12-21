import { beforeEach, describe, expect, it } from "vitest";

import { checkEnquiry, saveEnquiry } from "./enquiries";
import { outbox } from "@/lib/email";
import { PlatformSettingsModel } from "@/models/platform-settings";
import { SiteEnquiryModel } from "@/models/site-enquiry";
import { setupTestDb } from "@/test/db";

setupTestDb();

const ADA = {
  want: "walkthrough",
  name: "Ada Obi",
  phone: "0803 123 4567",
  email: "Ada@Farm.ng",
  farm: "1,000 to 5,000",
  message: "",
};
const at = (minutes: number) => new Date(Date.UTC(2026, 11, 21, 9, minutes));
const support = (email: string) =>
  PlatformSettingsModel.updateOne({ key: "platform" }, { $set: { supportEmail: email } }, { upsert: true });

beforeEach(() => outbox().splice(0));

describe("asking Fowlex on fowlex.com", () => {
  it("checks each field in words, and asks for a message unless it's a walkthrough", () => {
    expect(checkEnquiry({}).errors).toEqual({
      name: "Tell us your name.",
      phone: "Enter a phone number we can call or WhatsApp.",
    });
    expect(checkEnquiry({ ...ADA, email: "ada@" }).errors).toEqual({ email: "Check the email, or leave it empty." });
    expect(checkEnquiry({ ...ADA, want: "question" }).errors).toEqual({ message: "Tell us a little about it." });
    // Anything unknown falls back, and nothing runs long.
    const { values } = checkEnquiry({ ...ADA, want: "hack", farm: "a million", name: "x".repeat(200) });
    expect(values).toMatchObject({ want: "walkthrough", farm: "", email: "ada@farm.ng" });
    expect(values.name).toHaveLength(80);
  });

  it("keeps a walkthrough request with where it came from, and emails the support inbox", async () => {
    await support("support@fowlex.com");
    expect(
      await saveEnquiry({ ...ADA, source: { utm_source: "whatsapp", evil: 1 } }, { ip: "1.2.3.4", now: at(0) }),
    ).toEqual({ ok: true });
    expect(await SiteEnquiryModel.findOne().lean()).toMatchObject({
      want: "walkthrough",
      name: "Ada Obi",
      phone: "0803 123 4567",
      email: "ada@farm.ng",
      farm: "1,000 to 5,000",
      source: { utm_source: "whatsapp" },
      ip: "1.2.3.4",
      handledAt: null,
    });
    expect(outbox()).toHaveLength(1);
    expect(outbox()[0]).toMatchObject({ to: "support@fowlex.com", subject: "A free walkthrough: Ada Obi" });
    expect(outbox()[0].text).toContain("0803 123 4567");
    expect(outbox()[0].text).toContain("whatsapp");
  });

  it("saves nothing when a field is wrong, and sends no email without a support inbox", async () => {
    expect(await saveEnquiry({ ...ADA, phone: "12" }, { ip: "1.2.3.4", now: at(0) })).toEqual({
      ok: false,
      errors: { phone: "Enter a phone number we can call or WhatsApp." },
    });
    expect(await SiteEnquiryModel.countDocuments()).toBe(0);
    await saveEnquiry(
      { ...ADA, want: "partner", message: "We run a feed mill in Ibadan." },
      { ip: "1.2.3.4", now: at(0) },
    );
    expect(await SiteEnquiryModel.countDocuments()).toBe(1);
    expect(outbox()).toEqual([]);
  });

  it("holds one address to five an hour", async () => {
    for (let i = 0; i < 5; i++) await saveEnquiry(ADA, { ip: "5.6.7.8", now: at(i) });
    await expect(saveEnquiry(ADA, { ip: "5.6.7.8", now: at(6) })).rejects.toMatchObject({ status: 429 });
    // Another address is its own.
    expect(await saveEnquiry(ADA, { ip: "9.9.9.9", now: at(6) })).toEqual({ ok: true });
  });
});
