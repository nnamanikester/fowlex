import { Types } from "mongoose";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { daysIn, periodEnd, settle, totals, validateAdjustment } from "./rules";
import {
  adjustLine,
  approveRun,
  attendanceLock,
  deleteRun,
  getRun,
  listRuns,
  payRun,
  payRunPreview,
  reopenRun,
  startablePeriods,
  startRun,
} from "./service";
import { createBatch } from "@/lib/batches/service";
import { markPaid } from "@/lib/expenses/service";
import { createHouse } from "@/lib/houses/service";
import { clearBankCache } from "@/lib/paystack/banks";
import * as payouts from "@/lib/payouts/service";
import { configureSimulator, resetSimulator } from "@/lib/paystack/simulator";
import { advanceBalances, createAdvance, getAdvance } from "@/lib/people/advances";
import { saveAttendance } from "@/lib/people/attendance";
import { createEmployee, setEmployeeStatus } from "@/lib/people/service";
import { BatchModel } from "@/models/batch";
import { ExpenseModel } from "@/models/expense";
import { PayrollRunModel } from "@/models/payroll-run";
import { actor, seatActors } from "@/test/actors";
import { oid, setupTestDb } from "@/test/db";
import { fundWallet } from "@/test/money";

setupTestDb();
beforeEach(() => {
  vi.stubEnv("PAYSTACK_SECRET_KEY", "");
  vi.stubEnv("PAYSTACK_SIMULATE", "1");
  clearBankCache();
  resetSimulator();
});
afterEach(() => vi.unstubAllEnvs());

const TODAY = "2026-11-27";
const gtb = { bankCode: "058", accountNumber: "0123456781" };
const refusal = (p: Promise<unknown>) =>
  p.then(
    () => null,
    (e: { status: number; code: string; field?: string }) => ({ status: e.status, code: e.code, field: e.field }),
  );

async function farm({ wallet = 1_000_000_000 } = {}) {
  const owner = actor({ email: "a@f.com" });
  await seatActors();
  if (wallet) await fundWallet(owner.businessId, wallet);
  const house = await createHouse(owner, { name: "House 1", capacity: 5000 });
  const { batch } = await createBatch(
    owner,
    {
      houseId: house.id,
      placedOn: "2026-10-01",
      breed: "Ross 308",
      delivered: 1000,
      pricePerChickKobo: 0,
      targetSellAgeDays: 42,
      targetWeightGrams: 2200,
    },
    { confirm: true },
    TODAY,
  );
  const add = (over: Record<string, unknown>) => createEmployee(owner, { startDate: "2026-01-05", ...over }, TODAY);
  const bola = await add({ name: "Bola", payType: "monthly", rateKobo: 6_000_000, bank: gtb });
  const kemi = await add({ name: "Kemi", payType: "monthly", rateKobo: 3_000_000, startDate: "2026-11-16" });
  const musa = await add({ name: "Musa", payType: "daily", rateKobo: 400_000, bank: gtb });
  const tunde = await add({
    name: "Tunde",
    payType: "per-batch",
    rateKobo: 15_000_000,
    batchIds: [batch.id],
    bank: gtb,
  });
  await add({ name: "Old hand", payType: "monthly", rateKobo: 1_000_000 }).then((e) =>
    setEmployeeStatus(owner, e.id, { status: "left", leftOn: "2026-10-20" }, TODAY),
  );
  for (const date of ["2026-11-02", "2026-11-03", "2026-11-04"])
    await saveAttendance(
      owner,
      { date, entries: [{ employeeId: musa.id, status: date === "2026-11-04" ? "half" : "present" }] },
      TODAY,
    );
  return { owner, batch, bola, kemi, musa, tunde };
}
const line = <L extends { name: string }>(run: { lines: L[] }, name: string) => run.lines.find((l) => l.name === name)!;

