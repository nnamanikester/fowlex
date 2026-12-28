import type { Outgoing } from "@/lib/offline/outbox";

/** An expense waiting on this phone, as its list shows it: what it is, how much, and its photo. */
export type ExpenseOnPhone = { requestId: string; label: string; amountKobo: number | null; receipt: boolean };

const kobo = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);

/** The money spent on this phone, waiting to send (new expenses only, oldest first). */
export function expensesOnPhone(queued: Outgoing[]): ExpenseOnPhone[] {
  return queued
    .filter((q) => q.url === "/api/expenses" && (q.method ?? "POST") === "POST")
    .map((q) => {
      const lines = Array.isArray(q.body.lines) ? (q.body.lines as Record<string, unknown>[]) : [];
      const amount = lines.length
        ? lines.reduce((n, l) => n + kobo(l.totalKobo ?? kobo(l.quantity) * kobo(l.unitCostKobo)), 0) +
          kobo(q.body.deliveryKobo)
        : typeof q.body.amountKobo === "number"
          ? q.body.amountKobo
          : null;
      return {
        requestId: q.requestId,
        label: q.label,
        amountKobo: amount,
        receipt: !!q.files?.some((f) => f.field === "receipt") || !!q.body.receipt,
      };
    });
}
