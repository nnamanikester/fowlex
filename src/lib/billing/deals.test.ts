import { describe, expect, it } from "vitest";

import { dealAt, dealsInForce, sendDealEndingNotices } from "./deals";
import { quoteFor } from "./quote";
import { outbox } from "@/lib/email";
import { createPlan } from "@/lib/plans/service";
import { DealModel } from "@/models/deal";
import { actor, seatActors, seatMember } from "@/test/actors";
import { setupTestDb } from "@/test/db";

setupTestDb();

const GROWTH = {
  name: "Growth",
  monthlyKobo: 6_000_000,
  yearlyKobo: 60_000_000,
  farmsIncluded: 2,
  extraFarmKobo: 2_000_000,
  limits: {},
};

async function business() {
  const ada = actor({ email: "ada@farm.ng" });
  await seatActors();
  return ada;
}

const deal = (businessId: string, fields: Record<string, unknown> = {}) =>
  DealModel.create({
    businessId,
    kind: "percent",
    value: 30,
    applies: "both",
    startsAt: new Date("2027-01-01T00:00:00+01:00"),
    reason: "Launch partner pricing",
    ...fields,
  });

describe("the deal in force", () => {
  it("counts from its start to its end, and not once ended early", async () => {
    const { businessId } = await business();
    const d = await deal(businessId, { endsAt: new Date("2027-03-31T23:59:59+01:00") });
    expect(await dealAt(businessId, new Date("2026-12-31T12:00:00Z"))).toBeNull();
    expect((await dealAt(businessId, new Date("2027-03-15T05:00:00Z")))!.value).toBe(30);
    expect(await dealAt(businessId, new Date("2027-04-01T05:00:00Z"))).toBeNull();
    await DealModel.updateOne({ _id: d._id, businessId }, { endedAt: new Date("2027-02-01T00:00:00Z") });
    expect(await dealAt(businessId, new Date("2027-01-15T05:00:00Z"))).not.toBeNull();
    expect(await dealAt(businessId, new Date("2027-02-15T05:00:00Z"))).toBeNull();
  });

  it("a 30% deal ending 31 March prices the March renewal discounted and the April one in full", async () => {
    const { businessId } = await business();
    const growth = await createPlan(GROWTH);
    await deal(businessId, { endsAt: new Date("2027-03-31T23:59:59+01:00") });
    const at = (iso: string) =>
      quoteFor(businessId, { planId: growth.id, interval: "monthly", farms: 2, at: new Date(iso) });
    const march = (await at("2027-03-15T05:30:00Z")).price;
    expect(march).toMatchObject({
      base: 6_000_000,
      discount: 1_800_000,
      afterDeal: 4_200_000,
      vat: 315_000,
      total: 4_515_000,
    });
    const april = (await at("2027-04-15T05:30:00Z")).price;
    expect(april).toMatchObject({ base: 6_000_000, discount: 0, vat: 450_000, total: 6_450_000 });
  });

  it("is one open deal per business", async () => {
    const { businessId } = await business();
    await deal(businessId);
    await expect(deal(businessId)).rejects.toThrow(/duplicate key/);
    await DealModel.updateMany({ businessId }, { endedAt: new Date() });
    await expect(deal(businessId)).resolves.toBeTruthy();
  });

  it("lists every deal in force across businesses, soonest to end first", async () => {
    const one = await business();
    const two = actor();
    await seatActors();
    await deal(one.businessId, { startsAt: new Date(Date.now() - 1000) });
    await deal(two.businessId, { startsAt: new Date(Date.now() - 1000), endsAt: new Date(Date.now() + 86_400_000) });
    const listed = await dealsInForce();
    expect(listed.map((d) => [d.business.id, d.business.name])).toEqual([
      [two.businessId, "Fowlex Farms"],
      [one.businessId, "Fowlex Farms"],
    ]);
  });
});

describe("deal-ending notices", () => {
  it("tells the owners once, a week before a deal ends", async () => {
    const ada = await business();
    await seatMember(ada);
    const now = new Date("2027-03-25T05:30:00Z");
    await deal(ada.businessId, { endsAt: new Date("2027-03-31T23:59:59+01:00") });
    // One that ends later isn't due yet.
    const other = actor({ email: "bola@farm.ng" });
    await seatActors();
    await deal(other.businessId, { endsAt: new Date("2027-05-01T00:00:00Z") });
    outbox().length = 0;
    expect(await sendDealEndingNotices(now, "https://app.fowlex.com")).toBe(1);
    expect(outbox()).toHaveLength(1);
    const [mail] = outbox();
    expect(mail.to).toBe("ada@farm.ng");
    expect(mail.subject).toBe("Your Fowlex deal ends on 31 March 2027");
    expect(mail.text).toContain("30% off");
    expect(mail.text).toContain("https://app.fowlex.com/settings/billing");
    // Told once.
    expect(await sendDealEndingNotices(now, "https://app.fowlex.com")).toBe(0);
    expect(outbox()).toHaveLength(1);
  });
});
