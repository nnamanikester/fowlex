"use client";

import { bulkPot } from "@/lib/expenses/bulk";
import { lineTotal } from "@/lib/expenses/rules";
import type { ExpenseView } from "@/lib/expenses/service";
import type { ItemView } from "@/lib/inventory/items";
import { quantity } from "@/lib/inventory/rules";
import { formatNaira } from "@/lib/money";

/** What an expense bought, line by line, and its delivery. */
export function ExpenseLines({ expense, byId }: { expense: ExpenseView; byId: Map<string, ItemView> }) {
  return (
    <div className="rounded-xl border border-line">
      <ul className="divide-y divide-line text-sm">
        {expense.lines.map((l, i) => {
          const item = byId.get(l.itemId);
          return (
            <li key={i} className="num flex justify-between gap-3 px-4 py-2.5">
              <span className="text-fg">
                {item ? `${quantity(l.quantity, item.unit)} ${item.name}` : "An item no longer in stock"}
                <span className="block text-xs text-fg-muted">
                  {l.bulk
                    ? `shared from ${formatNaira(bulkPot(expense))}, about ${formatNaira(l.unitCostKobo)} each`
                    : `at ${formatNaira(l.unitCostKobo)} each`}
                </span>
              </span>
              <span className="font-semibold text-fg">{formatNaira(lineTotal(l))}</span>
            </li>
          );
        })}
        {expense.deliveryKobo > 0 && (
          <li className="num flex justify-between px-4 py-2.5">
            <span className="text-fg-muted">Delivery</span>
            <span className="text-fg">{formatNaira(expense.deliveryKobo)}</span>
          </li>
        )}
      </ul>
    </div>
  );
}
