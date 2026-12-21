import bcrypt from "bcryptjs";

import { fundWallet } from "./money";
import type { CurrentUser } from "@/lib/auth/current-user";
import { closeBatch, createBatch } from "@/lib/batches/service";
import { createBusiness, createFarm } from "@/lib/businesses/service";
import { createCustomer } from "@/lib/customers/service";
import { today as lagosToday } from "@/lib/dates";
import { createExpense } from "@/lib/expenses/service";
import { createHealthEvent } from "@/lib/health/service";
import { createHouse } from "@/lib/houses/service";
import { createItem } from "@/lib/inventory/items";
import { createLog } from "@/lib/logs/service";
import { quickSale } from "@/lib/sales/quick";
import { createSupplier } from "@/lib/suppliers/service";
import { inBusiness } from "@/lib/tenancy/context";
import { AccountModel } from "@/models/account";
import { BatchModel } from "@/models/batch";
import { UserModel } from "@/models/user";

/** Who signs in to the demo farm. Made-up: not a customer. */
export const DEMO_OWNER = { email: "adaeze@sunrise.test", name: "Adaeze Okafor", password: "sunrise-demo-password" };

/**
 * Sunrise Poultry: a believable broiler farm for the marketing site's screens (`yarn demo`,
 * `yarn demo:shots`). Three houses; three batches grown, vaccinated on schedule and sold out
 * (closed), two growing; feed bought for every batch; Nigerian customers; monthly wages and diesel;
 * money in the wallet. Everything goes through the app's own services, so every screen adds up.
 * Made-up names throughout, and a farm that's doing well: nothing overdue, nothing used that wasn't
 * bought, a profit.
 */
