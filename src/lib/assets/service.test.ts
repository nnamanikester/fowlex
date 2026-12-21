import { Types } from "mongoose";
import { describe, expect, it, vi } from "vitest";

import { bookValue, depreciationFor } from "./rules";
import { createAsset, deleteAsset, disposeAsset, getAsset, listAssets, pageAssets, updateAsset } from "./service";
import { createExpense, deleteExpense } from "@/lib/expenses/service";
import { AssetModel } from "@/models/asset";
import { ExpenseModel } from "@/models/expense";
import { actor, seatActors } from "@/test/actors";
import { setupTestDb } from "@/test/db";

setupTestDb();

const TODAY = "2026-11-27";
/** An owner on a farm of their own business, seated. */
const owner = async () => {
  const a = actor({ email: "a@f.com" });
  await seatActors();
  return a;
};
const refusal = (p: Promise<unknown>) =>
  p.then(
    () => null,
    (e: { status: number; code: string; field?: string }) => ({ status: e.status, code: e.code, field: e.field }),
  );
const generator = {
  name: " Perkins   generator ",
  kind: "generator",
  costKobo: 60_000_000,
  purchasedOn: "2026-01-10",
  usefulLifeMonths: 24,
};

describe("equipment", () => {
  it("adds a ₦600,000 generator costing ₦25,000 a month, and values what's left", async () => {
    const a = await owner();
    const asset = await createAsset(a, generator, TODAY);
    expect(asset).toMatchObject({
      name: "Perkins generator",
      salvageKobo: 0,
      status: "in-use",
      monthlyKobo: 2_500_000,
      bookValueKobo: 60_000_000 - 11 * 2_500_000,
      expenseId: null,
    });
    expect((await listAssets(a.businessId, TODAY)).map((x) => x.name)).toEqual(["Perkins generator"]);
    expect(await refusal(createAsset(a, { ...generator, usefulLifeMonths: 0 }, TODAY))).toMatchObject({
      field: "usefulLifeMonths",
    });
    expect((await createAsset(a, { ...generator, purchasedOn: "" }, TODAY)).purchasedOn).toBe(TODAY);
  });

  it("edits, refuses stale forms, and records a sale that stops its depreciation", async () => {
    const a = await owner();
    const asset = await createAsset(a, generator, TODAY);
    const saved = await updateAsset(a, asset.id, { ...generator, usefulLifeMonths: 12, salvageKobo: 0 }, 0, TODAY);
    expect(saved).toMatchObject({ usefulLifeMonths: 12, monthlyKobo: 5_000_000, version: 1 });
    expect(await refusal(updateAsset(a, asset.id, generator, 0, TODAY))).toMatchObject({ code: "stale" });
    expect(await refusal(disposeAsset(a, asset.id, { status: "lost" }, TODAY))).toMatchObject({ field: "status" });
    expect(await refusal(disposeAsset(a, asset.id, { status: "sold", disposedOn: "2025-01-01" }, TODAY))).toMatchObject(
      { field: "disposedOn" },
    );
    expect(await refusal(disposeAsset(a, asset.id, { status: "sold", proceedsKobo: -1 }, TODAY))).toMatchObject({
      field: "proceedsKobo",
    });
    const sold = await disposeAsset(
      a,
      asset.id,
      { status: "sold", disposedOn: "2026-10-31", proceedsKobo: 10_000_000 },
      TODAY,
    );
    expect(sold).toMatchObject({ status: "sold", proceedsKobo: 10_000_000, bookValueKobo: 0, monthlyKobo: 0 });
    expect(await refusal(disposeAsset(a, asset.id, { status: "scrapped" }, TODAY))).toMatchObject({ code: "disposed" });
    const scrapped = await disposeAsset(
      a,
      (await createAsset(a, generator, TODAY)).id,
      { status: "scrapped", proceedsKobo: 5 },
      TODAY,
    );
    expect(scrapped).toMatchObject({ disposedOn: TODAY, proceedsKobo: 0 });
  });

  it("deletes equipment added by hand, and refuses a save that loses a race", async () => {
    const a = await owner();
    const asset = await createAsset(a, generator, TODAY);
    const lost = Object.assign(new Error("No matching document"), { name: "VersionError" });
    const save = vi.spyOn(AssetModel.prototype, "save").mockRejectedValueOnce(lost);
    expect(await refusal(updateAsset(a, asset.id, generator, 0, TODAY))).toMatchObject({ code: "stale" });
    save.mockRejectedValueOnce(new Error("disk full"));
    await expect(updateAsset(a, asset.id, generator, 0, TODAY)).rejects.toThrow("disk full");
    save.mockRestore();
    await deleteAsset(a, asset.id);
    expect(await listAssets(a.businessId, TODAY)).toEqual([]);
    expect(await refusal(deleteAsset(a, asset.id))).toMatchObject({ status: 404 });
  });
});

