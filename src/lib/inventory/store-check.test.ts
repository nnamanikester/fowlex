import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { discardCount, submitCount } from "./counts";
import { createItem } from "./items";
import { listMovements, recordMovement, stockLevels } from "./movements";
import { checkMarginOf, decideStoreCheck, openStoreChecks, setCheckMargin } from "./store-check";
import { batchCosts } from "@/lib/batches/costs";
import { createBatch } from "@/lib/batches/service";
import { createHouse } from "@/lib/houses/service";
import { saveDevice, setPushSender } from "@/lib/notify/send";
import { today } from "@/lib/today/service";
import { actor, seatMember } from "@/test/actors";
import { setupTestDb } from "@/test/db";
import { AccountModel } from "@/models/account";

setupTestDb();

const TODAY = "2026-11-26";
const add = (...xs: number[]) => Math.round(xs.reduce((n, x) => n + x, 0) * 1000) / 1000;

let pushed: { title: string; body: string }[] = [];
beforeEach(() => {
  process.env.VAPID_PUBLIC_KEY = "public-key";
  process.env.VAPID_PRIVATE_KEY = "private-key";
  pushed = [];
  setPushSender(async (_s, payload) => void pushed.push(JSON.parse(payload)));
});
afterEach(() => {
  setPushSender(null);
  delete process.env.VAPID_PUBLIC_KEY;
  delete process.env.VAPID_PRIVATE_KEY;
});

/**
 * 200 broilers in their fifth week (placed 22 Oct), and the store stocked on 19 Nov: 40 bags of
 * feed and 6 of charcoal. In the week to 26 Nov the birds eat about 10½ bags.
 */
async function farm() {
  const owner = actor({ email: "ada@farm.ng" });
  const manager = actor({ farmId: owner.farmId, role: "manager", email: "bola@farm.ng" });
  const { account } = await seatMember(owner);
  await seatMember(manager);
  await saveDevice(
    String(account._id),
    { endpoint: "https://push.example.com/ada", keys: { p256dh: "p", auth: "a" } },
    "Android",
  );
  const house = await createHouse(owner, { name: "House 1", capacity: 5000 });
  const { batch } = await createBatch(
    owner,
    {
      houseId: house.id,
      placedOn: "2026-10-22",
      breed: "Ross 308",
      delivered: 200,
      pricePerChickKobo: 85_000,
      targetSellAgeDays: 49,
      targetWeightGrams: 2200,
    },
    {},
    "2026-10-22",
  );
  const stocked = async (name: string, category: string, quantity: number) => {
    const item = await createItem(owner, { name, category, unit: "bag", ...(category === "feed" && { unitKg: 25 }) });
    await recordMovement(
      owner,
      { itemId: item.id, type: "opening", paidBy: "cash", quantity, unitCostKobo: 2_000_000, date: "2026-11-19" },
      TODAY,
    );
    return item;
  };
  const feed = await stocked("Finisher feed", "feed", 40);
  const charcoal = await stocked("Charcoal", "fuel", 6);
  return { owner, manager, batch, feed, charcoal };
}

