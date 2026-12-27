import { describe, expect, it, vi } from "vitest";

import { createItem, deleteItem, listItems, updateItem } from "./items";
import { trackingOf } from "./rules";
import { InventoryItemModel } from "@/models/inventory-item";
import { actor as person, seatActors } from "@/test/actors";
import { oid, setupTestDb } from "@/test/db";

setupTestDb();

/** A manager on a farm of their own, seated. */
const actor = async () => {
  const a = person({ email: "a@f.com", role: "manager" });
  await seatActors();
  return a;
};
const refusal = (p: Promise<unknown>) =>
  p.then(
    () => null,
    (e: { status: number; code: string; field?: string }) => ({ status: e.status, code: e.code, field: e.field }),
  );
const starter = { name: "Starter feed", category: "feed", unit: "bag", unitKg: 25, reorderLevel: 10 };

describe("inventory items", () => {
  it("adds a 25 kg bag of starter feed with a reorder level of 10, and lists by kind then name", async () => {
    const a = await actor();
    const item = await createItem(a, { ...starter, name: "  Starter   feed " });
    expect(item).toMatchObject({ name: "Starter feed", unitKg: 25, reorderLevel: 10, notes: "", archived: false });
    await createItem(a, { name: "Diesel", category: "fuel", unit: "litre", reorderLevel: "" });
    await createItem(a, { name: "Grower feed", category: "feed", unit: "bag", unitKg: 25 });
    expect((await listItems(a.farmId)).map((i) => i.name)).toEqual(["Grower feed", "Starter feed", "Diesel"]);
    expect(await listItems(String(oid()))).toEqual([]);
  });

  it("keeps a drug's withdrawal period, and drops one sent for anything else", async () => {
    const a = await actor();
    const drug = await createItem(a, { name: "Tylosin", category: "medication", unit: "bottle", withdrawalDays: 7 });
    expect(drug.withdrawalDays).toBe(7);
    const edited = await updateItem(a, drug.id, { ...drug, withdrawalDays: "" }, drug.version);
    expect(edited.withdrawalDays).toBeNull();
    // Only drugs and vaccines carry one: feed sent with one keeps none.
    expect((await createItem(a, { ...starter, withdrawalDays: 4 })).withdrawalDays).toBeNull();
    expect(
      await refusal(createItem(a, { name: "X", category: "vaccine", unit: "vial", withdrawalDays: 99 })),
    ).toMatchObject({ status: 400, field: "withdrawalDays" });
  });

  it("refuses a second item with the same name on a farm, but not on another", async () => {
    const a = await actor();
    await createItem(a, starter);
    expect(await refusal(createItem(a, { ...starter, name: "starter FEED" }))).toMatchObject({
      status: 409,
      code: "duplicate_name",
    });
    expect((await createItem(await actor(), starter)).name).toBe("Starter feed");
    expect(await refusal(createItem(a, { ...starter, unitKg: null }))).toMatchObject({ field: "unitKg" });
  });

  it("edits, archives and deletes, refusing stale forms and clashing names", async () => {
    const a = await actor();
    const item = await createItem(a, starter);
    await createItem(a, { ...starter, name: "Grower feed" });
    const saved = await updateItem(a, item.id, { ...starter, reorderLevel: 15, archived: true }, 0);
    expect(saved).toMatchObject({ reorderLevel: 15, archived: true, version: 1 });
    expect(await refusal(updateItem(a, item.id, starter, 0))).toMatchObject({ code: "stale" });
    expect(await refusal(updateItem(a, item.id, { ...starter, name: "Grower Feed" }, 1))).toMatchObject({
      code: "duplicate_name",
    });
    await deleteItem(a, item.id);
    expect((await listItems(a.farmId)).map((i) => i.name)).toEqual(["Grower feed"]);
    expect(await refusal(deleteItem(a, item.id))).toMatchObject({ status: 404 });
    expect(await refusal(updateItem(a, "nope", starter, 0))).toMatchObject({ status: 404 });
  });

  it("refuses a save that loses a race", async () => {
    const a = await actor();
    const item = await createItem(a, starter);
    const lost = Object.assign(new Error("No matching document"), { name: "VersionError" });
    const save = vi.spyOn(InventoryItemModel.prototype, "save").mockRejectedValueOnce(lost);
    expect(await refusal(updateItem(a, item.id, starter, 0))).toMatchObject({ code: "stale" });
    save.mockRejectedValueOnce(new Error("disk full"));
    await expect(updateItem(a, item.id, starter, 0)).rejects.toThrow("disk full");
    vi.spyOn(InventoryItemModel, "create").mockRejectedValueOnce(new Error("disk full"));
    await expect(createItem(a, { ...starter, name: "Other" })).rejects.toThrow("disk full");
  });

  it("counts feed, litter and charcoal by default; logs one every day when asked; drugs only through a batch", async () => {
    const a = await actor();
    const feed = await createItem(a, starter);
    const shavings = await createItem(a, { name: "Wood shavings", category: "litter", unit: "bag" });
    const charcoal = await createItem(a, { name: "Charcoal", category: "fuel", unit: "bag" });
    const drug = await createItem(a, { name: "Amprolium", category: "medication", unit: "sachet" });
    const vaccine = await createItem(a, { name: "Lasota", category: "vaccine", unit: "vial" });
    const eggs = await createItem(a, { name: "Eggs", category: "eggs", unit: "tray" });
    expect([feed, shavings, charcoal, drug, vaccine, eggs].map(trackingOf)).toEqual([
      "count",
      "count",
      "count",
      "batch",
      "batch",
      "kept",
    ]);
    // Nothing is logged every day any more (Phase 20): sent, it's dropped.
    const diesel = await createItem(a, { name: "Diesel", category: "fuel", unit: "litre", logDaily: true });
    expect(trackingOf(diesel)).toBe("count");
    expect(diesel).not.toHaveProperty("logDaily");
  });

});
