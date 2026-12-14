import "server-only";

import { contractDashboard } from "./dashboard";
import type { Fulfilment } from "./fulfilment";
import { RENEWAL_DAYS } from "./rules";
import { listContracts, type ContractView } from "./service";
import { monthIn, type PeriodRange } from "@/lib/analytics/period";
import { connectDb } from "@/lib/db";
import { daysBetween } from "@/lib/batches/rules";

/** A contract with how it's being kept, as its own page works it out. */
export type ContractRow = ContractView & {
  fulfilment: Fulfilment | null;
  /** Either side falling short: the farm delivering less, or the customer ordering less or paying late. */
  atRisk: boolean;
  /** Days until it ends (running contracts), negative once it has. */
  endsIn: number;
};

export type ContractAnalytics = {
  rows: ContractRow[];
  active: number;
  /** Across running contracts, up to today. */
  promisedToDate: number;
  deliveredToDate: number;
  /** Delivered against promised, across running contracts; null with nothing promised yet. */
  rate: number | null;
  atRisk: ContractRow[];
  /** Running contracts ending within 60 days, soonest first. */
  renewals: ContractRow[];
  /** Birds promised and delivered under contracts each month of the period. */
  months: { month: string; promised: number; delivered: number }[];
  /** Birds delivered under contracts in the period, and the one before. */
  delivered: number;
  previousDelivered: number;
};

export async function contractAnalytics(
  businessId: string,
  period: PeriodRange,
  today: string,
): Promise<ContractAnalytics> {
  await connectDb();
  const contracts = await listContracts(businessId, { today });
  // Each contract's own dashboard: the same fulfilment its page shows, so the two always agree.
  const boards = await Promise.all(
    contracts.map((c) => (c.status === "draft" ? null : contractDashboard(businessId, c.id, today))),
  );
  const rows = contracts.map((c, i): ContractRow => {
    const f = boards[i]?.fulfilment ?? null;
    return {
      ...c,
      fulfilment: f,
      atRisk: c.status === "active" && !!f && (f.farm.state === "behind" || f.customer.state === "behind"),
      endsIn: daysBetween(today, c.terminatedOn ?? c.endDate),
    };
  });
  const running = rows.filter((r) => r.status === "active");
  const promisedToDate = running.reduce((n, r) => n + (r.fulfilment?.promisedToDate ?? 0), 0);
  const deliveredToDate = running.reduce((n, r) => n + (r.fulfilment?.deliveredToDate ?? 0), 0);

  // Deliveries by day, across every contract's orders, for the months and the two periods.
  const orders = boards
    .flatMap((b) => b?.orders ?? [])
    .filter((o) => o.status === "delivered" || o.status === "invoiced");
  const deliveredIn = (from: string, to: string) =>
    orders.filter((o) => o.deliveryDate >= from && o.deliveryDate <= to).reduce((n, o) => n + o.birds, 0);
  return {
    rows,
    active: running.length,
    promisedToDate,
    deliveredToDate,
    rate: promisedToDate ? Math.round((deliveredToDate / promisedToDate) * 1000) / 10 : null,
    atRisk: rows.filter((r) => r.atRisk),
    renewals: running.filter((r) => r.endsIn >= 0 && r.endsIn <= RENEWAL_DAYS).sort((a, b) => a.endsIn - b.endsIn),
    months: period.months.map((month) => ({
      month,
      promised: rows.reduce(
        (n, r) =>
          n +
          (r.fulfilment?.periods ?? [])
            .filter((p) => p.start.startsWith(month))
            .reduce((m, p) => m + (p.promised ?? 0), 0),
        0,
      ),
      delivered: deliveredIn(monthIn(period, month).from, monthIn(period, month).to),
    })),
    delivered: deliveredIn(period.from, period.to),
    previousDelivered: deliveredIn(period.previous.from, period.previous.to),
  };
}
