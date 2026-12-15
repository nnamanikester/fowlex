import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { postPaymentLanded } from "./postings";
import { position } from "./platform";
import { businessWallet } from "./service";
import { createBatch } from "@/lib/batches/service";
import { checkByLink, payLinkToken, payPage, transferByLink } from "@/lib/collections/service";
import { createCustomer } from "@/lib/customers/service";
import { outbox } from "@/lib/email";
import { createHouse } from "@/lib/houses/service";
import { chargesFor, defaultSchedule } from "@/lib/money/charges";
import { chargeFee, payCharge, resetSimulator } from "@/lib/paystack/simulator";
import { quickSale } from "@/lib/sales/quick";
import { ALL_BUSINESSES } from "@/lib/tenancy/context";
import { BusinessModel } from "@/models/business";
import { WalletTransactionModel } from "@/models/wallet-transaction";
import { actor, seatActors } from "@/test/actors";
import { setupTestDb } from "@/test/db";
import { feesPaidBy } from "@/test/money";

setupTestDb();
beforeEach(() => {
  vi.stubEnv("PAYSTACK_SECRET_KEY", "");
  vi.stubEnv("PAYSTACK_SIMULATE", "1");
  resetSimulator();
  outbox().length = 0;
});
afterEach(() => vi.unstubAllEnvs());

const TODAY = "2026-11-28";
const NG = { countryCode: "NG", currency: "NGN" };
const N = (naira: number) => naira * 100;

/** Fowlex Farms with an unpaid ₦50,000 invoice (10 birds at ₦5,000) to a customer with an email. */
async function bill() {
  const owner = actor({ email: "a@f.com" });
  await seatActors();
  await BusinessModel.updateOne({ _id: owner.businessId }, { name: "Fowlex Farms" });
  const house = await createHouse(owner, { name: "House 1", capacity: 5000 });
  await createBatch(
    owner,
    {
      houseId: house.id,
      placedOn: "2026-10-15",
      breed: "Ross 308",
      delivered: 100,
      pricePerChickKobo: 85_000,
      targetSellAgeDays: 42,
      targetWeightGrams: 2200,
    },
    { confirm: true },
    TODAY,
  );
  await createCustomer(owner, { name: "The Grill", type: "lounge", phone: "08031234567", email: "pay@grill.ng" });
  const { invoice } = await quickSale(
    owner,
    { birds: 10, pricing: "perBird", priceKobo: N(5_000), paidBy: "later", phone: "0803 123 4567" },
    TODAY,
  );
  return { owner, invoice };
}

