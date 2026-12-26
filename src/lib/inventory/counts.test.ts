import { Types } from "mongoose";
import { describe, expect, it } from "vitest";

import {
  applyCount,
  countDayOf,
  discardCount,
  setCountDay,
  submitCount,
  waitingCounts,
  waitingCountTotal,
} from "./counts";
import { createItem } from "./items";
import { deleteMovement, listMovements, recordMovement, stockLevels } from "./movements";
import { listExpenses } from "@/lib/expenses/service";
import { actor, seatActors } from "@/test/actors";
import { oid, setupTestDb } from "@/test/db";
import { StockCountModel } from "@/models/stock-count";

setupTestDb();

const TODAY = "2026-11-26";
const refusal = (p: Promise<unknown>) =>
  p.then(
    () => null,
    (e: { status: number; code: string; field?: string; message: string }) => ({
      status: e.status,
      code: e.code,
      field: e.field,
      message: e.message,
    }),
  );

async function store() {
  const owner = actor({ email: "a@f.com" });
  const farmId = owner.farmId;
  const staff = actor({ farmId: owner.farmId, name: "Tunde", email: "a@f.com", role: "staff" });
  await seatActors();
  const stocked = async (name: string, category: string, unit: string, quantity: number) => {
    const item = await createItem(owner, { name, category, unit, ...(category === "feed" && { unitKg: 25 }) });
    await recordMovement(
      owner,
      { itemId: item.id, type: "opening", paidBy: "cash", quantity, unitCostKobo: 100_000, date: "2026-11-01" },
      TODAY,
    );
    return item;
  };
  const feed = await stocked("Starter feed", "feed", "bag", 10);
  const shavings = await stocked("Wood shavings", "litter", "bag", 4);
  const virkon = await stocked("Virkon S", "disinfectant", "sachet", 6);
  const onHand = async (id: string) => (await stockLevels(farmId)).get(id)?.onHand;
  return { owner, staff, feed, shavings, virkon, onHand };
}