describe("equipment bought through Spend money", () => {
  const spend = (asset: Record<string, unknown> | undefined) => ({
    category: "equipment",
    amountKobo: 60_000_000,
    description: "Perkins generator",
    method: "cash",
    date: "2026-11-02",
    asset,
  });

  it("is made with its expense (marked capital), keeps the expense's cost and day, and goes with it", async () => {
    const a = await owner();
    const { expense } = await createExpense(
      a,
      spend({ name: "Perkins generator", kind: "generator", usefulLifeMonths: 24 }),
      {},
      TODAY,
    );
    expect(expense.capital).toBe(true);
    const [asset] = await listAssets(a.businessId, TODAY);
    expect(asset).toMatchObject({
      costKobo: 60_000_000,
      purchasedOn: "2026-11-02",
      expenseId: expense.id,
      monthlyKobo: 2_500_000,
    });
    const edited = await updateAsset(
      a,
      asset.id,
      { ...asset, costKobo: 1, purchasedOn: "2026-01-01", usefulLifeMonths: 12 },
      0,
      TODAY,
    );
    expect(edited).toMatchObject({ costKobo: 60_000_000, purchasedOn: "2026-11-02", usefulLifeMonths: 12 });
    expect(await refusal(deleteAsset(a, asset.id))).toMatchObject({ code: "has_expense" });
    await deleteExpense(a, expense.id);
    expect(await listAssets(a.businessId, TODAY)).toEqual([]);
  });

  it("is checked before anything is saved, and only for equipment bought outright", async () => {
    const a = await owner();
    expect(
      await refusal(createExpense(a, spend({ name: "Generator", kind: "generator", usefulLifeMonths: 0 }), {}, TODAY)),
    ).toMatchObject({
      field: "asset.usefulLifeMonths",
    });
    expect(await ExpenseModel.countDocuments({ farmId: a.farmId })).toBe(0);
    const { expense } = await createExpense(
      a,
      { ...spend({ kind: "generator", usefulLifeMonths: 24 }), category: "repairs" },
      {},
      TODAY,
    );
    expect(expense.capital).toBe(false);
    expect((await createExpense(a, spend(undefined), {}, TODAY)).expense.capital).toBe(false);
    expect(await listAssets(a.businessId, TODAY)).toEqual([]);
  });
});