describe("one split for a payment, everywhere", () => {
  it("a ₦50,000 payment, the customer paying Paystack's fee on top: the same split on the pay page, the receipt and the ledger", async () => {
    const { owner, invoice } = await bill();
    const token = await payLinkToken(owner.businessId, invoice.id);

    // The pay page, before paying: ₦50,000 and Paystack's ₦862.95 on top; the farm gets ₦50,000.
    const page = (await payPage(token))!;
    expect(page.charges).toMatchObject({
      feePaidBy: "customer",
      amount: N(50_000),
      paystackFee: 86_295,
      total: 5_086_295,
      fowlexCharge: 0,
      net: N(50_000),
    });

    // Paid by transfer: the account asks that total, and the receipt lists the same split.
    const account = await transferByLink(token);
    expect(account.charges).toEqual(page.charges);
    expect(account.amountKobo).toBe(page.charges.total);
    payCharge(account.reference);
    expect((await checkByLink(token, account.id)).status).toBe("paid");
    const receipt = outbox().find((m) => m.to === "pay@grill.ng" && /Payment received/.test(m.subject))!;
    expect(receipt.text).toContain("Paid: ₦50,000.00");
    expect(receipt.text).toContain("Paystack's fee, paid by you on top: ₦862.95");
    expect(receipt.text).toContain("You paid in all: ₦50,862.95");
    expect(receipt.text).toContain("Fowlex Farms receives: ₦50,000.00");
    expect(receipt.text).not.toContain("Fowlex's charge");

    // Booked from that split as it landed: the farm's line is the bill, the platform's what
    // Paystack kept of the total (its real fee on it).
    const real = chargeFee(5_086_295);
    const lines = await WalletTransactionModel.find({ reference: account.reference })
      .setOptions(ALL_BUSINESSES)
      .sort({ ownerType: -1 })
      .lean();
    expect(lines.map((l) => [l.ownerType, l.amount, l.charge, l.balanceAfter])).toEqual([
      ["platform", 5_086_295, real, 5_086_295 - real],
      ["business", N(50_000), 0, N(50_000)],
    ]);
    expect(await position(NG)).toMatchObject({ platform: 5_086_295 - real, held: N(50_000) });
  });

  it("a ₦50,000 payment, the business paying Paystack's fee: the same split on the pay page, the receipt and the ledger", async () => {
    const { owner, invoice } = await bill();
    await feesPaidBy("business");
    const token = await payLinkToken(owner.businessId, invoice.id);

    // The pay page, before paying.
    const page = (await payPage(token))!;
    expect(page.charges).toMatchObject({ amount: N(50_000), paystackFee: N(850), fowlexCharge: 0, net: N(49_150) });

    // Paid by transfer: the receipt lists the same charges.
    const account = await transferByLink(token);
    expect(account.charges).toEqual(page.charges);
    payCharge(account.reference);
    expect((await checkByLink(token, account.id)).status).toBe("paid");
    const receipt = outbox().find((m) => m.to === "pay@grill.ng" && /Payment received/.test(m.subject))!;
    expect(receipt.text).toContain("Paid: ₦50,000.00");
    expect(receipt.text).toContain("Paystack's fee, paid by Fowlex Farms: ₦850.00");
    expect(receipt.text).toContain("Fowlex Farms receives: ₦49,150.00");
    expect(receipt.text).not.toContain("Fowlex's charge");

    // Booked by the ledger from that split as it landed: the platform and the farm each gain ₦49,150.
    const lines = await WalletTransactionModel.find({ reference: account.reference })
      .setOptions(ALL_BUSINESSES)
      .sort({ ownerType: -1 })
      .lean();
    expect(lines.map((l) => [l.ownerType, l.amount, l.charge, l.balanceAfter, l.purpose])).toEqual([
      ["platform", N(50_000), N(850), N(49_150), `Payment for ${invoice.number} from The Grill`],
      ["business", N(50_000), N(850), N(49_150), `Payment for ${invoice.number} from The Grill`],
    ]);
    expect(await position(NG)).toMatchObject({ platform: N(49_150), held: N(49_150), ours: 0 });
  });

  it("books Fowlex's charge as the difference between the two legs: Fowlex's own", async () => {
    const owner = actor();
    await seatActors();
    const schedule = {
      ...defaultSchedule(NG),
      fowlex: { growth: { payment: { percentBps: 100, flatMinor: 0 }, payout: { percentBps: 0, flatMinor: 0 } } },
    };
    // The customer paying Paystack's fee: the platform keeps the bill, the farm the bill less 1%.
    const charges = chargesFor({ kind: "payment", amount: N(50_000), schedule, planKey: "growth" });
    const [platform, farm] = await postPaymentLanded({ businessId: owner.businessId, charges, reference: "pay_1" });
    expect([platform.balanceAfter, farm.balanceAfter]).toEqual([N(50_000), N(49_500)]);
    expect((await businessWallet(owner.businessId)).balance).toBe(N(49_500));
    expect((await position(NG)).ours).toBe(N(500));
    // The business paying it: both lose Paystack's ₦850; Fowlex still keeps its ₦500.
    const theirs = chargesFor({
      kind: "payment",
      amount: N(50_000),
      schedule: { ...schedule, feePaidBy: "business" },
      planKey: "growth",
    });
    await postPaymentLanded({ businessId: owner.businessId, charges: theirs, reference: "pay_3" });
    expect((await businessWallet(owner.businessId)).balance).toBe(N(49_500) + N(48_650));
    expect((await position(NG)).ours).toBe(N(1_000));
    // A payout's split can't be booked as money landing.
    await expect(
      postPaymentLanded({
        businessId: owner.businessId,
        charges: chargesFor({ kind: "payout", amount: N(1_000), schedule }),
        reference: "pay_2",
      }),
    ).rejects.toThrow("needs a payment's charges");
  });
});
