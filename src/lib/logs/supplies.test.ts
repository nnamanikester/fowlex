import { Types } from "mongoose";
import { describe, expect, it } from "vitest";

import { validateLog } from "./rules";
import { createLog, listLogs, deleteLog, updateLog } from "./service";
import { createBatch } from "@/lib/batches/service";
import { withdrawalUntil } from "@/lib/health/rules";
import { listHealth } from "@/lib/health/service";
import { createHouse } from "@/lib/houses/service";
import { createExpense } from "@/lib/expenses/service";
import { createItem, listItems } from "@/lib/inventory/items";
import { listMovements, recordMovement, stockLevels } from "@/lib/inventory/movements";
import { actor, seatActors } from "@/test/actors";
import { oid, setupTestDb } from "@/test/db";
import { DailyLogModel } from "@/models/daily-log";

setupTestDb();

const TODAY = "2026-11-26";
const refusal = (p: Promise<unknown>) =>
  p.then(
    () => null,
    (e: { status: number; code: string; field?: string }) => ({ status: e.status, code: e.code, field: e.field }),
  );

/** A batch placed 2 Nov (day 24 today), with drugs, disinfectant, a vaccine and feed in stock. */
async function farm() {
  const owner = actor({ email: "a@f.com" });
  await seatActors();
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
  const stocked = async (name: string, category: string, unit: string, quantity: number) => {
    const item = await createItem(owner, { name, category, unit, ...(category === "feed" && { unitKg: 25 }) });
    await recordMovement(
      owner,
      { itemId: item.id, type: "opening", paidBy: "cash", quantity, unitCostKobo: 100_000, date: "2026-11-01" },
      TODAY,
    );
    return item;
  };
  const drug = await stocked("Amprolium", "medication", "sachet", 20);
  const disinfectant = await stocked("Virkon S", "disinfectant", "litre", 10);
  const shavings = await stocked("Wood shavings", "litter", "bag", 20);
  const vaccine = await stocked("Gumboro vaccine", "vaccine", "vial", 5);
  const feed = await stocked("Starter feed", "feed", "bag", 40);
  const onHand = async (id: string) => (await stockLevels(owner.farmId)).get(id)?.onHand;
  return { owner, batch, drug, disinfectant, shavings, vaccine, feed, onHand };
}

