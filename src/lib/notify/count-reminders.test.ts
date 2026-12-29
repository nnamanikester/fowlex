import { Types } from "mongoose";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { sendCountReminders } from "./count-reminders";
import { saveDevice, setPushSender } from "./send";
import type { CurrentUser } from "@/lib/auth/current-user";
import { setCountDay, submitCount } from "@/lib/inventory/counts";
import { createItem, updateItem } from "@/lib/inventory/items";
import { actor, seatMember } from "@/test/actors";
import { setupTestDb } from "@/test/db";
import { InventoryItemModel } from "@/models/inventory-item";
import { StockMovementModel } from "@/models/stock-movement";

setupTestDb();

/** A time in Lagos (UTC+1) on a day: 27 December 2026 is a Sunday. */
const at = (day: string, hhmm: string) => new Date(`${day}T${hhmm}:00+01:00`);
const SUNDAY = "2026-12-27";

let sent: { endpoint: string; title: string; body: string; url: string }[] = [];
beforeEach(() => {
  process.env.VAPID_PUBLIC_KEY = "public-key";
  process.env.VAPID_PRIVATE_KEY = "private-key";
  sent = [];
  setPushSender(async (s, payload) => void sent.push({ endpoint: s.endpoint, ...JSON.parse(payload) }));
});
afterEach(() => {
  setPushSender(null);
  delete process.env.VAPID_PUBLIC_KEY;
  delete process.env.VAPID_PRIVATE_KEY;
});

/** A farm with an owner and a farm hand, each with a phone, and feed counted in the store. */
async function farm() {
  const owner = actor({ email: "ada@farm.ng" });
  const people: Record<string, CurrentUser> = {
    owner,
    staff: actor({ farmId: owner.farmId, role: "staff", email: "musa@farm.ng" }),
  };
  for (const [role, who] of Object.entries(people)) {
    const { account } = await seatMember(who);
    await saveDevice(
      String(account._id),
      { endpoint: `https://push.example.com/${role}`, keys: { p256dh: "p", auth: "a" } },
      "Android",
    );
  }
  const feed = await createItem(owner, { name: "Starter feed", category: "feed", unit: "bag", unitKg: 25 });
  return { owner, staff: people.staff, feed };
}

describe("the weekly count reminder", () => {
  it("asks whoever logs on the farm's day, from its logging time, once", async () => {
    await farm();
    expect(await sendCountReminders(at(SUNDAY, "06:30"))).toBe(0);
    expect(await sendCountReminders(at(SUNDAY, "07:05"))).toBe(1);
    expect(sent).toEqual([
      expect.objectContaining({
        endpoint: "https://push.example.com/staff",
        title: "Count the store at Fowlex Farms",
        body: "Say what's left of the feed, shavings and charcoal. It takes a minute.",
        url: "/inventory/count",
      }),
    ]);
    expect(await sendCountReminders(at(SUNDAY, "08:05"))).toBe(0);
    // Not on the other days.
    expect(await sendCountReminders(at("2026-12-28", "07:05"))).toBe(0);
  });

  it("only when no count was made that week, and on the day the farm chose", async () => {
    const { owner, staff, feed } = await farm();
    await submitCount(staff, { date: "2026-12-21", lines: [{ itemId: feed.id, counted: 0 }] }, "2026-12-21");
    expect(await sendCountReminders(at(SUNDAY, "07:05"))).toBe(0);
    // A week on, with no count since: asked. Moved to Wednesday: asked then, not on Sunday.
    await setCountDay(owner, 3);
    expect(await sendCountReminders(at("2027-01-03", "07:05"))).toBe(0);
    expect(await sendCountReminders(at("2026-12-30", "07:05"))).toBe(1);
  });

  it("never asks a farm that counts nothing", async () => {
    const { owner, feed } = await farm();
    await updateItem(
      owner,
      feed.id,
      { name: "Starter feed", category: "feed", unit: "bag", unitKg: 25, archived: true },
      0,
    );
    expect(await sendCountReminders(at(SUNDAY, "07:05"))).toBe(0);
  });

  it("isn't asked while the farm's day says bags finished; is after two quiet weeks", async () => {
    const { feed: made } = await farm();
    const feed = (await InventoryItemModel.findById(made.id).lean())!;
    const movement = (date: string) =>
      StockMovementModel.collection.insertOne({
        farmId: feed.farmId,
        businessId: feed.businessId,
        itemId: feed._id,
        type: "usage",
        quantity: -1,
        date,
        source: { kind: "farm-day", id: new Types.ObjectId() },
        deletedAt: null,
      });
    await movement("2026-12-20");
    expect(await sendCountReminders(at(SUNDAY, "07:05"))).toBe(0);
    // Two weeks on, nothing said to finish since: the count is asked for.
    expect(await sendCountReminders(at("2027-01-03", "07:05"))).toBe(1);
  });
});
