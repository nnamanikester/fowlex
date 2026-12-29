import { describe, expect, it } from "vitest";

import { today } from "./service";
import { createItem } from "@/lib/inventory/items";
import { actor, seatActors } from "@/test/actors";
import { setupTestDb } from "@/test/db";

setupTestDb();

const DAY = "2026-12-21";

describe("Needs you: what opens a flow right there", () => {
  it("buys what's running low from Today, the item chosen, for those who may spend", async () => {
    const owner = actor({ email: "a@f.com" });
    await seatActors();
    const feed = await createItem(owner, {
      name: "Starter feed",
      category: "feed",
      unit: "bag",
      unitKg: 25,
      reorderLevel: 10,
    });

    const need = (await today(owner, DAY)).needs.find((n) => n.key === "stock");
    expect(need).toEqual({
      key: "stock",
      text: "Starter feed running low",
      href: "/inventory",
      open: { kind: "expense", prefill: { defaults: { kind: "stock", itemId: feed.id } } },
    });

    const staff = actor({ email: "s@f.com", role: "staff", businessId: owner.businessId, farmId: owner.farmId });
    await seatActors();
    const theirs = (await today(staff, DAY)).needs.find((n) => n.key === "stock");
    expect(theirs?.open).toBeUndefined();
  });
});
