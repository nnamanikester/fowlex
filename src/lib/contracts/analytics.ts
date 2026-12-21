import "server-only";

import { contractDashboard } from "./dashboard";
import type { Fulfilment } from "./fulfilment";
import { type ContractStatus, RENEWAL_DAYS } from "./rules";
import type { ContractSort } from "./sorts";
import { type ContractFilters, contractsWhere, type ContractView, pageContracts } from "./service";
import { monthIn, type PeriodRange } from "@/lib/analytics/period";
import { addDays } from "@/lib/dates";
import { connectDb } from "@/lib/db";
import { daysBetween } from "@/lib/batches/rules";
import { HttpError } from "@/lib/auth/guard";
import { type PageAsk, type Paged, pagedOf, type SortAsk } from "@/lib/paging";

/** A contract with how it's being kept, as its own page works it out. */
export type ContractRow = ContractView & {
  fulfilment: Fulfilment | null;
  /** Either side falling short: the farm delivering less, or the customer ordering less or paying late. */
  atRisk: boolean;
  /** Days until it ends (running contracts), negative once it has. */
  endsIn: number;
};

export type ContractAnalytics = {
  active: number;
  /** Across running contracts, up to today. */
  promisedToDate: number;
  deliveredToDate: number;
  /** Delivered against promised, across running contracts; null with nothing promised yet. */
  rate: number | null;
  atRisk: ContractRow[];
  /** Running contracts ending within 60 days, soonest first. */
  renewals: ContractRow[];
  /** Contracts running now or in the period (and the one before), with what each delivered. */
  valued: ContractRow[];
  /** Birds promised and delivered under contracts each month of the period. */
  months: { month: string; promised: number; delivered: number }[];
  /** Birds delivered under contracts in the period, and the one before. */
  delivered: number;
  previousDelivered: number;
};

type Board = Awaited<ReturnType<typeof contractDashboard>>;

const rowOf = (c: ContractView, board: Board | null, today: string): ContractRow => {
  const f = board?.fulfilment ?? null;
  return {
    ...c,
    fulfilment: f,
    atRisk: c.status === "active" && !!f && (f.farm.state === "behind" || f.customer.state === "behind"),
    endsIn: daysBetween(today, c.terminatedOn ?? c.endDate),
  };
};

/** Each contract's own dashboard: the same fulfilment its page shows, so the two always agree. */
const boardsOf = (businessId: string, contracts: ContractView[], today: string) =>
  Promise.all(contracts.map((c) => (c.status === "draft" ? null : contractDashboard(businessId, c.id, today))));

/** Running today: active and not past its end. */
const RUNNING = (today: string) => ({ status: "active", endDate: { $gte: today } });

/** The running contracts, as rows, at-risk ones marked. */
async function runningRows(businessId: string, today: string) {
  const running = await contractsWhere(businessId, RUNNING(today), today);
  const boards = await boardsOf(businessId, running, today);
  return running.map((c, i) => rowOf(c, boards[i], today));
}

/**
 * The contracts' summary: how the running ones are being kept, and what contracts delivered in the
 * period. Worked out from the contracts running now or during the period and the one before, never
 * every contract the business ever had.
 */