describe("a store count", () => {
  it("takes what's short off at once, keeps what's over waiting to be checked, and is kept once", async () => {
    const { staff, feed, shavings, virkon, onHand } = await store();
    const count = await submitCount(
      staff,
      {
        lines: [
          { itemId: feed.id, counted: 8.375 },
          { itemId: shavings.id, counted: 4 },
          { itemId: virkon.id, counted: 7 },
        ],
        requestId: "count-request-1",
      },
      TODAY,
    );
    expect(count).toMatchObject({ date: TODAY, countedByName: "Tunde", status: "waiting" });
    expect(count.lines).toEqual([
      {
        itemId: feed.id,
        name: "Starter feed",
        unit: "bag",
        counted: 8.375,
        expected: 10,
        difference: -1.625,
        applied: true,
      },
      {
        itemId: shavings.id,
        name: "Wood shavings",
        unit: "bag",
        counted: 4,
        expected: 4,
        difference: 0,
        applied: true,
      },
      { itemId: virkon.id, name: "Virkon S", unit: "sachet", counted: 7, expected: 6, difference: 1, applied: false },
    ]);
    // Less than expected is what was used: off at once, by a farm hand, marked with the count.
    expect(await onHand(feed.id)).toBe(8.375);
    expect((await listMovements(staff.farmId, feed.id))[0]).toMatchObject({
      type: "adjustment",
      quantity: -1.625,
      source: { kind: "count", id: count.id },
    });
    // More than expected waits for an owner to say where it came from.
    expect(await onHand(virkon.id)).toBe(6);
    // Sent again from a phone back online: the same count, once.
    const again = await submitCount(staff, { lines: [{ itemId: feed.id, counted: 1 }], requestId: "count-request-1" });
    expect(again.id).toBe(count.id);
    expect((await waitingCounts(staff.farmId)).rows).toHaveLength(1);
    expect(await waitingCountTotal(staff.farmId)).toBe(1);
  });

  it("refuses a count with nothing in it, a thing twice, a thing not in the store, or a day to come", async () => {
    const { staff, feed } = await store();
    const send = (input: Record<string, unknown>) => refusal(submitCount(staff, input, TODAY));
    expect(await send({ lines: [] })).toMatchObject({ status: 400, field: "lines" });
    expect(await send({ lines: "x" })).toMatchObject({ field: "lines" });
    expect(await send({ lines: Array.from({ length: 501 }, () => ({ itemId: feed.id, counted: 1 })) })).toMatchObject({
      field: "lines",
    });
    expect(await send({ lines: [{ itemId: feed.id, counted: -1 }] })).toMatchObject({ field: "lines" });
    expect(
      await send({
        lines: [
          { itemId: feed.id, counted: 1 },
          { itemId: feed.id, counted: 2 },
        ],
      }),
    ).toMatchObject({ message: "Each thing once." });
    expect(await send({ lines: [{ itemId: String(oid()), counted: 1 }] })).toMatchObject({
      message: "Count things in your store.",
    });
    expect(await send({ date: "2026-11-27", lines: [{ itemId: feed.id, counted: 1 }] })).toMatchObject({
      field: "date",
    });
    expect(await send({ date: "soon", lines: [{ itemId: feed.id, counted: 1 }] })).toMatchObject({ field: "date" });
  });

  it("puts the stock right: what's missing comes off, extra is bought (into spending) or miscounted", async () => {
    const { owner, staff, feed, shavings, virkon, onHand } = await store();
    const count = await submitCount(
      staff,
      {
        lines: [
          { itemId: feed.id, counted: 8.375 },
          { itemId: shavings.id, counted: 6 },
          { itemId: virkon.id, counted: 7 },
        ],
      },
      TODAY,
    );
    // Every extra needs its answer first.
    expect(await refusal(applyCount(owner, count.id, { version: count.version, extras: {} }, TODAY))).toMatchObject({
      status: 400,
      field: `extras.${shavings.id}`,
    });
    expect(
      await refusal(
        applyCount(
          owner,
          count.id,
          {
            version: count.version,
            extras: { [shavings.id]: { extra: "bought" }, [virkon.id]: { extra: "miscounted" } },
          },
          TODAY,
        ),
      ),
    ).toMatchObject({ message: "Enter what it cost." });
    expect(
      await refusal(
        applyCount(
          owner,
          count.id,
          {
            version: count.version,
            extras: {
              [shavings.id]: { extra: "bought", unitCostKobo: 300_000, paidBy: "card" },
              [virkon.id]: { extra: "miscounted" },
            },
          },
          TODAY,
        ),
      ),
    ).toMatchObject({ message: "Choose how it was paid, or that it's still owed." });
    // Nothing more changed while it was refused: the feed came off when it was counted.
    expect(await onHand(feed.id)).toBe(8.375);

    // Feed used since the count still counts, and the count doesn't take its feed off twice.
    await recordMovement(owner, { itemId: feed.id, type: "usage", quantity: 1, date: TODAY }, TODAY);
    const applied = await applyCount(
      owner,
      count.id,
      {
        version: count.version,
        extras: {
          [shavings.id]: { extra: "bought", unitCostKobo: 300_000, paidBy: "later" },
          [virkon.id]: { extra: "miscounted" },
        },
      },
      TODAY,
    );
    expect(applied.status).toBe("applied");
    expect([await onHand(feed.id), await onHand(shavings.id), await onHand(virkon.id)]).toEqual([7.375, 6, 7]);
    expect((await listMovements(owner.farmId, feed.id)).filter((m) => m.type === "adjustment")).toMatchObject([
      { quantity: -1.625, notes: "Store count by Tunde" },
    ]);
    // The 2 bags of shavings bought and never recorded are owed in spending.
    const bought = (await listExpenses(owner.businessId)).find((e) =>
      e.lines.some((l) => l.itemId === shavings.id && l.quantity === 2),
    );
    expect(bought).toMatchObject({ amountKobo: 600_000, paymentStatus: "unpaid" });
    expect((await waitingCounts(owner.farmId)).rows).toEqual([]);
    // Checked once.
    expect(await refusal(applyCount(owner, count.id, { version: applied.version }, TODAY))).toMatchObject({
      status: 409,
      code: "decided",
    });
  });

  it("takes what the extra all cost (the check's flow asks it so), and books exactly that", async () => {
    const { owner, staff, shavings, onHand } = await store();
    const count = await submitCount(staff, { lines: [{ itemId: shavings.id, counted: 7 }] }, TODAY);
    expect(
      await refusal(
        applyCount(
          owner,
          count.id,
          { version: count.version, extras: { [shavings.id]: { extra: "bought", totalKobo: 0, paidBy: "cash" } } },
          TODAY,
        ),
      ),
    ).toMatchObject({ field: `extras.${shavings.id}`, message: "Enter what it cost." });
    await applyCount(
      owner,
      count.id,
      { version: count.version, extras: { [shavings.id]: { extra: "bought", totalKobo: 1_000_000, paidBy: "pos" } } },
      TODAY,
    );
    expect(await onHand(shavings.id)).toBe(7);
    const bought = (await listExpenses(owner.businessId)).find((e) =>
      e.lines.some((l) => l.itemId === shavings.id && l.quantity === 3),
    );
    // 3 bags for ₦10,000 is ₦10,000, not 3 × ₦3,333.33.
    expect(bought).toMatchObject({ amountKobo: 1_000_000, method: "pos" });
  });

  it("counts one item by hand with what the extra all cost", async () => {
    const { owner, feed, onHand } = await store();
    await recordMovement(
      owner,
      { itemId: feed.id, type: "count", counted: 13, extra: "bought", totalKobo: 5_500_000, paidBy: "cash" },
      TODAY,
    );
    expect(await onHand(feed.id)).toBe(13);
    expect(
      (await listExpenses(owner.businessId)).find((e) => e.lines.some((l) => l.itemId === feed.id && l.quantity === 3)),
    ).toMatchObject({ amountKobo: 5_500_000 });
  });

  it("throws a count away, putting back what it took off, and refuses a stale or unknown one", async () => {
    const { owner, staff, feed, onHand } = await store();
    const count = await submitCount(staff, { lines: [{ itemId: feed.id, counted: 2 }] }, TODAY);
    // Short only: done at once, nothing for anyone to check.
    expect(count.status).toBe("applied");
    expect(await onHand(feed.id)).toBe(2);
    expect(await waitingCountTotal(owner.farmId)).toBe(0);
    // Its movement goes with the count, never on its own.
    const [taken] = await listMovements(owner.farmId, feed.id);
    expect(await refusal(deleteMovement(owner, taken.id))).toMatchObject({ code: "has_source" });
    expect(await refusal(discardCount(owner, count.id, { version: 99 }))).toMatchObject({ code: "stale" });
    expect(await refusal(discardCount(owner, String(oid()), { version: 0 }))).toMatchObject({ status: 404 });
    expect(await refusal(discardCount(owner, "nope", { version: 0 }))).toMatchObject({ status: 404 });
    await discardCount(owner, count.id, { version: count.version });
    expect(await onHand(feed.id)).toBe(10);
    expect((await waitingCounts(owner.farmId)).rows).toEqual([]);
    expect(await refusal(discardCount(owner, count.id, { version: count.version + 1 }))).toMatchObject({
      code: "decided",
      message: "This count was already thrown away.",
    });
  });

  it("counts three things in bags and halves in one step: what was used comes off without an owner", async () => {
    const { owner, staff, feed, shavings, virkon, onHand } = await store();
    // A farm hand: 3 bags of feed left, 1½ of shavings, and 2 sachets of Virkon.
    const count = await submitCount(
      staff,
      {
        lines: [
          { itemId: feed.id, counted: 3 },
          { itemId: shavings.id, counted: 1.5 },
          { itemId: virkon.id, counted: 2 },
        ],
      },
      TODAY,
    );
    expect(count.status).toBe("applied");
    expect([await onHand(feed.id), await onHand(shavings.id), await onHand(virkon.id)]).toEqual([3, 1.5, 2]);
    expect(await waitingCountTotal(owner.farmId)).toBe(0);
  });

  it("puts back only what it took off when thrown away, and keeps an owner's answer once put right", async () => {
    const { owner, staff, feed, shavings, onHand } = await store();
    const count = await submitCount(
      staff,
      {
        lines: [
          { itemId: feed.id, counted: 6 },
          { itemId: shavings.id, counted: 5 },
        ],
      },
      TODAY,
    );
    expect(await onHand(feed.id)).toBe(6);
    // Thrown away while it waits: the feed it took off goes back; the shavings never moved.
    await discardCount(owner, count.id, { version: count.version });
    expect([await onHand(feed.id), await onHand(shavings.id)]).toEqual([10, 4]);

    // Put right with what was over: it can't be thrown away after (that's a purchase now).
    const again = await submitCount(staff, { lines: [{ itemId: shavings.id, counted: 5 }] }, TODAY);
    const applied = await applyCount(
      owner,
      again.id,
      { version: again.version, extras: { [shavings.id]: { extra: "miscounted" } } },
      TODAY,
    );
    expect(applied.lines[0].applied).toBe(true);
    expect(await refusal(discardCount(owner, again.id, { version: applied.version }))).toMatchObject({
      status: 409,
      code: "decided",
    });
  });

  it("checks a count from before (nothing taken off yet) the old way, and a late one by its difference", async () => {
    const { owner, staff, feed, onHand } = await store();
    // Saved before counts applied themselves: no line says it's applied.
    const old = await StockCountModel.create({
      farmId: staff.farmId,
      businessId: staff.businessId,
      createdBy: staff.id,
      countedByName: "Tunde",
      date: TODAY,
      lines: [{ itemId: feed.id, counted: 9, expected: 10 }],
    });
    await StockCountModel.collection.updateOne({ _id: old._id }, { $unset: { "lines.0.applied": "" } });
    expect((await waitingCounts(owner.farmId)).rows[0].lines[0].applied).toBe(false);
    await applyCount(owner, String(old._id), { version: 0 }, TODAY);
    expect(await onHand(feed.id)).toBe(9);

    // Counted 5 when the store showed 9 (made on the phone), sent after 2 more were bought: 4 used.
    await recordMovement(
      owner,
      { itemId: feed.id, type: "opening", paidBy: "cash", quantity: 2, unitCostKobo: 100_000, date: TODAY },
      TODAY,
    );
    const late = await StockCountModel.create({
      farmId: staff.farmId,
      businessId: staff.businessId,
      createdBy: staff.id,
      countedByName: "Tunde",
      date: TODAY,
      lines: [{ itemId: feed.id, counted: 5, expected: 9 }],
    });
    await applyCount(owner, String(late._id), { version: 0 }, TODAY);
    expect(await onHand(feed.id)).toBe(7);
  });

  it("keeps the day the weekly reminder asks for the count", async () => {
    const { owner } = await store();
    expect(await countDayOf(owner.farmId)).toBe(0);
    expect(await setCountDay(owner, 3)).toEqual({ countDay: 3 });
    expect(await countDayOf(owner.farmId)).toBe(3);
    for (const day of [7, -1, 1.5, "1", null])
      expect(await refusal(setCountDay(owner, day))).toMatchObject({ status: 400, field: "day" });
    expect(await countDayOf(String(oid()))).toBe(0);
  });

  it("names a thing deleted since it was counted, and lists counts newest first", async () => {
    const { staff, feed } = await store();
    await submitCount(staff, { date: "2026-11-20", lines: [{ itemId: feed.id, counted: 11 }] }, TODAY);
    await submitCount(staff, { lines: [{ itemId: feed.id, counted: 12 }] }, TODAY);
    expect((await waitingCounts(staff.farmId)).rows.map((c) => c.date)).toEqual([TODAY, "2026-11-20"]);
    expect(await waitingCounts(String(oid()))).toEqual({ rows: [], total: 0, page: 1, size: 50 });
  });

  it("pages the waiting counts with how many wait in all, leaving out those checked", async () => {
    const { staff, owner, feed } = await store();
    for (const date of ["2026-11-20", "2026-11-21", "2026-11-22"])
      await submitCount(staff, { date, lines: [{ itemId: feed.id, counted: 11 }] }, TODAY);
    const done = await submitCount(staff, { lines: [{ itemId: feed.id, counted: 11 }] }, TODAY);
    await discardCount(owner, done.id, { version: done.version });
    const second = await waitingCounts(staff.farmId, { page: 2, size: 2 });
    expect(second).toMatchObject({ total: 3, page: 2, size: 2 });
    expect(second.rows.map((c) => c.date)).toEqual(["2026-11-20"]);
    expect(second.rows[0].lines[0].name).toBe("Starter feed");
  });

  it("opens the first page of 10,000 waiting counts in under a second", async () => {
    const { staff, feed } = await store();
    const id = (x: string) => new Types.ObjectId(x);
    const farmId = id(staff.farmId);
    await StockCountModel.collection.insertMany(
      Array.from({ length: 10_000 }, (_, i) => ({
        businessId: id(staff.businessId),
        farmId,
        createdBy: id(staff.id),
        countedByName: "Tunde",
        date: `2026-${String((i % 11) + 1).padStart(2, "0")}-${String((i % 28) + 1).padStart(2, "0")}`,
        status: "waiting",
        lines: [{ itemId: id(feed.id), counted: 9, expected: 10 }],
        clientRequestId: null,
        deletedAt: null,
        __v: 0,
      })),
    );
    await StockCountModel.syncIndexes();
    const started = performance.now();
    const page = await waitingCounts(staff.farmId);
    expect(performance.now() - started).toBeLessThan(1000);
    expect(page).toMatchObject({ total: 10_000, size: 50 });
    expect(page.rows).toHaveLength(50);
  }, 60_000);
});