describe("working out a month's pay", () => {
  it("from salaries, attendance, closed batches and advances", async () => {
    const { owner, batch, bola } = await farm();
    await createAdvance(owner, { employeeId: bola.id, amountKobo: 3_000_000, months: 2 }, TODAY);
    const run = await startRun(owner, {}, TODAY);
    expect(run).toMatchObject({ number: "PAY-2026-11", period: "2026-11", status: "draft", payState: "draft" });
    expect(run.lines.map((l) => l.name)).toEqual(["Bola", "Kemi", "Musa", "Tunde"]);
    expect(line(run, "Bola")).toMatchObject({
      basis: "Monthly salary",
      grossKobo: 6_000_000,
      advanceKobo: 1_500_000,
      netKobo: 4_500_000,
      hasBank: true,
    });
    expect(line(run, "Kemi")).toMatchObject({
      basis: "Started 16 Nov: 15 of 30 days",
      grossKobo: 1_500_000,
      hasBank: false,
    });
    expect(line(run, "Musa")).toMatchObject({ units: 2.5, basis: "2½ days × ₦4,000.00", grossKobo: 1_000_000 });
    expect(line(run, "Tunde")).toMatchObject({ basis: "No batch closed this month", grossKobo: 0 });

    // Kept up to date while a draft: the batch closes, Musa works another day.
    await BatchModel.updateOne({ _id: batch.id, farmId: owner.farmId }, { status: "closed", closedOn: "2026-11-25" });
    await saveAttendance(
      owner,
      { date: "2026-11-05", entries: [{ employeeId: line(run, "Musa").employeeId, status: "present" }] },
      TODAY,
    );
    const now = (await getRun(owner.businessId, run.id))!;
    expect(line(now, "Tunde")).toMatchObject({
      basis: `${batch.code} closed`,
      grossKobo: 15_000_000,
      batchIds: [batch.id],
    });
    expect(line(now, "Musa").grossKobo).toBe(1_400_000);
    expect(now.totals).toMatchObject({ grossKobo: 23_900_000, advanceKobo: 1_500_000, netKobo: 22_400_000, people: 4 });
    expect(await listRuns(owner.businessId)).toMatchObject({ total: 1, rows: [{ id: run.id }] });
    expect(await getRun(owner.businessId, "nope")).toBeNull();
  });

  it("adds bonuses and deductions, and leaves someone out", async () => {
    const { owner, musa, kemi } = await farm();
    const run = await startRun(owner, { period: "2026-11" }, TODAY);
    let next = await adjustLine(
      owner,
      run.id,
      musa.id,
      { bonusKobo: 200_000, deductionKobo: 50_000, deductionNote: " Broken bucket " },
      run.version,
    );
    expect(line(next, "Musa")).toMatchObject({
      employeeId: musa.id,
      bonusKobo: 200_000,
      deductionKobo: 50_000,
      deductionNote: "Broken bucket",
      netKobo: 1_150_000,
    });
    next = await adjustLine(owner, run.id, kemi.id, { excluded: true }, next.version);
    expect(line(next, "Kemi").excluded).toBe(true);
    expect(next.totals.people).toBe(2);
    expect(await refusal(adjustLine(owner, run.id, musa.id, {}, 0))).toMatchObject({ code: "stale" });
    expect(await refusal(adjustLine(owner, run.id, musa.id, { deductionKobo: 100 }, next.version))).toMatchObject({
      field: "deductionNote",
    });
    expect(await refusal(adjustLine(owner, run.id, musa.id, { bonusKobo: -1 }, next.version))).toMatchObject({
      field: "bonusKobo",
    });
    expect(await refusal(adjustLine(owner, run.id, String(oid()), {}, next.version))).toMatchObject({ status: 404 });
    expect(await refusal(adjustLine(owner, String(oid()), musa.id, {}, 0))).toMatchObject({ status: 404 });
  });

  it("refuses a month to come, a month already started, and a bad month", async () => {
    const { owner } = await farm();
    expect(await refusal(startRun(owner, { period: "2026-12" }, TODAY))).toMatchObject({ field: "period" });
    expect(await refusal(startRun(owner, { period: "2026-13" }, TODAY))).toMatchObject({ field: "period" });
    await startRun(owner, { period: "2026-10" }, TODAY);
    expect(await refusal(startRun(owner, { period: "2026-10" }, TODAY))).toMatchObject({ code: "run_exists" });
  });
});

