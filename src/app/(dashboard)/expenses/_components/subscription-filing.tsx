"use client";

import * as React from "react";

import { FormAlert } from "@/components/auth";
import { Button } from "@/components/ui/button";
import { inputClasses } from "@/components/ui/input";
import { apiRequest, asProblem } from "@/lib/auth/client";
import type { CategoryView } from "@/lib/expenses/categories";
import type { ExpenseView } from "@/lib/expenses/service";
import type { FarmOption } from "@/lib/farms/view";
import { cn } from "@/lib/utils";

/**
 * What the business paid Fowlex, filed as the owner likes: its category, and the farm it's charged
 * to or shared across them all. It stays linked to the payment and its receipt.
 */
export function SubscriptionFiling({
  expense,
  categories,
  farms,
  onSaved,
}: {
  expense: ExpenseView;
  categories: CategoryView[];
  farms: FarmOption[];
  onSaved: (saved: ExpenseView) => void;
}) {
  const [category, setCategory] = React.useState(expense.category);
  const [farmId, setFarmId] = React.useState(expense.farmId ?? "");
  const [busy, setBusy] = React.useState(false);
  const [problem, setProblem] = React.useState<string | null>(null);
  const changed = category !== expense.category || farmId !== (expense.farmId ?? "");
  const open = categories.filter((c) => !c.archived || c.key === expense.category);
  return (
    <section aria-label="File this payment to Fowlex" className="space-y-3 rounded-xl border border-line p-3">
      <p className="text-sm text-fg-muted">
        Your Fowlex subscription, with its receipt. File it where it belongs; it stays linked to the payment.
      </p>
      {problem && <FormAlert title={problem} />}
      <label className="block text-sm font-semibold text-fg">
        Category
        <select className={cn(inputClasses, "mt-1")} value={category} onChange={(e) => setCategory(e.target.value)}>
          {open.map((c) => (
            <option key={c.key} value={c.key}>
              {c.name}
            </option>
          ))}
        </select>
      </label>
      {farms.length > 1 && (
        <label className="block text-sm font-semibold text-fg">
          Charged to
          <select className={cn(inputClasses, "mt-1")} value={farmId} onChange={(e) => setFarmId(e.target.value)}>
            <option value="">All farms (shared)</option>
            {farms.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <Button
        changes
        variant="secondary"
        fullWidth
        disabled={!changed}
        loading={busy}
        onClick={async () => {
          setBusy(true);
          setProblem(null);
          try {
            onSaved(
              await apiRequest<ExpenseView>(`/api/expenses/${expense.id}`, "PATCH", {
                category,
                farmId: farmId || null,
                version: expense.version,
              }),
            );
          } catch (error) {
            setProblem(asProblem(error).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        Save
      </Button>
    </section>
  );
}
