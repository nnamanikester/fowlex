"use client";

import { Field } from "@/components/auth";
import { Input } from "@/components/ui/input";
import { MoneyInput } from "@/components/ui/money-input";
import { type CategoryView, SYSTEM_CATEGORIES } from "@/lib/expenses/categories";
import { cn } from "@/lib/utils";

/** Any other cost: what for, how much, and a word on it. */
export function OtherExpenseFields({
  categories,
  category,
  setCategory,
  amountKobo,
  setAmountKobo,
  description,
  setDescription,
  error,
}: {
  categories: CategoryView[];
  category: string;
  setCategory: (v: string) => void;
  amountKobo: number | null;
  setAmountKobo: (v: number | null) => void;
  description: string;
  setDescription: (v: string) => void;
  error: (field: string) => string | undefined;
}) {
  return (
    <>
      <fieldset className="min-w-0">
        <legend className="mb-2 text-sm font-semibold text-fg">What for</legend>
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="What for">
          {categories
            .filter((c) => !c.archived && !SYSTEM_CATEGORIES.includes(c.key))
            .map(({ key: c, name }) => (
              <button
                key={c}
                type="button"
                role="radio"
                aria-checked={category === c}
                onClick={() => setCategory(c)}
                className={cn(
                  "focus-ring rounded-full border px-3 py-1.5 text-sm font-medium",
                  category === c
                    ? "border-brand bg-brand-subtle text-brand-fg"
                    : "border-line bg-surface text-fg-muted",
                )}
              >
                {name}
              </button>
            ))}
        </div>
      </fieldset>
      <div className="grid grid-cols-2 gap-3">
        <Field id="amountKobo" label="Amount" error={error("amountKobo")}>
          {(a11y) => <MoneyInput {...a11y} value={amountKobo} onChange={setAmountKobo} placeholder="15,000.00" />}
        </Field>
        <Field id="description" label="For" error={error("description")}>
          {(a11y) => (
            <Input
              {...a11y}
              value={description}
              maxLength={200}
              placeholder="Feed from Ibadan"
              onChange={(e) => setDescription(e.target.value)}
            />
          )}
        </Field>
      </div>
    </>
  );
}