export async function seedDemoFarm(today = lagosToday()) {
  const ago = (days: number) =>
    new Date(Date.parse(`${today}T12:00:00Z`) - days * 86_400_000).toISOString().slice(0, 10);
  const TODAY = today;
  const business = await createBusiness({ name: "Sunrise Poultry" });
  const farm = await createFarm(business._id, { name: "Sunrise, Ibadan" });
  const businessId = String(business._id);
  const account = await AccountModel.create({
    email: DEMO_OWNER.email,
    name: DEMO_OWNER.name,
    passwordHash: await bcrypt.hash(DEMO_OWNER.password, 4),
    twoStepGraceUntil: new Date(Date.parse(`${today}T12:00:00Z`) + 30 * 86_400_000),
  });
  const user = await UserModel.create({
    businessId: business._id,
    accountId: account._id,
    email: account.email,
    name: account.name,
    role: "owner",
    allFarms: true,
  });
  const owner = {
    id: String(user._id),
    accountId: String(account._id),
    name: account.name,
    email: account.email,
    role: "owner",
    access: { allFarms: true, farmIds: [] },
    farmId: String(farm._id),
    businessId,
  } as unknown as CurrentUser;

  await inBusiness(businessId, async () => {
    const hA = await createHouse(owner, { name: "House A", capacity: 5000 });
    const hB = await createHouse(owner, { name: "House B", capacity: 5000 });
    const hC = await createHouse(owner, { name: "House C", capacity: 4000 });
    const items = {
      starter: await createItem(owner, {
        name: "Starter feed",
        category: "feed",
        unit: "bag",
        unitKg: 25,
        reorderLevel: 20,
      }),
      grower: await createItem(owner, {
        name: "Grower feed",
        category: "feed",
        unit: "bag",
        unitKg: 25,
        reorderLevel: 30,
      }),
      finisher: await createItem(owner, {
        name: "Finisher feed",
        category: "feed",
        unit: "bag",
        unitKg: 25,
        reorderLevel: 30,
      }),
      newcastle: await createItem(owner, {
        name: "Newcastle vaccine (Lasota)",
        category: "vaccine",
        unit: "vial",
        reorderLevel: 4,
      }),
      gumboro: await createItem(owner, { name: "Gumboro vaccine", category: "vaccine", unit: "vial", reorderLevel: 4 }),
      shavings: await createItem(owner, { name: "Wood shavings", category: "litter", unit: "bag", reorderLevel: 20 }),
    };
    const mill = await createSupplier(owner, { name: "Ibadan Feed Mill", supplies: ["feed"] });
    const vet = await createSupplier(owner, { name: "Agro Vet Store, Bodija", supplies: ["drugs", "litter"] });
    const buy = (
      date: string,
      supplierId: string,
      lines: { itemId: string; quantity: number; unitCostKobo: number }[],
    ) => createExpense(owner, { date, supplierId, lines, method: "transfer" }, {}, TODAY);
    await buy(ago(160), vet.id, [
      { itemId: items.newcastle.id, quantity: 24, unitCostKobo: 450_000 },
      { itemId: items.gumboro.id, quantity: 24, unitCostKobo: 520_000 },
      { itemId: items.shavings.id, quantity: 200, unitCostKobo: 150_000 },
    ]);

    const buyers = [
      ["Mama Put Kitchen, Bodija", "restaurant"],
      ["Suya Spot, Ring Road", "restaurant"],
      ["The Grill Lounge", "lounge"],
      ["Iya Basira Foods", "restaurant"],
      ["Chicken Palace, Dugbe", "retailer"],
      ["Golden Tulip Hotel Kitchen", "hotel"],
    ] as const;
    const customers: { name: string; phone: string }[] = [];
    for (const [i, [name, type]] of buyers.entries()) {
      const phone = `0803${String(1_234_567 + i * 811_113)
        .padStart(7, "0")
        .slice(0, 7)}`;
      await createCustomer(owner, { name, type, phone });
      customers.push({ name, phone });
    }

    const VACCINES = [
      { day: 7, key: "nd-1", item: items.newcastle, product: "Lasota", route: "Eye drop" },
      { day: 14, key: "ibd-1", item: items.gumboro, product: "Gumboro (IBD)", route: "Drinking water" },
      { day: 21, key: "nd-2", item: items.newcastle, product: "Lasota booster", route: "Drinking water" },
      { day: 24, key: "ibd-2", item: items.gumboro, product: "Gumboro booster", route: "Drinking water" },
    ];
    let sale = 0;

    /** A batch from placement to today: feed bought for it, a log a day, vaccines on time, sold out from day 40. */
    async function grow(houseId: string, placedAgo: number, delivered: number) {
      const placedOn = ago(placedAgo);
      const scale = delivered / 3000;
      await buy(placedOn, mill.id, [
        { itemId: items.starter.id, quantity: Math.ceil(90 * scale), unitCostKobo: 1_850_000 },
        { itemId: items.grower.id, quantity: Math.ceil(190 * scale), unitCostKobo: 1_800_000 },
        { itemId: items.finisher.id, quantity: Math.ceil(290 * scale), unitCostKobo: 1_760_000 },
      ]);
      const { batch } = await createBatch(
        owner,
        {
          houseId,
          placedOn,
          breed: "Ross 308",
          delivered,
          pricePerChickKobo: 85_000,
          targetSellAgeDays: 42,
          targetWeightGrams: 2300,
        },
        { confirm: true },
        TODAY,
      );
      let alive = delivered;
      for (let age = 0; age <= Math.min(placedAgo - 1, 46); age++) {
        const date = ago(placedAgo - age);
        if (alive <= 0) break;
        const deaths = age < 4 ? 5 : age % 6 === 0 ? 3 : 1;
        alive -= deaths;
        const feed = age < 14 ? items.starter : age < 28 ? items.grower : items.finisher;
        const feedKg = Math.round((alive * (22 + age * 4.1)) / 1000);
        await createLog(owner, { batchId: batch.id, date, deaths, feedKg, feedItemId: feed.id }, {}, TODAY);
        const v = VACCINES.find((x) => x.day === age);
        if (v)
          await createHealthEvent(
            owner,
            {
              batchId: batch.id,
              date,
              kind: "vaccination",
              product: v.product,
              scheduleKey: v.key,
              route: v.route,
              itemId: v.item.id,
              quantity: Math.max(1, Math.round(2 * scale)),
            },
            {},
            TODAY,
          );
        if (age >= 40 && alive > 0) {
          for (let k = 0; k < 3 && alive > 0; k++) {
            const left = 46 - age;
            const birds = left === 0 && k === 2 ? alive : Math.min(alive, 110 + ((sale * 37) % 60));
            const who = customers[sale % customers.length];
            const done = await quickSale(
              owner,
              {
                batchId: batch.id,
                birds,
                pricing: "perBird",
                priceKobo: 780_000 + (sale % 4) * 20_000,
                paidBy: placedAgo < 60 && age >= 45 ? "later" : "cash",
                name: who.name,
                phone: who.phone,
              },
              date,
            );
            if (done) alive -= birds;
            sale++;
          }
        }
      }
      if (placedAgo >= 47) {
        const saved = await BatchModel.findById(batch.id).lean();
        await closeBatch(owner, batch.id, { closedOn: ago(placedAgo - 46), version: saved?.__v ?? 0 }, TODAY);
      }
      return batch;
    }
    await grow(hA.id, 150, 3000);
    await grow(hB.id, 100, 3500);
    await grow(hA.id, 52, 3000);
    await grow(hB.id, 26, 3500);
    await grow(hC.id, 9, 3200);

    const spend = (date: string, category: string, description: string, amountKobo: number) =>
      createExpense(owner, { date, category, description, amountKobo, lines: [], method: "transfer" }, {}, TODAY);
    for (let m = 5; m >= 0; m--) {
      await spend(ago(m * 30 + 3), "labour", "Farm hands' pay", 32_000_000);
      await spend(ago(m * 30 + 12), "fuel", "Diesel for the generator", 9_400_000 + m * 200_000);
    }
    await spend(ago(40), "repairs", "Borehole pump repair", 4_500_000);
    await spend(ago(70), "transport", "Chicks from the hatchery", 3_000_000);
    await fundWallet(businessId, 486_250_000, "demo_wallet");
  });
  return { businessId, farmId: String(farm._id) };
}
