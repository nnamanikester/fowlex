import { Types } from "mongoose";
import { afterEach, describe, expect, it, vi } from "vitest";

import { listRecurring, runRecurring, updateRecurring } from "./service";
import { GET as cron } from "@/app/api/cron/recurring/route";
import { createExpense, listExpenses } from "@/lib/expenses/service";
import { takeAllSnapshots } from "@/lib/forecast/snapshots";
import { currentBusiness } from "@/lib/tenancy/context";
import { everyBusiness } from "@/lib/tenancy/jobs";
import { ExpenseModel } from "@/models/expense";
import { SubscriptionModel } from "@/models/subscription";
import { RecurringExpenseModel } from "@/models/recurring-expense";
import { actor as signedIn, seatActors } from "@/test/actors";
import { setupTestDb } from "@/test/db";

setupTestDb();
afterEach(() => vi.unstubAllEnvs());

/** An owner on a farm of their own, signed in and seated for this test. */
async function owner() {
  const someone = signedIn({ email: "a@f.com" });
  await seatActors();
  return someone;
}
const refusal = (p: Promise<unknown>) =>
  p.then(
    () => null,
    (e: { status: number; code: string; field?: string }) => ({ status: e.status, code: e.code, field: e.field }),
  );
const rent = (date: string) => ({
  category: "rent",
  amountKobo: 15_000_000,
  description: "Pen rent",
  payeeName: "Landlord",
  method: "transfer",
  date,
  repeat: true,
});

describe("monthly repeats", () => {
  it("makes a rent recorded on 1 Dec again on 1 Jan, waiting for approval, and only once", async () => {
    const a = await owner();
    const { expense } = await createExpense(a, rent("2026-12-01"), {}, "2026-12-01");
    const {
      rows: [repeat],
    } = await listRecurring(a.businessId);
    expect(repeat).toMatchObject({
      description: "Pen rent",
      amountKobo: 15_000_000,
      dayOfMonth: 1,
      nextDue: "2027-01-01",
      active: true,
    });
    expect(await ExpenseModel.findOne({ _id: expense.id, farmId: a.farmId }).lean()).toMatchObject({
      period: "2026-12",
    });

    expect(await runRecurring("2026-12-31")).toBe(0);
    expect(await runRecurring("2027-01-01")).toBe(1);
    expect(await runRecurring("2027-01-01")).toBe(0);
    const january = (await listExpenses(a.businessId)).find((e) => e.date === "2027-01-01");
    expect(january).toMatchObject({
      description: "Pen rent",
      amountKobo: 15_000_000,
      payeeName: "Landlord",
      category: "rent",
      approval: "pending",
      paymentStatus: "unpaid",
      method: "later",
      number: "EXP-2027-0001",
    });
    expect((await listRecurring(a.businessId)).rows[0].nextDue).toBe("2027-02-01");
  });

  it("makes nothing for a business that only reads, and catches up once it's paid", async () => {
    const a = await owner();
    await createExpense(a, rent("2026-12-01"), {}, "2026-12-01");
    await SubscriptionModel.create({ businessId: a.businessId, planId: new Types.ObjectId(), status: "read_only" });
    // Reminders and reads still go to it; nothing is written.
    const reached: string[] = [];
    const job = async () => {
      reached.push(String(currentBusiness()));
      return 1;
    };
    await everyBusiness(job);
    expect(reached).toContain(a.businessId);
    reached.length = 0;
    await everyBusiness(job, { writes: true });
    expect(reached).not.toContain(a.businessId);
    expect(await runRecurring("2027-01-01")).toBe(0);
    expect(await ExpenseModel.countDocuments({ businessId: a.businessId, date: "2027-01-01" })).toBe(0);
    expect(await takeAllSnapshots("2027-01-01")).toBe(0);
    await SubscriptionModel.updateOne({ businessId: a.businessId }, { status: "active" });
    expect(await runRecurring("2027-01-01")).toBe(1);
  });

  it("catches up on months it missed, and never makes a month twice", async () => {
    const a = await owner();
    await createExpense(a, rent("2026-12-31"), {}, "2026-12-31");
    expect(await runRecurring("2027-04-02")).toBe(3);
    expect((await listExpenses(a.businessId)).map((e) => e.date).sort()).toEqual([
      "2026-12-31",
      "2027-01-31",
      "2027-02-28",
      "2027-03-31",
    ]);
    // Another server ran the same job a moment earlier: the month is already there.
    await RecurringExpenseModel.updateMany({ farmId: a.farmId }, { nextDue: "2027-03-31" });
    expect(await runRecurring("2027-04-02")).toBe(0);
  });

  it("changes amount and day, stops and restarts, and refuses nonsense", async () => {
    const a = await owner();
    await createExpense(a, rent("2026-12-01"), {}, "2026-12-01");
    const {
      rows: [r],
    } = await listRecurring(a.businessId);
    expect(await updateRecurring(a, r.id, { amountKobo: 16_000_000 }, "2026-12-10")).toMatchObject({
      amountKobo: 16_000_000,
      nextDue: "2027-01-01",
    });
    // A new day: this month's is already made, so from next month.
    expect(await updateRecurring(a, r.id, { dayOfMonth: 28 }, "2026-12-10")).toMatchObject({
      dayOfMonth: 28,
      nextDue: "2027-01-28",
    });
    const stopped = await updateRecurring(a, r.id, { active: false }, "2026-12-10");
    expect(stopped.active).toBe(false);
    expect(await runRecurring("2027-03-01")).toBe(0);
    // Back in March: March's is made (its day still ahead), not the months it was stopped for.
    expect(await updateRecurring(a, r.id, { active: true }, "2027-03-05")).toMatchObject({
      active: true,
      nextDue: "2027-03-28",
    });
    expect(await refusal(updateRecurring(a, r.id, { amountKobo: 0 }))).toMatchObject({ field: "amountKobo" });
    expect(await refusal(updateRecurring(a, r.id, { dayOfMonth: 32 }))).toMatchObject({ field: "dayOfMonth" });
    expect(await refusal(updateRecurring(a, "nope", {}))).toMatchObject({ status: 404 });
    expect(await refusal(updateRecurring(await owner(), r.id, {}))).toMatchObject({ status: 404 });
  });

  it("only repeats spending that isn't stock, and only when asked", async () => {
    const a = await owner();
    await createExpense(a, { ...rent("2026-12-01"), repeat: false }, {}, "2026-12-01");
    expect(await listRecurring(a.businessId)).toEqual({ rows: [], total: 0, page: 1, size: 50, monthlyKobo: 0 });
  });

  it("runs from Vercel's cron with the secret, and logs a business's error without stopping", async () => {
    const call = (auth?: string) =>
      cron(new Request("https://app.fowlex.com/api/cron/recurring", { headers: auth ? { authorization: auth } : {} }));
    vi.stubEnv("CRON_SECRET", "s3cret");
    expect((await call()).status).toBe(401);
    expect(await (await call("Bearer s3cret")).json()).toEqual({ made: 0 });
    const a = await owner();
    await createExpense(a, rent("2026-11-01"), {}, "2026-11-01");
    vi.spyOn(ExpenseModel, "create").mockRejectedValueOnce(new Error("disk full"));
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    // One business's failure is noted (in the run's JobRun when scheduled), and the rest carry on.
    expect(await runRecurring("2026-12-01")).toBe(0);
    expect(log).toHaveBeenCalledWith(
      expect.stringContaining("failed for business"),
      expect.objectContaining({ message: "disk full" }),
    );
  });
});

