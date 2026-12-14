import { Types } from "mongoose";
import { describe, expect, it } from "vitest";

import { hrefOf, RESOURCES, resourceOf } from "./resources";
import { listActivity, markSeen, unreadCount } from "./service";
import { AuditLogModel } from "@/models/audit-log";
import { UserModel } from "@/models/user";
import { actor, seatActors } from "@/test/actors";
import { setupTestDb } from "@/test/db";

setupTestDb();

const minutesAgo = (n: number) => new Date(Date.now() - n * 60_000);

async function farm() {
  const seat = actor();
  await seatActors();
  const farmId = new Types.ObjectId(seat.farmId);
  const businessId = new Types.ObjectId(seat.businessId);
  const owner = await UserModel.create({ farmId, email: `ada-${farmId}@f.com`, name: "Ada Owner", role: "owner" });
  const manager = await UserModel.create({
    farmId,
    email: `musa-${farmId}@f.com`,
    name: "Musa Manager",
    role: "manager",
  });
  // Only the rows each test writes.
  await AuditLogModel.deleteMany({ farmId });
  const me = actor({
    id: String(owner._id),
    farmId: seat.farmId,
    name: "Ada Owner",
    email: owner.email,
    role: "owner",
  });
  /** Writes audit rows as they'd be written, at a set time (raw, so the time sticks). */
  const log = (rows: Record<string, unknown>[]) =>
    AuditLogModel.collection.insertMany(
      rows.map((r) => ({
        businessId,
        farmId,
        actorId: manager._id,
        actorName: "Musa Manager",
        origin: "person",
        label: "",
        refs: {},
        changes: [],
        docId: new Types.ObjectId(),
        ...r,
      })),
    );
  return { farmId, owner, manager, me, log };
}

