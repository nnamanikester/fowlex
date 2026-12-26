// Safe for the browser: no model or database imports here.
import { type CategoryView, categoryName } from "./categories";
import type { PeriodRange } from "@/lib/analytics/period";

type Expense = {
  id: string;
  number: string;
  date: string;
  category: string;
  description: string;
  amountKobo: number;
  approval: string;
  paymentStatus: string;
  batchId: string | null;
};

export type ExpenseInsights = {
  /** Approved spending in the period, and the period before. */
  spentKobo: number;
  previousKobo: number;
  count: number;
  /** Each category's approved spending in the period, biggest first. */
  categories: { key: string; name: string; kobo: number }[];
  /** Spending each month by category: the five biggest, the rest together under `REST`. */
  months: ({ month: string } & Record<string, number>)[];
  series: { key: string; label: string }[];
  /** Spending charged to a batch, and shared across the farm (no batch), each month. */
  split: { month: string; batchKobo: number; sharedKobo: number }[];
  batchKobo: number;
  sharedKobo: number;
  /** The period's biggest expenses. */
  largest: Expense[];
  /** This month so far, and where it ends at this pace. */
  monthSoFarKobo: number;
  monthProjectedKobo: number;
  lastMonthKobo: number;
  /** Owed (unpaid, or a payout that failed), on its way, and waiting for an owner. */
  owedKobo: number;
  owedCount: number;
  sendingKobo: number;
  waitingKobo: number;
  waitingCount: number;
};

const sum = (xs: { amountKobo: number }[]) => xs.reduce((n, x) => n + x.amountKobo, 0);
const within = (d: string, from: string, to: string) => d >= from && d <= to;
const daysIn = (month: string) => {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
};

/**
 * The key "everything else" is charted under. Never a category's (those start with a letter), so it
 * can't collide with the built-in "other" category when that is one of the five biggest.
 */
export const REST = "_rest";

/**
 * What the farm spends, for the Expenses page: approved spending only (waiting and rejected don't
 * count, as in the profit and loss and the budgets), in the period and the one before.
 */
export function expenseInsights<E extends Expense>(
  expenses: E[],
  categories: Pick<CategoryView, "key" | "name">[],
  period: PeriodRange,
  today: string,
) {
  const counted = expenses.filter((e) => e.approval === "approved");
  const now = counted.filter((e) => within(e.date, period.from, period.to));
  const before = counted.filter((e) => within(e.date, period.previous.from, period.previous.to));

  const byCategory = new Map<string, number>();
  for (const e of now) byCategory.set(e.category, (byCategory.get(e.category) ?? 0) + e.amountKobo);
  const ranked = [...byCategory]
    .map(([key, kobo]) => ({ key, name: categoryName(categories, key), kobo }))
    .sort((a, b) => b.kobo - a.kobo || a.name.localeCompare(b.name));
  const top = ranked.slice(0, ranked.length > 6 ? 5 : 6);
  const others = ranked.length > top.length;

  const month = today.slice(0, 7);
  const thisMonth = counted.filter((e) => e.date.startsWith(month) && e.date <= today);
  const soFar = sum(thisMonth);
  const day = Number(today.slice(8, 10));
  const last = lastMonthOf(month);
  const owing = expenses.filter((e) => e.approval !== "rejected");
  const owed = owing.filter((e) => e.paymentStatus === "unpaid" || e.paymentStatus === "failed");
  const waiting = expenses.filter((e) => e.approval === "pending");
  const batch = now.filter((e) => e.batchId);

  return {
    spentKobo: sum(now),
    previousKobo: sum(before),
    count: now.length,
    categories: ranked,
    months: period.months.map((m) => {
      const row: { month: string } & Record<string, number> = { month: m } as never;
      const of = now.filter((e) => e.date.startsWith(m));
      for (const t of top) row[t.key] = sum(of.filter((e) => e.category === t.key));
      if (others) row[REST] = sum(of.filter((e) => !top.some((t) => t.key === e.category)));
      return row;
    }),
    series: [
      ...top.map((t) => ({ key: t.key, label: t.name })),
      ...(others ? [{ key: REST, label: "Everything else" }] : []),
    ],
    split: period.months.map((m) => {
      const of = now.filter((e) => e.date.startsWith(m));
      return {
        month: m,
        batchKobo: sum(of.filter((e) => e.batchId)),
        sharedKobo: sum(of.filter((e) => !e.batchId)),
      };
    }),
    batchKobo: sum(batch),
    sharedKobo: sum(now) - sum(batch),
    largest: [...now].sort((a, b) => b.amountKobo - a.amountKobo || b.date.localeCompare(a.date)).slice(0, 8),
    monthSoFarKobo: soFar,
    monthProjectedKobo: Math.round((soFar / day) * daysIn(month)),
    lastMonthKobo: sum(counted.filter((e) => e.date.startsWith(last))),
    owedKobo: sum(owed),
    owedCount: owed.length,
    sendingKobo: sum(owing.filter((e) => e.paymentStatus === "paying" || e.paymentStatus === "otp")),
    waitingKobo: sum(waiting),
    waitingCount: waiting.length,
  } satisfies ExpenseInsights & { largest: E[] };
}

/** `2026-11` → `2026-10`. */
function lastMonthOf(month: string) {
  const [y, m] = month.split("-").map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
}