describe("the repeats list, a page at a time", () => {
  const seed = (
    businessId: string,
    farmId: string,
    n: number,
    over: (i: number) => Record<string, unknown> = () => ({}),
  ) =>
    RecurringExpenseModel.collection.insertMany(
      Array.from({ length: n }, (_, i) => ({
        businessId: new Types.ObjectId(businessId),
        farmId: new Types.ObjectId(farmId),
        category: "rent",
        description: `Repeat ${i}`,
        amountKobo: 100,
        supplierId: null,
        payeeName: "",
        dayOfMonth: 1,
        nextDue: `2027-${String((i % 12) + 1).padStart(2, "0")}-01`,
        active: true,
        lastMadeOn: null,
        deletedAt: null,
        createdBy: null,
        createdAt: new Date(),
        updatedAt: new Date(),
        ...over(i),
      })),
    );

  it("puts active ones first and soonest due first, and sums every active one a month", async () => {
    const a = await owner();
    await seed(a.businessId, a.farmId, 5, (i) => ({
      active: i !== 0,
      amountKobo: (i + 1) * 100,
      nextDue: `2027-0${5 - i}-01`,
    }));
    // Another business's never counts.
    const b = signedIn({ email: "b@f.com" });
    await seatActors();
    await seed(b.businessId, b.farmId, 3);
    const first = await listRecurring(a.businessId, { page: 1, size: 2 });
    expect(first).toMatchObject({ total: 5, page: 1, size: 2, monthlyKobo: 200 + 300 + 400 + 500 });
    expect(first.rows.map((r) => r.description)).toEqual(["Repeat 4", "Repeat 3"]);
    const last = await listRecurring(a.businessId, { page: 3, size: 2 });
    expect(last.rows.map((r) => [r.description, r.active])).toEqual([["Repeat 0", false]]);
  });

  it("opens the first page of 10,000 with the total in under a second", async () => {
    const a = await owner();
    await seed(a.businessId, a.farmId, 10_000);
    await RecurringExpenseModel.syncIndexes();
    const started = performance.now();
    const page = await listRecurring(a.businessId);
    expect(performance.now() - started).toBeLessThan(1000);
    expect(page).toMatchObject({ total: 10_000, page: 1, size: 50, monthlyKobo: 1_000_000 });
    expect(page.rows).toHaveLength(50);
  }, 60_000);
});