describe("notifications", () => {
  it("shows one action as one notification, named by its most telling record, opening it", async () => {
    const { me, log } = await farm();
    const expenseId = new Types.ObjectId();
    const itemId = new Types.ObjectId();
    await log([
      {
        opId: "op-buy",
        action: "create",
        model: "InventoryItem",
        docId: itemId,
        label: "Starter",
        createdAt: minutesAgo(5),
      },
      {
        opId: "op-buy",
        action: "create",
        model: "Expense",
        docId: expenseId,
        label: "EXP-2026-0012",
        createdAt: minutesAgo(5),
      },
      {
        opId: "op-buy",
        action: "create",
        model: "StockMovement",
        refs: { itemId: String(itemId), sourceKind: "purchase", sourceId: String(expenseId) },
        createdAt: minutesAgo(5),
      },
    ]);
    const { items, next } = await listActivity(me);
    expect(next).toBeNull();
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      id: "op-buy",
      actor: { name: "Musa Manager", origin: "person", you: false },
      summary: "added expense EXP-2026-0012, and 2 more changes",
      href: `/expenses?open=${expenseId}`,
      tone: "neutral",
    });
    expect(items[0].entries.map((e) => [e.noun, e.href])).toEqual([
      ["stock item", `/inventory/${itemId}`],
      ["expense", `/expenses?open=${expenseId}`],
      ["stock record", `/inventory/${itemId}`],
    ]);
  });

  it("says what changed in plain words, counts like records, and warns of deletes and wrong passwords", async () => {
    const { me, log, owner } = await farm();
    const batchId = new Types.ObjectId();
    await log([
      {
        opId: "op-edit",
        action: "update",
        model: "Batch",
        docId: batchId,
        label: "B-2026-03",
        changes: [
          { field: "pricePerChickKobo", before: 80_000, after: 85_000 },
          { field: "supplierId", before: String(new Types.ObjectId()), after: null },
          { field: "lines", before: [1, 2], after: [1] },
          { field: "address", before: { line: "a" }, after: null },
        ],
        createdAt: minutesAgo(4),
      },
      ...[1, 2, 3].map((n) => ({
        opId: "op-three",
        action: "create",
        model: "Expense",
        label: `EXP-${n}`,
        createdAt: minutesAgo(3),
      })),
      { opId: "op-del", action: "delete", model: "Customer", label: "The Grill", createdAt: minutesAgo(2) },
      {
        opId: "op-pw",
        action: "event",
        event: "sign_in_failed",
        model: "User",
        docId: owner._id,
        actorId: null,
        actorName: "Someone",
        origin: "system",
        label: "Ada Owner (ada@f.com)",
        createdAt: minutesAgo(1),
      },
    ]);
    const { items } = await listActivity(me);
    expect(items.map((i) => [i.actor.name, i.summary, i.tone, i.href])).toEqual([
      ["Someone", "tried a wrong password for Ada Owner", "warning", "/settings/users"],
      ["Musa Manager", "deleted customer The Grill", "warning", "/customers"],
      ["Musa Manager", "added 3 expenses", "neutral", expect.stringMatching(/^\/expenses\?open=/)],
      ["Musa Manager", "changed batch B-2026-03", "neutral", `/batches/${batchId}`],
    ]);
    expect(items[3].entries[0].changes).toEqual([
      { field: "Price per chick", before: "₦800.00", after: "₦850.00" },
      { field: "Supplier", before: "another record", after: "–" },
      { field: "Lines", before: "2 listed", after: "1 listed" },
      { field: "Address", before: "set", after: "–" },
    ]);
  });

  it("marks what others did since they last looked as new, and the bell counts it", async () => {
    const { me, log, owner } = await farm();
    // First look: nothing before it is new.
    expect(await unreadCount(me)).toBe(0);
    await log([
      { opId: "op-a", action: "create", model: "Expense", label: "EXP-1", createdAt: new Date(Date.now() + 1000) },
      { opId: "op-a", action: "create", model: "StockMovement", createdAt: new Date(Date.now() + 1000) },
      { opId: "op-b", action: "create", model: "Supplier", label: "Agro", createdAt: new Date(Date.now() + 2000) },
      // Their own doing is never "new" to them.
      {
        opId: "op-mine",
        action: "create",
        model: "Customer",
        label: "Mine",
        actorId: owner._id,
        actorName: "Ada Owner",
        createdAt: new Date(Date.now() + 3000),
      },
      // Bookkeeping Fowlex does as people use it isn't news.
      { opId: "op-quiet", action: "update", model: "PaystackAccount", createdAt: new Date(Date.now() + 4000) },
    ]);
    expect(await unreadCount(me)).toBe(2);
    const { items } = await listActivity(me);
    expect(items.map((i) => [i.summary, i.unread, i.actor.you])).toEqual([
      ["added customer Mine", false, true],
      ["added supplier Agro", true, false],
      ["added expense EXP-1, and 1 more change", true, false],
    ]);
    await markSeen(me, new Date(Date.now() + 10_000));
    expect(await unreadCount(me)).toBe(0);
  });

  it("pages through older actions without showing one twice, and old rows stand alone", async () => {
    const { me, log } = await farm();
    await log([
      { action: "create", model: "Supplier", label: "Old one", createdAt: minutesAgo(60) },
      { action: "create", model: "Supplier", label: "Old two", createdAt: minutesAgo(59) },
      { opId: "op-1", action: "create", model: "Expense", label: "EXP-1", createdAt: minutesAgo(30) },
      { opId: "op-1", action: "create", model: "StockMovement", createdAt: minutesAgo(30) },
      { opId: "op-2", action: "create", model: "Expense", label: "EXP-2", createdAt: minutesAgo(20) },
      { opId: "op-3", action: "create", model: "Expense", label: "EXP-3", createdAt: minutesAgo(10) },
    ]);
    const first = await listActivity(me, { limit: 2 });
    expect(first.items.map((i) => i.summary)).toEqual(["added expense EXP-3", "added expense EXP-2"]);
    const second = await listActivity(me, { limit: 2, before: first.next });
    expect(second.items.map((i) => i.summary)).toEqual([
      "added expense EXP-1, and 1 more change",
      "added supplier Old two",
    ]);
    const third = await listActivity(me, { limit: 2, before: second.next });
    expect(third.items.map((i) => i.summary)).toEqual(["added supplier Old one"]);
    expect(third.next).toBeNull();
    // Nonsense paging is the first page.
    expect((await listActivity(me, { before: "not a date", limit: 99 })).items).toHaveLength(5);
  });
});

