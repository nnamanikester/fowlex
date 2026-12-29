"use client";

import { OnThisPhone, useWaiting } from "@/components/offline/on-this-phone";
import { formatNaira } from "@/lib/money";
import { expensesOnPhone } from "@/lib/expenses/on-phone";

/**
 * Money spent on this phone with no signal, waiting to send: listed above the rest, its number
 * (EXP-2026-0042) given by the server once it lands (docs/offline.md, "Spending").
 */
export function WaitingExpenses() {
  const waiting = expensesOnPhone(useWaiting("/api/expenses"));
  if (!waiting.length) return null;
  return (
    <ul aria-label="Spent on this phone" className="grid gap-2">
      {waiting.map((e) => (
        <li
          key={e.requestId}
          className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-warning-line bg-warning-subtle px-4 py-3 text-sm"
        >
          <span className="min-w-0 flex-1">
            <span className="block font-semibold text-fg">Expense (number when it sends)</span>
            <span className="block text-fg-muted">
              {e.label}
              {e.receipt ? ", with its receipt photo" : ""}
            </span>
          </span>
          {e.amountKobo !== null && <span className="num font-semibold text-fg">{formatNaira(e.amountKobo)}</span>}
          <OnThisPhone />
        </li>
      ))}
    </ul>
  );
}
