/**
 * What deals forgo now, decided in one place for the Deals desk's strip (src/lib/billing/deal-desk.ts)
 * and its table's total (client-safe): only a deal in force counts. A scheduled one says what it will
 * forgo from its start, and an ended one forgoes nothing more.
 */
export type DealState = "active" | "scheduled" | "ended";

/** Whether a deal's revenue forgone a month counts now. */
export const countsNow = (d: { state: DealState }) => d.state === "active";

/** What the deals that count now forgo a month, together. */
export const forgoneNow = (deals: { state: DealState; forgoneMonthlyKobo: number }[]) =>
  deals.reduce((n, d) => n + (countsNow(d) ? d.forgoneMonthlyKobo : 0), 0);