describe("where an action opens", () => {
  const at = (model: string, refs: Record<string, string> = {}, action = "update") =>
    hrefOf(model, { docId: "d1", refs, action });

  it("opens the record, or where it's seen, or its list once deleted", () => {
    expect(at("Invoice")).toBe("/invoices?open=d1");
    expect(at("DailyLog", { batchId: "b1" })).toBe("/batches/b1?tab=logs");
    expect(at("HealthEvent", { batchId: "b1" })).toBe("/batches/b1?tab=health");
    expect(at("Payment", { invoiceId: "i1" })).toBe("/invoices?open=i1");
    expect(at("Payout", { expenseId: "e1" })).toBe("/expenses?open=e1");
    expect(at("Advance", { employeeId: "p1" })).toBe("/people/p1");
    expect(at("ContractChange", { contractId: "c1" })).toBe("/contracts/c1");
    // Missing what it belongs to: its list.
    expect(at("StockMovement")).toBe("/inventory");
    expect(at("Expense", {}, "delete")).toBe("/expenses");
    // A kind Fowlex doesn't know opens nowhere.
    expect(at("Mystery")).toBeNull();
    expect(resourceOf("Mystery").noun).toBe("record");
  });

  it("gives every kind of record a name, and a place even without what it belongs to", () => {
    const refs = {
      batchId: "b1",
      itemId: "i1",
      invoiceId: "v1",
      expenseId: "e1",
      employeeId: "p1",
      contractId: "c1",
    };
    for (const [model, resource] of Object.entries(RESOURCES)) {
      expect(resource.noun, model).toMatch(/\w/);
      expect(resource.plural, model).toMatch(/\w/);
      // With what it belongs to, it opens somewhere; without it, its own page or its list.
      expect(at(model, refs), model).toMatch(/^\//);
      expect(at(model, {}), model).toBe(resource.href({ docId: "d1", refs: {}, action: "update" }) ?? resource.list);
      expect(at(model, {}, "delete"), model).toBe(resource.list);
    }
  });
});

describe("what each kind of action says", () => {
  it("names every account event, and falls back for any other", async () => {
    const { me, log, owner } = await farm();
    const events = [
      "sign_in_locked",
      "password_reset_requested",
      "password_reset",
      "joined",
      "signed_out",
      "brand_new",
    ];
    await log(
      events.map((event, n) => ({
        opId: `op-${event}`,
        action: "event",
        event,
        model: "User",
        docId: owner._id,
        actorId: owner._id,
        actorName: "Ada Owner",
        label: "Ada Owner (ada@f.com)",
        createdAt: minutesAgo(10 - n),
      })),
    );
    // Rows from before origins were kept: a person if someone's named, Fowlex if not.
    await log([
      { opId: "op-old", action: "restore", model: "Supplier", label: "Agro", origin: null, createdAt: minutesAgo(1) },
      {
        opId: "op-sys",
        action: "update",
        model: "Batch",
        label: "",
        origin: null,
        actorId: null,
        actorName: null,
        createdAt: minutesAgo(0.5),
      },
    ]);
    const { items } = await listActivity(me);
    expect(items.map((i) => [i.actor.name, i.actor.origin, i.summary])).toEqual([
      ["System", "system", "changed batch"],
      ["Musa Manager", "person", "restored supplier Agro"],
      ["Ada Owner", "person", "event"],
      ["Ada Owner", "person", "signed out"],
      ["Ada Owner", "person", "joined"],
      ["Ada Owner", "person", "password reset"],
      ["Ada Owner", "person", "asked for a password reset link for Ada Owner"],
      ["Ada Owner", "person", "paused sign-in for Ada Owner after too many wrong passwords"],
    ]);
    expect(items[0].actor.you).toBe(false);
    expect(items.find((i) => i.summary.startsWith("paused"))!.tone).toBe("warning");
  });
});