describe("a log records what was used, like feed", () => {
  it("takes litter and disinfectant off stock, and gives them back when the log changes or goes", async () => {
    const { owner, batch, shavings, disinfectant, onHand } = await farm();
    const { log } = await createLog(
      owner,
      {
        batchId: batch.id,
        date: TODAY,
        deaths: 1,
        supplies: [
          { itemId: shavings.id, quantity: 3 },
          { itemId: disinfectant.id, quantity: 1.5 },
        ],
      },
      {},
      TODAY,
    );
    expect(log.supplies).toEqual([
      { itemId: shavings.id, quantity: 3 },
      { itemId: disinfectant.id, quantity: 1.5 },
    ]);
    expect([await onHand(shavings.id), await onHand(disinfectant.id)]).toEqual([17, 8.5]);

    // Changed: one more bag, no disinfectant after all.
    const changed = await updateLog(
      owner,
      log.id,
      { batchId: batch.id, date: TODAY, deaths: 1, supplies: [{ itemId: shavings.id, quantity: 4 }] },
      log.version,
      TODAY,
    );
    expect(changed.supplies).toEqual([{ itemId: shavings.id, quantity: 4 }]);
    expect([await onHand(shavings.id), await onHand(disinfectant.id)]).toEqual([16, 10]);

    await deleteLog(owner, log.id);
    expect(await onHand(shavings.id)).toBe(20);
  });

  it("gives drugs and vaccines only through the health record, and keeps one on a log from before", async () => {
    const { owner, batch, drug, vaccine, shavings, onHand } = await farm();
    const log = (supplies: unknown) =>
      refusal(createLog(owner, { batchId: batch.id, date: TODAY, supplies }, {}, TODAY));
    for (const item of [drug, vaccine])
      expect(await log([{ itemId: item.id, quantity: 1 }])).toEqual({
        status: 400,
        code: "invalid_log",
        field: "supplies",
      });
    // A log from before the rule took a drug: it can still be changed, keeping it.
    const { log: old } = await createLog(
      owner,
      { batchId: batch.id, date: TODAY, supplies: [{ itemId: shavings.id, quantity: 1 }] },
      {},
      TODAY,
    );
    await DailyLogModel.collection.updateOne(
      { _id: new Types.ObjectId(old.id) },
      { $set: { supplies: [{ itemId: new Types.ObjectId(drug.id), quantity: 2 }] } },
    );
    const kept = await updateLog(
      owner,
      old.id,
      { batchId: batch.id, date: TODAY, deaths: 1, supplies: [{ itemId: drug.id, quantity: 2 }] },
      old.version,
      TODAY,
    );
    expect(kept.supplies).toEqual([{ itemId: drug.id, quantity: 2 }]);
    expect(await onHand(drug.id)).toBe(18);
    // A vaccine it never had is still refused.
    expect(
      await refusal(
        updateLog(
          owner,
          old.id,
          {
            batchId: batch.id,
            date: TODAY,
            supplies: [
              { itemId: drug.id, quantity: 2 },
              { itemId: vaccine.id, quantity: 1 },
            ],
          },
          kept.version,
          TODAY,
        ),
      ),
    ).toMatchObject({ field: "supplies" });
  });

  it("refuses feed or anything not in stock as a supply, a thing twice, and an empty amount", async () => {
    const { owner, batch, shavings: drug, feed } = await farm();
    const log = (supplies: unknown) =>
      refusal(createLog(owner, { batchId: batch.id, date: TODAY, supplies }, {}, TODAY));
    expect(await log([{ itemId: feed.id, quantity: 1 }])).toMatchObject({ field: "supplies" });
    expect(await log([{ itemId: String(oid()), quantity: 1 }])).toMatchObject({ field: "supplies" });
    expect(
      await log([
        { itemId: drug.id, quantity: 1 },
        { itemId: drug.id, quantity: 2 },
      ]),
    ).toMatchObject({
      field: "supplies",
    });
    const base = { batchId: "b", date: TODAY, deaths: 0, culls: 0, sold: 0, feedKg: 0, feedType: "", notes: "" };
    expect(validateLog({ ...base, supplies: [{ itemId: drug.id, quantity: 0 }] }, { today: TODAY }).supplies).toBe(
      "Choose each thing used and how much.",
    );
    expect(
      validateLog({ ...base, supplies: Array(21).fill({ itemId: drug.id, quantity: 1 }) }, { today: TODAY }).supplies,
    ).toBe("At most 20 things used.");
    // An empty row from the form is just left out.
    const { log: saved } = await createLog(
      owner,
      { batchId: batch.id, date: TODAY, supplies: [{ itemId: "", quantity: "" }] },
      {},
      TODAY,
    );
    expect(saved.supplies).toEqual([]);
  });

  it("records the vaccinations ticked on the health record, the vaccine off stock, once", async () => {
    const { owner, batch, vaccine, onHand } = await farm();
    const { log } = await createLog(
      owner,
      {
        batchId: batch.id,
        date: TODAY,
        vaccines: [
          { scheduleKey: "ibd-2", itemId: vaccine.id, quantity: 1 },
          { scheduleKey: "nd-2", itemId: null, quantity: null },
          { scheduleKey: "not-a-dose" },
        ],
      },
      {},
      TODAY,
    );
    const health = await listHealth(owner.farmId, batch.id);
    expect(health.map((e) => [e.scheduleKey, e.kind, e.date, e.givenBy, e.notes]).sort()).toEqual([
      ["ibd-2", "vaccination", TODAY, "Ada", "From the daily log"],
      ["nd-2", "vaccination", TODAY, "Ada", "From the daily log"],
    ]);
    expect(await onHand(vaccine.id)).toBe(4);
    // No Newcastle vaccine in the store: one is made for it, used, and asks for its purchase.
    const made = (await listItems(owner.farmId)).find((i) => i.category === "vaccine" && /newcastle/i.test(i.name))!;
    expect(made).toMatchObject({ unit: "vial", onHand: -1, shortSince: TODAY });
    // Ticked again on an edit: already recorded, so nothing more.
    await updateLog(
      owner,
      log.id,
      { batchId: batch.id, date: TODAY, vaccines: [{ scheduleKey: "ibd-2" }] },
      log.version,
      TODAY,
    );
    expect(await listHealth(owner.farmId, batch.id)).toHaveLength(2);
  });

  it("records any other vaccine or medicine given, typed by name, from stock when chosen", async () => {
    const { owner, batch, vaccine, drug, onHand } = await farm();
    await createLog(
      owner,
      {
        batchId: batch.id,
        date: TODAY,
        vaccines: [
          { product: "  Amprolium ", kind: "medication" },
          { product: "Lasota booster", kind: "vaccination", itemId: vaccine.id, quantity: 2 },
          // Anything without a name or a schedule is left out.
          { product: "   " },
          { kind: "medication" },
        ],
      },
      {},
      TODAY,
    );
    const health = await listHealth(owner.farmId, batch.id);
    expect(health.map((e) => [e.product, e.kind, e.scheduleKey, e.notes]).sort()).toEqual([
      ["Amprolium", "medication", null, "From the daily log"],
      ["Lasota booster", "vaccination", null, "From the daily log"],
    ]);
    expect(await onHand(vaccine.id)).toBe(3);
    // Amprolium typed by name is the Amprolium in the store: one comes off it.
    expect(await onHand(drug.id)).toBe(19);
  });

  it("logs a dose given with nothing in the store, and the purchase recorded later costs it", async () => {
    const { owner, batch } = await farm();
    // A stocked Lasota is the Newcastle vaccine; none for Gumboro.
    const lasota = await createItem(owner, { name: "Lasota", category: "vaccine", unit: "vial" });
    await createLog(
      owner,
      {
        batchId: batch.id,
        date: "2026-11-20",
        vaccines: [
          { scheduleKey: "nd-1", quantity: 2 },
          { product: "Tylosin", kind: "medication" },
        ],
      },
      {},
      TODAY,
    );
    const items = await listItems(owner.farmId);
    expect(items.find((i) => i.id === lasota.id)).toMatchObject({ onHand: -2, shortSince: "2026-11-20" });
    expect(items.find((i) => i.name === "Tylosin")).toMatchObject({
      category: "medication",
      unit: "bottle",
      onHand: -1,
      shortSince: "2026-11-20",
    });

    // Bought on the day it ran short: stock comes right, and the doses used are costed.
    await createExpense(
      owner,
      { date: "2026-11-20", lines: [{ itemId: lasota.id, quantity: 2, unitCostKobo: 250_000 }], method: "cash" },
      {},
      TODAY,
    );
    expect((await listItems(owner.farmId)).find((i) => i.id === lasota.id)).toMatchObject({
      onHand: 0,
      shortSince: null,
    });
    const used = (await listMovements(owner.farmId, lasota.id)).find((m) => m.type === "usage")!;
    expect(used.valueKobo).toBe(-500_000);
  });

  it("gives a drug's withdrawal period to the dose a log records, so the batch can't go for meat", async () => {
    const { owner, batch } = await farm();
    const tylosin = await createItem(owner, {
      name: "Tylosin",
      category: "medication",
      unit: "bottle",
      withdrawalDays: 7,
    });
    await createLog(
      owner,
      {
        batchId: batch.id,
        date: "2026-11-20",
        vaccines: [
          { product: "Tylosin", kind: "medication", itemId: tylosin.id, quantity: 2 },
          // A drug with no period on its item: none.
          { product: "Vitamin C", kind: "medication" },
        ],
      },
      {},
      TODAY,
    );
    const health = await listHealth(owner.farmId, batch.id);
    expect(health.map((e) => [e.product, e.withdrawalDays, e.quantity]).sort()).toEqual([
      ["Tylosin", 7, 2],
      ["Vitamin C", 0, 1],
    ]);
    expect(withdrawalUntil(health, TODAY)).toBe("2026-11-27");
  });

  it("logs feed with nothing in the store: a feed item is made for it, and it asks for its purchase", async () => {
    const { owner, batch } = await farm();
    // The farm's only feed is Starter feed; this log says Finisher, with no item.
    const { log } = await createLog(
      owner,
      { batchId: batch.id, date: "2026-11-20", feedKg: 50, feedType: "Finisher", feedItemId: null },
      {},
      TODAY,
    );
    expect(log.feedType).toBe("Finisher feed");
    const made = (await listItems(owner.farmId)).find((i) => i.id === log.feedItemId)!;
    expect(made).toMatchObject({ name: "Finisher feed", category: "feed", unit: "bag", unitKg: 25, onHand: -2 });
    // The next log of Finisher uses the same item.
    const next = await createLog(
      owner,
      { batchId: batch.id, date: "2026-11-21", feedKg: 25, feedType: "Finisher feed", feedItemId: null },
      {},
      TODAY,
    );
    expect(next.log.feedItemId).toBe(log.feedItemId);
    // No feed at all: nothing is made.
    const none = await createLog(owner, { batchId: batch.id, date: "2026-11-22", feedKg: 0 }, {}, TODAY);
    expect(none.log.feedItemId).toBeNull();
  });

  it("counts feed by bags: the kg come from the bags eaten, and stock goes down by them", async () => {
    const { owner, batch, feed, onHand } = await farm();
    const byBags = { batchId: batch.id, feedItemId: feed.id, feedSource: "bags", entry: "simple" };
    // A full bag open at the start, two more opened, half of one left: 2½ bags, 62.5 kg.
    const { log } = await createLog(
      owner,
      { ...byBags, date: "2026-11-20", feedBags: 2, bagLeftBefore: 1, bagLeft: 0.5, feedKg: 999 },
      {},
      TODAY,
    );
    expect(log).toMatchObject({
      feedSource: "bags",
      feedBags: 2,
      bagLeftBefore: 1,
      bagLeft: 0.5,
      feedKg: 62.5,
      feedType: "Starter feed",
      entry: "simple",
    });
    expect(await onHand(feed.id)).toBe(37.5);

    // The next day starts from the half bag: nothing opened, a quarter left, ¼ bag eaten.
    const next = await createLog(
      owner,
      { ...byBags, date: "2026-11-21", feedBags: 0, bagLeftBefore: 0.5, bagLeft: 0.25 },
      {},
      TODAY,
    );
    expect(next.log.feedKg).toBe(6.3);
    // Editing the first log's level changes what it used, and the stock with it.
    await updateLog(owner, log.id, { ...log, bagLeft: 0 }, log.version, TODAY);
    expect((await listLogs(owner.farmId, batch.id)).find((l) => l.id === log.id)?.feedKg).toBe(75);

    // More in the bag than before with nothing opened is refused, on the level now.
    expect(
      await createLog(
        owner,
        { ...byBags, date: "2026-11-22", feedBags: 0, bagLeftBefore: 0.25, bagLeft: 0.5 },
        {},
        TODAY,
      ).catch((e) => e.field),
    ).toBe("bagLeft");

    // No feed from stock: a bag is 25 kg.
    const { log: loose } = await createLog(
      owner,
      { ...byBags, feedItemId: null, date: "2026-11-23", feedBags: 1, bagLeftBefore: 0, bagLeft: 0 },
      {},
      TODAY,
    );
    expect(loose.feedKg).toBe(25);
  });

  it("uses the feed's own bag size", async () => {
    const { owner, batch } = await farm();
    const big = await createItem(owner, { name: "Finisher 50", category: "feed", unit: "bag", unitKg: 50 });
    const { log } = await createLog(
      owner,
      {
        batchId: batch.id,
        date: "2026-11-20",
        feedItemId: big.id,
        feedSource: "bags",
        feedBags: 1,
        bagLeftBefore: 0,
        bagLeft: 0.5,
      },
      {},
      TODAY,
    );
    expect(log.feedKg).toBe(25);
  });
});
