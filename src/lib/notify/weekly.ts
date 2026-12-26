import "server-only";

import { batchAlerts } from "@/lib/batches/alerts";
import { listBatches, type BatchView } from "@/lib/batches/service";
import { periodRange } from "@/lib/analytics/period";
import { addDays, today as lagosToday } from "@/lib/dates";
import { connectDb } from "@/lib/db";
import { sendTemplate } from "@/lib/emails/send";
import { weeklySummary } from "@/lib/emails/templates";
import { farmOptions } from "@/lib/farms/options";
import { inventoryAnalytics } from "@/lib/inventory/analytics";
import { listItems } from "@/lib/inventory/items";
import { invoiceAnalytics } from "@/lib/invoices/analytics";
import { comingSales } from "@/lib/sales/analytics";
import { orderSums } from "@/lib/sales/service";
import { currentBusiness } from "@/lib/tenancy/context";
import { everyBusiness } from "@/lib/tenancy/jobs";
import { AccountModel } from "@/models/account";
import { DailyLogModel } from "@/models/daily-log";
import { ExpenseModel } from "@/models/expense";
import { PaymentModel } from "@/models/payment";
import { ReminderSentModel } from "@/models/reminder-sent";
import { wantsWeekly } from "./send";
import { UserModel } from "@/models/user";

export type Days = { from: string; to: string };

/** The week before `today` (a Monday): Monday to Sunday, and the week before that. */
export function lastWeek(today: string): Days & { before: Days } {
  return {
    from: addDays(today, -7),
    to: addDays(today, -1),
    before: { from: addDays(today, -14), to: addDays(today, -8) },
  };
}

/** Every day from `from` to `to`, both included. */
function daysOf({ from, to }: Days) {
  const out: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
}

export type WeekReport = {
  week: Days;
  /** Each house with birds in the week: the days its log covers, of the days it had birds. */
  houses: { house: string; logged: number; days: number }[];
  birds: number;
  deaths: { week: number; before: number };
  feedKg: { week: number; before: number };
  sales: { kobo: number; birds: number; beforeKobo: number };
  moneyIn: number;
  moneyOut: number;
  owed: { kobo: number; overdue: number; overdueKobo: number };
  /** What's coming this week, in a line each. */
  coming: string[];
};

/** A batch with birds on some day of the week, and the days of it that it had them. */
const daysWithBirds = (b: BatchView, week: Days) => {
  if (b.phase === "planned" || b.placedOn > week.to || (b.closedOn && b.closedOn < week.from)) return [];
  const from = b.placedOn > week.from ? b.placedOn : week.from;
  const to = b.closedOn && b.closedOn < week.to ? b.closedOn : week.to;
  return daysOf({ from, to });
};