export async function contractAnalytics(
  businessId: string,
  period: PeriodRange,
  today: string,
): Promise<ContractAnalytics> {
  await connectDb();
  const since = period.previous.from;
  const contracts = await contractsWhere(
    businessId,
    {
      status: { $ne: "draft" },
      $or: [
        RUNNING(today),
        {
          startDate: { $lte: period.to },
          $or: [{ terminatedOn: { $gte: since } }, { terminatedOn: null, endDate: { $gte: since } }],
        },
      ],
    },
    today,
  );
  const boards = await boardsOf(businessId, contracts, today);
  const rows = contracts.map((c, i) => rowOf(c, boards[i], today));
  const running = rows.filter((r) => r.status === "active");
  const promisedToDate = running.reduce((n, r) => n + (r.fulfilment?.promisedToDate ?? 0), 0);
  const deliveredToDate = running.reduce((n, r) => n + (r.fulfilment?.deliveredToDate ?? 0), 0);

  // Deliveries by day, across these contracts' orders, for the months and the two periods.
  const orders = boards
    .flatMap((b) => b?.orders ?? [])
    .filter((o) => o.status === "delivered" || o.status === "invoiced");
  const deliveredIn = (from: string, to: string) =>
    orders.filter((o) => o.deliveryDate >= from && o.deliveryDate <= to).reduce((n, o) => n + o.birds, 0);
  return {
    active: running.length,
    promisedToDate,
    deliveredToDate,
    rate: promisedToDate ? Math.round((deliveredToDate / promisedToDate) * 1000) / 10 : null,
    atRisk: rows.filter((r) => r.atRisk),
    renewals: running.filter((r) => r.endsIn >= 0 && r.endsIn <= RENEWAL_DAYS).sort((a, b) => a.endsIn - b.endsIn),
    valued: rows.filter((r) => r.fulfilment),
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

export const HEALTHS = ["risk", "keeping", "ending"] as const;
export type ContractHealth = (typeof HEALTHS)[number];
export type ContractListFilters = Omit<ContractFilters, "customerId"> & { health?: ContractHealth };

const STATUSES: ContractStatus[] = ["active", "draft", "expired", "terminated"];

/** The contract list's filters from the page's address (`q`, `status`, `health`); the rest left out. */
/** The contract list's filters an API is asked for (`q`, `status`, `health`): 400 on one that can't be. */
export function askContractFilters(params: URLSearchParams): ContractListFilters {
  const status = params.get("status") || undefined;
  if (status && !STATUSES.includes(status as ContractStatus))
    throw new HttpError(400, "invalid", "Choose active, draft, expired or terminated.", "status");
  const health = params.get("health") || undefined;
  if (health && !HEALTHS.includes(health as ContractHealth))
    throw new HttpError(400, "invalid", "Choose risk, keeping or ending.", "health");
  return {
    q: (params.get("q") ?? "").trim(),
    status: status as ContractStatus | undefined,
    health: health as ContractHealth | undefined,
  };
}

export function readContractFilters(query: Record<string, string | string[] | undefined>): ContractListFilters {
  const one = (k: string) => (typeof query[k] === "string" ? (query[k] as string) : "");
  return {
    q: one("q").trim(),
    status: STATUSES.includes(one("status") as ContractStatus) ? (one("status") as ContractStatus) : undefined,
    health: HEALTHS.includes(one("health") as ContractHealth) ? (one("health") as ContractHealth) : undefined,
  };
}

/**
 * A page of the contract list, read from the database: those at risk first, then newest start
 * first, each with how it's being kept. Only the running contracts (to know which are at risk) and
 * the page's own are worked out.
 */
export async function contractList(
  businessId: string,
  {
    today,
    filters,
    ask,
    sort,
  }: {
    today: string;
    filters: ContractListFilters;
    ask: PageAsk;
    /** A column's order for the whole list; without one, those at risk first, then newest start. */
    sort?: SortAsk<ContractSort>;
  },
): Promise<Paged<ContractRow>> {
  await connectDb();
  const running = await runningRows(businessId, today);
  const atRisk = running.filter((r) => r.atRisk).map((r) => r.id);
  const extra =
    filters.health === "risk"
      ? { _id: { $in: atRisk } }
      : filters.health === "keeping"
        ? { ...RUNNING(today), _id: { $nin: atRisk } }
        : filters.health === "ending"
          ? { status: "active", endDate: { $gte: today, $lte: addDays(today, RENEWAL_DAYS) } }
          : undefined;
  const page = await pageContracts(businessId, { q: filters.q, status: filters.status }, ask, {
    today,
    first: atRisk,
    extra,
    sort,
  });
  const known = new Map(running.map((r) => [r.id, r]));
  const rest = page.rows.filter((c) => !known.has(c.id));
  const boards = await boardsOf(businessId, rest, today);
  const worked = new Map(rest.map((c, i) => [c.id, rowOf(c, boards[i], today)]));
  return pagedOf(
    page.rows.map((c) => known.get(c.id) ?? worked.get(c.id)!),
    page.total,
    ask,
  );
}