describe("the store check", () => {
  it("raises 40% more feed gone than the birds could eat on Today and tells the owners", async () => {
    const { owner, manager, feed } = await farm();
    // No quiet hours for the owner: the push goes whatever the time the test runs at (by default
    // nothing is pushed from 21:00 to 06:00 in Lagos).
    await AccountModel.updateOne(
      { _id: owner.accountId },
      { $set: { notify: { quietFrom: "00:00", quietTo: "00:00" } } },
    );
    // 15 bags gone: about 4½ more than 200 birds this age eat in a week.
    await submitCount(manager, { lines: [{ itemId: feed.id, counted: 25 }] }, TODAY);
    const [check] = await openStoreChecks(owner.farmId);
    expect(check).toMatchObject({ kind: "feed", used: 15, marginPct: 30, status: "open", from: "2026-11-20" });
    expect(check.expected).toBeGreaterThan(10);
    expect(check.expected).toBeLessThan(11);
    expect(check.extra).toBe(add(15, -check.expected));
    expect(check.text).toMatch(
      /^About 4.* bags more feed went than the birds could eat this week\. Check the store\.$/,
    );
    expect(pushed).toEqual([
      expect.objectContaining({
        title: "Check the store at Fowlex Farms",
        body: check.text.replace(" Check the store.", ""),
      }),
    ]);
    const needs = (await today(owner, TODAY)).needs;
    expect(needs).toContainEqual({ key: "store-check", text: check.text, href: "/inventory?view=stock" });
    // Only the owner decides, and sees it on Today.
    expect((await today(manager, TODAY)).needs.some((n) => n.key === "store-check")).toBe(false);
  });

  it("records the extra as lost: the batch keeps what its birds ate, and the loss is booked", async () => {
    const { owner, manager, batch, feed } = await farm();
    await submitCount(manager, { lines: [{ itemId: feed.id, counted: 25 }] }, TODAY);
    const [check] = await openStoreChecks(owner.farmId);
    const refused = (p: Promise<unknown>) =>
      p.then(
        () => null,
        (e: { status: number; field?: string }) => e,
      );
    expect(
      await refused(decideStoreCheck(manager, check.id, { decision: "lost", note: "x", version: check.version })),
    ).toMatchObject({ status: 403 });
    expect(
      await refused(decideStoreCheck(owner, check.id, { decision: "lost", version: check.version })),
    ).toMatchObject({ field: "note" });
    expect(
      await refused(decideStoreCheck(owner, check.id, { decision: "maybe", version: check.version })),
    ).toMatchObject({ field: "decision" });
    expect(await refused(decideStoreCheck(owner, check.id, { decision: "share", version: 99 }))).toMatchObject({
      status: 409,
    });
    expect(
      await decideStoreCheck(owner, check.id, {
        decision: "lost",
        note: "Bags missing from the store",
        version: check.version,
      }),
    ).toBe(0);

    const costs = await batchCosts(owner, batch.id, TODAY);
    expect(costs.stock[0].quantity).toBe(check.expected);
    const lost = (await listMovements(owner.farmId, feed.id)).filter((m) => m.notes.startsWith("Lost:"));
    expect(lost).toMatchObject([
      { type: "adjustment", quantity: -check.extra, batchId: null, notes: "Lost: Bags missing from the store" },
    ]);
    // The store still shows what was counted.
    expect((await stockLevels(owner.farmId)).get(feed.id)?.onHand).toBe(25);
    expect(await openStoreChecks(owner.farmId)).toEqual([]);
    expect(
      await refused(decideStoreCheck(owner, check.id, { decision: "share", version: check.version + 1 })),
    ).toMatchObject({ status: 409 });
  });

  it("shares it anyway when the owner says so, and goes with its count when that's thrown away", async () => {
    const { owner, manager, batch, feed } = await farm();
    const count = await submitCount(manager, { lines: [{ itemId: feed.id, counted: 25 }] }, TODAY);
    const [check] = await openStoreChecks(owner.farmId);
    await decideStoreCheck(owner, check.id, { decision: "share", version: check.version });
    expect((await batchCosts(owner, batch.id, TODAY)).stock[0].quantity).toBe(15);

    const again = await submitCount(manager, { date: TODAY, lines: [{ itemId: feed.id, counted: 5 }] }, TODAY);
    expect(await openStoreChecks(owner.farmId)).toHaveLength(1);
    await discardCount(owner, again.id, { version: again.version });
    expect(await openStoreChecks(owner.farmId)).toEqual([]);
    void count;
  });

  it("raises nothing within the margin, and follows the owner's margin", async () => {
    const { owner, manager, feed } = await farm();
    // 12 bags: about 15% over what the birds eat.
    await submitCount(manager, { lines: [{ itemId: feed.id, counted: 28 }] }, TODAY);
    expect(await openStoreChecks(owner.farmId)).toEqual([]);
    expect(pushed).toEqual([]);
    expect(await checkMarginOf(owner.farmId)).toBe(30);
    expect(await setCheckMargin(owner, 10)).toEqual({ checkMargin: 10 });
    await submitCount(manager, { date: "2026-11-27", lines: [{ itemId: feed.id, counted: 25.5 }] }, "2026-11-27");
    expect((await openStoreChecks(owner.farmId))[0]).toMatchObject({ marginPct: 10 });
    const refused = (p: Promise<unknown>) =>
      p.then(
        () => null,
        (e: { status: number }) => e.status,
      );
    expect(await refused(setCheckMargin(manager, 20))).toBe(403);
    expect(await refused(setCheckMargin(owner, 1))).toBe(400);
  });

  it("raises charcoal gone with no chicks brooding, and records it all as lost", async () => {
    const { owner, manager, batch, charcoal } = await farm();
    await submitCount(manager, { lines: [{ itemId: charcoal.id, counted: 4 }] }, TODAY);
    const [check] = await openStoreChecks(owner.farmId);
    expect(check).toMatchObject({ kind: "charcoal", used: 2, expected: 0, extra: 2 });
    expect(check.text).toBe(
      "About 2 bags of charcoal went this week with no chicks brooding to warm. Check the store.",
    );
    await decideStoreCheck(owner, check.id, { decision: "lost", note: "Taken home", version: check.version });
    expect((await batchCosts(owner, batch.id, TODAY)).stock).toEqual([]);
  });
});