/** The farms' week (the business's money with it), as the weekly email tells it. */
export async function weekReport(businessId: string, farmIds: string[], today: string): Promise<WeekReport> {
  await connectDb();
  const { before, ...week } = lastWeek(today);
  const batchLists = await Promise.all(farmIds.map((f) => listBatches(f, today)));
  const batches = batchLists.flat();
  const inWeek = batches.map((b) => ({ b, days: daysWithBirds(b, week) })).filter((x) => x.days.length);

  const logs = batches.length
    ? await DailyLogModel.find(
        {
          farmId: { $in: farmIds },
          batchId: { $in: batches.map((b) => b.id) },
          deletedAt: null,
          date: { $gte: addDays(before.from, -31), $lte: week.to },
        },
        { batchId: 1, date: 1, endDate: 1, deaths: 1, feedKg: 1 },
      ).lean()
    : [];
  const covered = new Map<string, Set<string>>();
  for (const l of logs) {
    const days = covered.get(String(l.batchId)) ?? new Set<string>();
    for (const d of daysOf({ from: l.date, to: l.endDate ?? l.date })) days.add(d);
    covered.set(String(l.batchId), days);
  }
  const sum = (range: Days, key: "deaths" | "feedKg") =>
    logs.filter((l) => l.date >= range.from && l.date <= range.to).reduce((n, l) => n + (l[key] ?? 0), 0);

  // A house twice in the week (one batch out, the next in) is named with each batch's code.
  const names = inWeek.map(({ b }) => b.houseName);
  const houses = inWeek
    .map(({ b, days }) => ({
      house: names.filter((n) => n === b.houseName).length > 1 ? `${b.houseName} (${b.code})` : b.houseName,
      logged: days.filter((d) => covered.get(b.id)?.has(d)).length,
      days: days.length,
    }))
    .sort((a, b) => a.house.localeCompare(b.house, "en", { numeric: true }));

  const scope = { businessId, farmId: farmIds.length === 1 ? farmIds[0] : null };
  const [sold, soldBefore, invoices, paid, spent, coming, stock, items] = await Promise.all([
    orderSums(businessId, { period: week }),
    orderSums(businessId, { period: before }),
    invoiceAnalytics(businessId, periodRange("month", today), today),
    PaymentModel.find(
      { businessId, deletedAt: null, date: { $gte: week.from, $lte: week.to } },
      { amountKobo: 1 },
    ).lean(),
    ExpenseModel.find(
      { businessId, deletedAt: null, paymentStatus: "paid", paidOn: { $gte: week.from, $lte: week.to } },
      { amountKobo: 1 },
    ).lean(),
    comingSales(scope, today),
    Promise.all(farmIds.map((f) => inventoryAnalytics(f, periodRange("month", today), today))),
    Promise.all(farmIds.map((f) => listItems(f))),
  ]);
  const alerts = (await Promise.all(farmIds.map((f, i) => batchAlerts(f, batchLists[i], today)))).flat();

  const ahead: string[] = [];
  for (const a of alerts.filter((x) => x.kind === "vaccine-overdue" || x.kind === "vaccine-due").slice(0, 3))
    ahead.push(`${a.subject} for ${a.code}${a.kind === "vaccine-overdue" ? ", overdue" : ""}`);
  for (const s of coming.filter((c) => c.daysLeft <= 7))
    ahead.push(
      `${s.code} ready to sell ${s.daysLeft <= 0 ? "now" : `in ${s.daysLeft} ${s.daysLeft === 1 ? "day" : "days"}`}`,
    );
  // What's likely left: counted feed less what's been used since its count (Phase 14.4).
  const feedKg = stock.reduce((n, s) => n + s.leftKg, 0);
  const dailyKg = stock.reduce((n, s) => n + s.dailyKg, 0);
  const feedDays = dailyKg > 0 ? Math.floor(feedKg / dailyKg) : null;
  if (feedDays !== null && feedDays < 14)
    ahead.push(`Feed for about ${feedDays} ${feedDays === 1 ? "day" : "days"}: time to buy`);
  const low = items.flat().filter((i) => i.low && i.category !== "feed");
  if (low.length)
    ahead.push(
      `Running low: ${low
        .slice(0, 3)
        .map((i) => i.name)
        .join(", ")}${low.length > 3 ? ` and ${low.length - 3} more` : ""}`,
    );

  return {
    week,
    houses,
    birds: batches.filter((b) => b.phase === "active" || b.phase === "selling").reduce((n, b) => n + b.liveBirds, 0),
    deaths: { week: sum(week, "deaths"), before: sum(before, "deaths") },
    feedKg: { week: Math.round(sum(week, "feedKg")), before: Math.round(sum(before, "feedKg")) },
    sales: { kobo: sold.totalKobo, birds: sold.birds, beforeKobo: soldBefore.totalKobo },
    moneyIn: paid.reduce((n, p) => n + p.amountKobo, 0),
    moneyOut: spent.reduce((n, e) => n + e.amountKobo, 0),
    owed: { kobo: invoices.owedKobo, overdue: invoices.overdue, overdueKobo: invoices.overdueKobo },
    coming: ahead,
  };
}

/**
 * Mondays: each owner (and each manager who asked) gets last week on their farms by email, once:
 * each send is claimed first (`ReminderSent`, `weekly:<business>:<account>:<monday>`). A business
 * with no birds, sales or money in the week is left alone. Returns how many were sent.
 */
export async function sendWeeklySummaries(origin: string, today = lagosToday()) {
  return everyBusiness(
    async () => {
      await connectDb();
      const businessId = currentBusiness()!;
      const people = await UserModel.find(
        { businessId, status: "active", role: { $in: ["owner", "manager"] }, accountId: { $exists: true } },
        { accountId: 1, role: 1, allFarms: 1, farmIds: 1, email: 1, name: 1 },
      ).lean();
      if (!people.length) return 0;
      const accounts = new Map(
        (await AccountModel.find({ _id: { $in: people.map((p) => p.accountId) } }, { notify: 1, email: 1 }).lean()).map(
          (a) => [String(a._id), a],
        ),
      );
      const open = (await farmOptions(businessId)).map((f) => f.id);
      const reports = new Map<string, WeekReport>();
      let sent = 0;
      for (const person of people) {
        const account = accounts.get(String(person.accountId));
        if (!account || !wantsWeekly(account.notify?.weekly, person.role)) continue;
        const farms = person.allFarms ? open : open.filter((f) => person.farmIds.some((id) => String(id) === f));
        if (!farms.length) continue;
        const key = farms.join(",");
        if (!reports.has(key)) reports.set(key, await weekReport(businessId, farms, today));
        const report = reports.get(key)!;
        if (!report.houses.length && !report.sales.kobo && !report.moneyIn && !report.moneyOut) continue;
        try {
          await ReminderSentModel.create({
            _id: `weekly:${businessId}:${person.accountId}:${report.week.from}`,
            sentAt: new Date(),
          });
        } catch (error) {
          if ((error as { code?: number }).code === 11000) continue;
          throw error;
        }
        await sendTemplate(businessId, account.email, weeklySummary({ name: person.name, origin, ...report }), {
          origin,
        }).then(
          () => sent++,
          (error) => console.error("[weekly email]", businessId, error),
        );
      }
      return sent;
    },
    { writes: false },
  );
}