describe("approving and paying", () => {
  it("turns each person's pay into a labour expense, takes back advances, and locks the month", async () => {
    const { owner, bola, musa } = await farm();
    const advance = await createAdvance(owner, { employeeId: bola.id, amountKobo: 1_000_000 }, TODAY);
    const run = await startRun(owner, {}, TODAY);
    expect(await refusal(approveRun(owner, run.id, 9, TODAY))).toMatchObject({ code: "stale" });
    const approved = await approveRun(owner, run.id, run.version, "2026-12-02");
    expect(approved).toMatchObject({ status: "approved", payState: "to-pay" });
    expect(line(approved, "Tunde").expense).toBeNull();
    const bolaPay = await ExpenseModel.findOne({
      _id: line(approved, "Bola").expense!.id,
      farmId: owner.farmId,
    }).lean();
    expect(bolaPay).toMatchObject({
      category: "labour",
      description: "November 2026 pay: Bola",
      amountKobo: 5_000_000,
      method: "paystack",
      paymentStatus: "unpaid",
      date: "2026-11-30",
    });
    expect(bolaPay?.payeeBank).toMatchObject({ accountName: "CHIOMA EZE" });
    expect(
      (await ExpenseModel.findOne({ _id: line(approved, "Kemi").expense!.id, farmId: owner.farmId }).lean())?.method,
    ).toBe("later");
    expect(await getAdvance(owner.businessId, advance.id)).toMatchObject({ balanceKobo: 0 });

    // The month is done: attendance and advances for it can't change, and it can't be approved again.
    expect(await attendanceLock(owner.businessId, "2026-11-03")).toMatch(/November 2026's pay is approved/);
    expect(await attendanceLock(owner.businessId, "2026-12-03")).toBeNull();
    expect(await refusal(createAdvance(owner, { employeeId: bola.id, amountKobo: 100_000 }, TODAY))).toMatchObject({
      code: "pay_approved",
    });
    expect(await refusal(approveRun(owner, run.id, approved.version, TODAY))).toMatchObject({ code: "approved" });
    expect(await refusal(adjustLine(owner, run.id, musa.id, {}, approved.version))).toMatchObject({ code: "approved" });
    expect(await refusal(deleteRun(owner, run.id))).toMatchObject({ code: "approved" });
  });

  it("charges a per-batch payslip for one batch to that batch", async () => {
    const { owner, batch } = await farm();
    await BatchModel.updateOne({ _id: batch.id, farmId: owner.farmId }, { status: "closed", closedOn: "2026-11-20" });
    const run = await startRun(owner, {}, TODAY);
    const approved = await approveRun(owner, run.id, run.version, TODAY);
    expect(
      String(
        (await ExpenseModel.findOne({ _id: line(approved, "Tunde").expense!.id, farmId: owner.farmId }).lean())
          ?.batchId,
      ),
    ).toBe(batch.id);
  });

  it("pays everyone with a bank account through Paystack; the rest in cash", async () => {
    const { owner } = await farm();
    const run = await startRun(owner, {}, TODAY);
    expect(await refusal(payRun(owner, run.id))).toMatchObject({ code: "draft" });
    const approved = await approveRun(owner, run.id, run.version, TODAY);
    const { run: after, results } = await payRun(owner, run.id);
    expect(results).toEqual([
      { name: "Bola", status: "sent" },
      { name: "Musa", status: "sent" },
    ]);
    expect(line(after, "Bola").expense?.paymentStatus).toBe("paid");
    expect(after.payState).toBe("part-paid");
    expect(await refusal(reopenRun(owner, run.id))).toMatchObject({ code: "run_paid" });
    await markPaid(owner, line(approved, "Kemi").expense!.id, { method: "cash" }, TODAY);
    expect((await getRun(owner.businessId, run.id))!.payState).toBe("paid");
    expect((await payRun(owner, run.id)).results).toEqual([]);
  });

  it("reports transfers waiting for an OTP, and ones Paystack refuses", async () => {
    const { owner } = await farm();
    const run = await startRun(owner, {}, TODAY);
    await approveRun(owner, run.id, run.version, TODAY);
    configureSimulator({ otp: true });
    expect((await payRun(owner, run.id)).results.map((r) => r.status)).toEqual(["otp", "otp"]);
    const other = await startRun(owner, { period: "2026-10" }, TODAY);
    await approveRun(owner, other.id, other.version, TODAY);
    configureSimulator({ otp: false, balance: 0 });
    const { results } = await payRun(owner, other.id);
    expect(results[0]).toMatchObject({ name: "Bola", status: "failed", message: expect.any(String) });
  });

  it("shows everyone's pay and the charges on it before sending; a wallet that can't cover someone sends them nothing", async () => {
    const { owner } = await farm({ wallet: 0 });
    const run = await startRun(owner, {}, TODAY);
    expect(await refusal(payRunPreview(owner, run.id))).toMatchObject({ code: "draft" });
    const approved = await approveRun(owner, run.id, run.version, TODAY);
    const preview = await payRunPreview(owner, run.id);
    const pay = [line(approved, "Bola").netKobo, line(approved, "Musa").netKobo];
    expect(preview.people).toEqual([
      { name: "Bola", amountKobo: pay[0] },
      { name: "Musa", amountKobo: pay[1] },
    ]);
    // One transfer each, each with its own fee, added up.
    const fee = (n: number) => (n <= 500_000 ? 1_000 : n <= 5_000_000 ? 2_500 : 5_000);
    expect(preview.charges).toMatchObject({
      kind: "payout",
      amount: pay[0] + pay[1],
      paystackFee: fee(pay[0]) + fee(pay[1]),
      total: pay[0] + pay[1] + fee(pay[0]) + fee(pay[1]),
    });
    expect(preview).toMatchObject({ availableKobo: 0, enough: false });
    // Enough for Bola alone: Bola is paid, Musa is told why not, and nothing of Musa's leaves.
    await fundWallet(owner.businessId, pay[0] + fee(pay[0]));
    const { results } = await payRun(owner, run.id);
    expect(results[0]).toEqual({ name: "Bola", status: "sent" });
    expect(results[1]).toMatchObject({
      name: "Musa",
      status: "failed",
      message: expect.stringMatching(/enough in the wallet/),
    });
    expect((await payRunPreview(owner, run.id)).people.map((p) => p.name)).toEqual(["Musa"]);
  });

  it("reopens approved pay before anyone's paid, putting back advances and attendance", async () => {
    const { owner, bola } = await farm();
    await createAdvance(owner, { employeeId: bola.id, amountKobo: 1_000_000 }, TODAY);
    const run = await startRun(owner, {}, TODAY);
    const approved = await approveRun(owner, run.id, run.version, TODAY);
    const reopened = await reopenRun(owner, run.id);
    expect(reopened).toMatchObject({ status: "draft", payState: "draft" });
    expect(line(reopened, "Bola").advanceKobo).toBe(1_000_000);
    expect(
      await ExpenseModel.findOne({ _id: line(approved, "Bola").expense!.id, farmId: owner.farmId }).lean(),
    ).toBeNull();
    expect(await advanceBalances(owner.businessId, [bola.id])).toEqual({ [bola.id]: 1_000_000 });
    expect(await attendanceLock(owner.businessId, "2026-11-03")).toBeNull();
    expect(await refusal(reopenRun(owner, run.id))).toMatchObject({ code: "draft" });
    await deleteRun(owner, run.id);
    expect(await listRuns(owner.businessId)).toMatchObject({ total: 0, rows: [] });
  });

  it("pays a share for a month someone left part-way; skips who's left out; reports a transfer that throws", async () => {
    const { owner, bola, kemi } = await farm();
    await setEmployeeStatus(owner, bola.id, { status: "left", leftOn: "2026-11-10" }, TODAY);
    await createAdvance(owner, { employeeId: kemi.id, amountKobo: 100_000 }, TODAY);
    const run = await startRun(owner, {}, TODAY);
    expect(line(run, "Bola")).toMatchObject({ basis: "Left 10 Nov: 10 of 30 days", grossKobo: 2_000_000 });
    const out = await adjustLine(owner, run.id, kemi.id, { excluded: true }, run.version);
    const approved = await approveRun(owner, run.id, out.version, TODAY);
    expect(line(approved, "Kemi").expense).toBeNull();
    expect(await advanceBalances(owner.businessId, [kemi.id])).toEqual({ [kemi.id]: 100_000 });
    vi.spyOn(payouts, "payExpense").mockRejectedValueOnce(new Error("Paystack is busy."));
    expect((await payRun(owner, run.id)).results[0]).toEqual({
      name: "Bola",
      status: "failed",
      message: "Paystack is busy.",
    });
    expect(await refusal(reopenRun(owner, "nope"))).toMatchObject({ status: 404 });
  });

  it("pages the runs newest month first, and says which months can be started", async () => {
    const owner = actor({ email: "a@f.com" });
    await seatActors();
    expect(await startablePeriods(owner.businessId, TODAY)).toEqual(["2026-11", "2026-10"]);
    await createEmployee(owner, { name: "Musa", payType: "daily", rateKobo: 400_000 }, TODAY);
    const sept = await startRun(owner, { period: "2026-09" }, TODAY);
    expect(await startablePeriods(owner.businessId, TODAY)).toEqual(["2026-11", "2026-10"]);
    const oct = await startRun(owner, { period: "2026-10" }, TODAY);
    expect(await startablePeriods(owner.businessId, TODAY)).toEqual(["2026-11"]);
    const nov = await startRun(owner, { period: "2026-11" }, TODAY);
    expect(await startablePeriods(owner.businessId, TODAY)).toEqual([]);
    // January's pay is due in a new year; December was never started but nothing later was either.
    expect(await startablePeriods(owner.businessId, "2027-01-05")).toEqual(["2027-01", "2026-12"]);
    await PayrollRunModel.collection.deleteOne({ _id: new Types.ObjectId(oct.id) });
    // Last month was skipped and this month's started: last month isn't offered.
    expect(await startablePeriods(owner.businessId, TODAY)).toEqual([]);
    expect(await listRuns(owner.businessId, { page: 1, size: 1 })).toMatchObject({
      total: 2,
      page: 1,
      size: 1,
      rows: [{ id: nov.id, period: "2026-11" }],
    });
    expect(await listRuns(owner.businessId, { page: 2, size: 1 })).toMatchObject({ rows: [{ id: sept.id }] });
  });

  it("opens the first page of 10,000 runs in under a second", async () => {
    const owner = actor({ email: "a@f.com" });
    await seatActors();
    await PayrollRunModel.collection.insertMany(
      Array.from({ length: 10_000 }, (_, i) => {
        const period = `${String(1000 + Math.floor(i / 12))}-${String((i % 12) + 1).padStart(2, "0")}`;
        return {
          businessId: new Types.ObjectId(owner.businessId),
          number: `PAY-${period}`,
          period,
          status: "approved",
          adjustments: [],
          lines: [],
          deletedAt: null,
        };
      }),
    );
    await PayrollRunModel.syncIndexes();
    const started = performance.now();
    const page = await listRuns(owner.businessId);
    expect(performance.now() - started).toBeLessThan(1000);
    expect(page).toMatchObject({ total: 10_000, size: 50 });
    expect(page.rows).toHaveLength(50);
  }, 60_000);

  it("has nothing to approve with no pay", async () => {
    const owner = actor({ email: "a@f.com" });
    await seatActors();
    await createEmployee(owner, { name: "Musa", payType: "daily", rateKobo: 400_000 }, TODAY);
    const run = await startRun(owner, {}, TODAY);
    expect(await refusal(approveRun(owner, run.id, run.version, TODAY))).toMatchObject({ code: "nothing_to_pay" });
  });
});

describe("pay rules", () => {
  it("never takes pay below nothing, and adds up only who's paid", () => {
    const none = { bonusKobo: 0, deductionKobo: 0, deductionNote: "", excluded: false };
    expect(
      settle(500_000, none, [
        { advanceId: "a", amountKobo: 300_000 },
        { advanceId: "b", amountKobo: 300_000 },
      ]),
    ).toEqual({
      advances: [
        { advanceId: "a", amountKobo: 300_000 },
        { advanceId: "b", amountKobo: 200_000 },
      ],
      advanceKobo: 500_000,
      netKobo: 0,
    });
    expect(settle(100_000, { ...none, deductionKobo: 200_000 }, []).netKobo).toBe(0);
    const l = { grossKobo: 10, bonusKobo: 1, deductionKobo: 2, advanceKobo: 3, netKobo: 6 };
    expect(
      totals([
        { ...l, excluded: false },
        { ...l, excluded: true },
      ]),
    ).toEqual({ grossKobo: 10, bonusKobo: 1, deductionKobo: 2, advanceKobo: 3, netKobo: 6, people: 1 });
    expect(validateAdjustment({})).toMatchObject({
      bonusKobo: expect.any(String),
      deductionNote: expect.any(String),
      excluded: expect.any(String),
    });
    expect([daysIn("2026-02"), daysIn("2028-02"), periodEnd("2026-11")]).toEqual([28, 29, "2026-11-30"]);
  });
});