describe("the equipment list, a page at a time", () => {
  const seed = (businessId: string, farmId: string, rows: Record<string, unknown>[]) =>
    AssetModel.collection.insertMany(
      rows.map((r, i) => ({
        businessId: new Types.ObjectId(businessId),
        farmId: new Types.ObjectId(farmId),
        name: `Piece ${i}`,
        kind: "generator",
        costKobo: 1_200_000,
        salvageKobo: 0,
        purchasedOn: "2026-01-10",
        usefulLifeMonths: 12,
        status: "in-use",
        disposedOn: null,
        proceedsKobo: 0,
        expenseId: null,
        notes: "",
        deletedAt: null,
        createdBy: null,
        createdAt: new Date(Date.UTC(2026, 0, 1) + i * 1000),
        updatedAt: new Date(),
        ...r,
      })),
    );

  it("adds up worth and this month's depreciation in the database exactly as the list does piece by piece", async () => {
    const a = await owner();
    await seed(a.businessId, a.farmId, [
      // In its first month, mid-life, in its last month (the rounding settled), and done.
      { purchasedOn: "2026-11-02", costKobo: 1_000_001, usefulLifeMonths: 7, salvageKobo: 10 },
      { purchasedOn: "2026-03-15", costKobo: 60_000_000, usefulLifeMonths: 24 },
      { purchasedOn: "2025-12-31", costKobo: 1_000_000, usefulLifeMonths: 12, salvageKobo: 333 },
      { purchasedOn: "2020-01-01", costKobo: 500_000, usefulLifeMonths: 36, salvageKobo: 50_000 },
      // Not bought yet this month, salvage above cost, sold this month, scrapped months ago.
      { purchasedOn: "2026-12-01", costKobo: 900_000, usefulLifeMonths: 10 },
      { purchasedOn: "2026-06-01", costKobo: 100_000, salvageKobo: 200_000, usefulLifeMonths: 5 },
      { purchasedOn: "2026-02-01", status: "sold", disposedOn: "2026-11-03", proceedsKobo: 1 },
      { purchasedOn: "2025-02-01", status: "scrapped", disposedOn: "2026-04-30", usefulLifeMonths: 60 },
    ]);
    const b = actor({ email: "b@f.com" });
    await seatActors();
    await seed(b.businessId, b.farmId, [{}, {}]);
    const every = await listAssets(a.businessId, TODAY);
    const page = await pageAssets(a.businessId, { page: 1, size: 3 }, TODAY);
    expect(page).toMatchObject({ total: 8, page: 1, size: 3 });
    expect(page.rows.map((r) => r.id)).toEqual(every.slice(0, 3).map((r) => r.id));
    expect((await pageAssets(a.businessId, { page: 3, size: 3 }, TODAY)).rows.map((r) => r.id)).toEqual(
      every.slice(6).map((r) => r.id),
    );
    const inUse = every.filter((x) => x.status === "in-use");
    expect(page.totals).toEqual({
      worthKobo: inUse.reduce((n, x) => n + bookValue(x, TODAY), 0),
      inUse: inUse.length,
      monthlyKobo: every.reduce((n, x) => n + depreciationFor(x, TODAY.slice(0, 7)), 0),
    });
    expect(page.totals.monthlyKobo).toBeGreaterThan(0);
    expect(await pageAssets((await owner()).businessId, undefined, TODAY)).toEqual({
      rows: [],
      total: 0,
      page: 1,
      size: 50,
      totals: { worthKobo: 0, inUse: 0, monthlyKobo: 0 },
    });
  });

  it("opens one piece by id, only the business's own, and lists a kind for choices", async () => {
    const a = await owner();
    const made = await createAsset(a, generator, TODAY);
    await createAsset(a, { ...generator, name: "Incubator", kind: "incubator" }, TODAY);
    expect(await getAsset(a.businessId, made.id, TODAY)).toEqual(made);
    expect(await getAsset(a.businessId, "nope", TODAY)).toBeNull();
    const b = actor({ email: "b@f.com" });
    await seatActors();
    expect(await getAsset(b.businessId, made.id, TODAY)).toBeNull();
    expect((await listAssets(a.businessId, TODAY, { kind: "incubator" })).map((x) => x.name)).toEqual(["Incubator"]);
  });

  it("opens the first page of 10,000 with its totals in under a second", async () => {
    const a = await owner();
    await seed(
      a.businessId,
      a.farmId,
      Array.from({ length: 10_000 }, () => ({})),
    );
    await AssetModel.syncIndexes();
    const started = performance.now();
    const page = await pageAssets(a.businessId, undefined, TODAY);
    expect(performance.now() - started).toBeLessThan(1000);
    expect(page).toMatchObject({ total: 10_000, page: 1, size: 50, totals: { inUse: 10_000 } });
    expect(page.rows).toHaveLength(50);
  }, 60_000);
});
