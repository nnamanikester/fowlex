import { createBatch } from "@/lib/batches/service";
import { createHouse } from "@/lib/houses/service";
import { createItem } from "@/lib/inventory/items";
import type { FeePayer } from "@/lib/money/charges";
import { regionOfBusiness } from "@/lib/money/region";
import { createSupplier } from "@/lib/suppliers/service";
import { post } from "@/lib/wallets/ledger";
import { businessWallet, platformWallet } from "@/lib/wallets/service";
import { PlatformSettingsModel } from "@/models/platform-settings";
import { actor, seatActors } from "@/test/actors";

export const TODAY = "2026-11-26";

/** A farm with an owner, a manager, feed in stock terms, a batch and two suppliers (one payable). */
export async function moneyFarm() {
  const owner = actor({ email: "a@f.com" });
  const manager = actor({ farmId: owner.farmId, role: "manager" });
  await seatActors();
  const feed = await createItem(owner, {
    name: "Starter feed",
    category: "feed",
    unit: "bag",
    unitKg: 25,
    reorderLevel: 10,
  });
  const drug = await createItem(owner, { name: "Amprolium", category: "medication", unit: "sachet" });
  const house = await createHouse(owner, { name: "House 1", capacity: 5000 });
  const { batch } = await createBatch(
    owner,
    {
      houseId: house.id,
      placedOn: "2026-11-02",
      breed: "Ross 308",
      delivered: 1000,
      pricePerChickKobo: 85_000,
      targetSellAgeDays: 42,
      targetWeightGrams: 2200,
    },
    {},
    TODAY,
  );
  const mill = await createSupplier(owner, {
    name: "Feed mill",
    supplies: ["feed"],
    bank: { bankCode: "058", accountNumber: "0123456781" },
  });
  const failing = await createSupplier(owner, {
    name: "Bad account",
    bank: { bankCode: "058", accountNumber: "0123450002" },
  });
  const cashOnly = await createSupplier(owner, { name: "Market woman" });
  const purchase = (over: Record<string, unknown> = {}) => ({
    date: TODAY,
    supplierId: mill.id,
    lines: [{ itemId: feed.id, quantity: 20, unitCostKobo: 1_800_000 }],
    method: "later",
    ...over,
  });
  // Money in the wallet to pay from: as much as the simulator's Paystack balance starts with.
  await fundWallet(owner.businessId, 1_000_000_000);
  return { owner, manager, feed, drug, batch, mill, failing, cashOnly, purchase };
}

/**
 * Who pays Paystack's fee on money in, in Nigeria, for a test: the customer on top (the default,
 * as Fowlex's Paystack is set) or the business, as if the console saved it.
 */
export async function feesPaidBy(feePaidBy: FeePayer) {
  await PlatformSettingsModel.updateOne(
    { key: "platform" },
    { $set: { feeSchedules: [{ countryCode: "NG", currency: "NGN", feePaidBy, transfer: [], fowlex: [] }] } },
    { upsert: true },
  );
}

/**
 * Puts money in a business's wallet for a test, as if it landed in Paystack for it (a platform
 * credit and a business credit, no charges).
 */
export async function fundWallet(businessId: string, amount: number, reference = `fund_${businessId}_${amount}`) {
  const region = await regionOfBusiness(businessId);
  const leg = { currency: region.currency, direction: "credit" as const, amount, category: "deposit" as const };
  await post({
    reference,
    legs: [
      { ...leg, wallet: await platformWallet(region) },
      { ...leg, wallet: await businessWallet(businessId, { region }) },
    ],
  });
}
