import { describe, expect, it } from "vitest";

import { planOnPhone, stockOnPhone, takenOnPhone, waitingHealth } from "./on-phone";
import { meatFrom, withdrawalEnds, withdrawalUntil } from "./rules";
import { createHealthEvent } from "./service";
import { createBatch } from "@/lib/batches/service";
import { createHouse } from "@/lib/houses/service";
import type { Outgoing } from "@/lib/offline/outbox";
import { ExpenseModel } from "@/models/expense";
import { HealthEventModel } from "@/models/health-event";
import { actor, seatActors } from "@/test/actors";
import { setupTestDb } from "@/test/db";

setupTestDb();

const TODAY = "2026-11-27";
const save = (body: Record<string, unknown>, more: Partial<Outgoing> = {}): Outgoing => ({
  requestId: `req-${Math.random().toString(36).slice(2, 12)}`,
  url: "/api/health",
  body,
  label: "x",
  savedAt: "2026-11-27T09:00:00Z",
  ...more,
});

async function farm() {
  const owner = actor({ email: "a@f.com" });
  await seatActors();
  const house = await createHouse(owner, { name: "House 1", capacity: 5000 });
  const { batch } = await createBatch(
    owner,
    {
      houseId: house.id,
      placedOn: "2026-11-15",
      breed: "Ross 308",
      delivered: 1000,
      pricePerChickKobo: 0,
      targetSellAgeDays: 42,
      targetWeightGrams: 2200,
    },
    {},
    TODAY,
  );
  return { owner, batch };
}

describe("a batch's health on the phone", () => {
  it("lists the batch's records waiting to send, newest first, and nothing else", () => {
    const queued = [
      save({
        batchId: "b1",
        date: "2026-11-26",
        kind: "medication",
        product: "Amprolium",
        withdrawalDays: 5,
        itemId: "i1",
        quantity: 2,
      }),
      save({ batchId: "b2", date: "2026-11-26", kind: "vaccination", product: "Lasota" }),
      save({ batchId: "b1", date: "2026-11-27", kind: "vaccination", product: "Gumboro", scheduleKey: "ibd-1" }),
      save({ batchId: "b1" }, { url: "/api/health/x", method: "PATCH" }),
    ];
    const waiting = waitingHealth(queued, "b1");
    expect(waiting.map((w) => w.product)).toEqual(["Gumboro", "Amprolium"]);
    expect(waiting[1]).toMatchObject({ kind: "medication", withdrawalDays: 5, itemId: "i1", quantity: 2, costKobo: 0 });
    expect(waitingHealth([save({ batchId: "b1" })], "b1")[0]).toMatchObject({
      kind: "medication",
      product: "",
      scheduleKey: null,
      itemId: null,
      quantity: null,
      withdrawalDays: 0,
    });
  });

  it("gives a dose given on this phone, and says which", () => {
    const batch = { breed: "Ross 308", placedOn: "2026-11-15", ageAtPlacementDays: 0, status: "active" };
    const { plan, onPhone } = planOnPhone(
      batch,
      [{ scheduleKey: "nd-1", date: "2026-11-22" }],
      [
        { scheduleKey: "ibd-1", date: TODAY },
        { scheduleKey: "nd-1", date: TODAY },
        { scheduleKey: null, date: TODAY },
      ],
      TODAY,
    );
    expect([...onPhone]).toEqual(["ibd-1"]);
    expect(plan.find((d) => d.key === "ibd-1")).toMatchObject({ state: "given", givenOn: TODAY });
    expect(plan.find((d) => d.key === "nd-1")).toMatchObject({ state: "given", givenOn: "2026-11-22" });
  });

  it("takes what's used on this phone off the store, as about", () => {
    const taken = takenOnPhone([
      save({ itemId: "i1", quantity: 2 }),
      save({ itemId: "i1", quantity: 1 }),
      save({ itemId: "i2", quantity: 3, type: "usage" }, { url: "/api/inventory/movements" }),
      save({ itemId: "i3", quantity: 3, type: "count" }, { url: "/api/inventory/movements" }),
      save({ itemId: "i4", quantity: 3 }, { method: "PATCH" }),
      save({ itemId: null, quantity: 0 }),
    ]);
    expect(taken).toEqual({ i1: 3, i2: 3 });
    expect(
      stockOnPhone(
        [
          { id: "i1", onHand: 10 },
          { id: "i9", onHand: 4 },
        ],
        taken,
      ),
    ).toEqual([
      { id: "i1", onHand: 7, about: true },
      { id: "i9", onHand: 4 },
    ]);
  });
});

describe("the same on the phone as on the server", () => {
  it("works out a drug's withdrawal the same way: the phone's waiting record and the saved one agree", async () => {
    const { owner, batch } = await farm();
    const body = {
      batchId: batch.id,
      date: "2026-11-26",
      kind: "medication",
      product: "Enrofloxacin",
      scheduleKey: null,
      route: "Drinking water",
      withdrawalDays: 7,
    };
    const [onPhone] = waitingHealth([save(body)], batch.id);
    const { event } = await createHealthEvent(owner, body, {}, TODAY);
    expect(withdrawalEnds(onPhone)).toBe(withdrawalEnds(event));
    expect(withdrawalEnds(event)).toBe("2026-12-03");
    expect(withdrawalUntil([event], TODAY)).toBe("2026-12-03");
    expect(meatFrom(onPhone)).toBe("2026-12-04");
    expect(meatFrom({ date: TODAY, withdrawalDays: 0 })).toBeNull();
  });

  it("lands a vet visit sent twice once, with its expense once", async () => {
    const { owner, batch } = await farm();
    const visit = {
      batchId: batch.id,
      date: TODAY,
      kind: "vet-visit",
      product: "",
      scheduleKey: null,
      notes: "Checked the flock",
      costKobo: 1_500_000,
      paidBy: "cash",
    };
    const first = await createHealthEvent(owner, visit, { requestId: "vet-0001-abcd" }, TODAY);
    // The answer was lost to the signal: sent again, and twice at once.
    const again = await Promise.all([
      createHealthEvent(owner, visit, { requestId: "vet-0001-abcd" }, TODAY),
      createHealthEvent(owner, visit, { requestId: "vet-0001-abcd" }, TODAY),
    ]);
    expect(first.created).toBe(true);
    expect(again.map((a) => [a.created, a.event.id])).toEqual([
      [false, first.event.id],
      [false, first.event.id],
    ]);
    expect(await HealthEventModel.countDocuments({ batchId: batch.id })).toBe(1);
    const expenses = await ExpenseModel.find({ businessId: owner.businessId, "source.kind": "health" }).lean();
    expect(expenses.map((e) => [e.amountKobo, e.paymentStatus, String(e.batchId)])).toEqual([
      [1_500_000, "paid", batch.id],
    ]);
  });
});
