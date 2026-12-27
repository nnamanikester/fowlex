import { describe, expect, it } from "vitest";

import { countedAtOf, movedSince } from "./counted-at";
import { submitCount } from "./counts";
import { createItem } from "./items";
import { recordMovement, stockLevels } from "./movements";
import { actor, seatActors } from "@/test/actors";
import { setupTestDb } from "@/test/db";

setupTestDb();

const TODAY = "2026-11-26";
const later = () => new Promise((r) => setTimeout(r, 5));

/** 10 bags of shavings on the shelf; a farm hand who counts, and a manager on another phone. */
async function store() {
  const owner = actor({ email: "a@f.com" });
  const hand = actor({ farmId: owner.farmId, name: "Tunde", email: "t@f.com", role: "staff" });
  await seatActors();
  const shavings = await createItem(owner, { name: "Wood shavings", category: "litter", unit: "bag" });
  await recordMovement(
    owner,
    { itemId: shavings.id, type: "opening", paidBy: "cash", quantity: 10, unitCostKobo: 100_000, date: "2026-11-01" },
    TODAY,
  );
  const onHand = async () => (await stockLevels(owner.farmId)).get(shavings.id)?.onHand;
  return { owner, hand, shavings, onHand };
}

describe("a count is what was there then", () => {
  it("taken at 08:00 and sent at noon, after a use recorded at 10:00 from another phone, keeps both right", async () => {
    const { owner, hand, shavings, onHand } = await store();
    // 08:00: 8 bags on the shelf (2 used and never recorded). No signal: it waits on the phone.
    await later();
    const eight = new Date();
    await later();
    // 10:00: a bag used, recorded from another phone.
    await recordMovement(owner, { itemId: shavings.id, type: "usage", quantity: 1, date: TODAY }, TODAY);
    expect(await onHand()).toBe(9);
    // Noon: the count arrives. What was there at 08:00 was 10; 2 were used then; the 10:00 use stays.
    const count = await submitCount(
      hand,
      { date: TODAY, countedAt: eight.toISOString(), lines: [{ itemId: shavings.id, counted: 8 }] },
      TODAY,
    );
    expect(count.lines[0]).toMatchObject({ expected: 10, counted: 8, difference: -2, applied: true });
    expect(await onHand()).toBe(7);
  });

  it("counts one item the same way", async () => {
    const { owner, hand, shavings, onHand } = await store();
    await later();
    const eight = new Date();
    await later();
    await recordMovement(owner, { itemId: shavings.id, type: "usage", quantity: 1, date: TODAY }, TODAY);
    await recordMovement(
      hand,
      { itemId: shavings.id, type: "count", counted: 8, countedAt: eight.toISOString(), date: TODAY },
      TODAY,
    );
    expect(await onHand()).toBe(7);
  });

  it("without its moment, is checked against the store as it is now, as before", async () => {
    const { owner, hand, shavings, onHand } = await store();
    await recordMovement(owner, { itemId: shavings.id, type: "usage", quantity: 1, date: TODAY }, TODAY);
    await submitCount(hand, { date: TODAY, lines: [{ itemId: shavings.id, counted: 8 }] }, TODAY);
    expect(await onHand()).toBe(8);
  });

  it("trusts a moment only when it can be right", async () => {
    const now = new Date("2026-11-26T12:00:00Z");
    expect(countedAtOf("2026-11-26T08:00:00Z", now)?.toISOString()).toBe("2026-11-26T08:00:00.000Z");
    expect(countedAtOf("2026-11-26T12:04:00Z", now)).not.toBeNull();
    expect(countedAtOf("2026-11-26T13:00:00Z", now)).toBeNull();
    expect(countedAtOf("2026-08-01T08:00:00Z", now)).toBeNull();
    expect(countedAtOf("not a time", now)).toBeNull();
    expect(countedAtOf(42, now)).toBeNull();
    expect(await movedSince("x", [], new Date())).toEqual(new Map());
  });
});
