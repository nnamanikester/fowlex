"use client";

import * as React from "react";

import { Field, FormAlert } from "@/components/auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Segmented } from "@/components/ui/segmented";
import { Sheet } from "@/components/ui/sheet";
import { type AuthError, apiRequest } from "@/lib/auth/client";
import type { ExpenseView } from "@/lib/expenses/service";
import { formatNaira } from "@/lib/money";

export function MarkPaidSheet({
  expense,
  onClose,
  onSaved,
}: {
  expense: ExpenseView;
  onClose: () => void;
  onSaved: (expense: ExpenseView) => void;
}) {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Lagos" }).format(new Date());
  const [method, setMethod] = React.useState<"cash" | "transfer" | "pos">("cash");
  const [paidOn, setPaidOn] = React.useState(today);
  const [busy, setBusy] = React.useState(false);
  const [problem, setProblem] = React.useState<AuthError | null>(null);
  return (
    <Sheet
      open
      onClose={() => !busy && onClose()}
      title="Paid outside Fowlex"
      subtitle={`${expense.number} · ${formatNaira(expense.amountKobo)}`}
      footer={
        <Button
          size="lg"
          fullWidth
          loading={busy}
          onClick={async () => {
            setBusy(true);
            setProblem(null);
            try {
              onSaved(await apiRequest<ExpenseView>(`/api/expenses/${expense.id}/paid`, "POST", { method, paidOn }));
            } catch (e) {
              setProblem(e as AuthError);
            } finally {
              setBusy(false);
            }
          }}
        >
          Mark as paid
        </Button>
      }
    >
      <div className="space-y-5">
        {problem && <FormAlert title={problem.message} />}
        <Segmented
          label="Paid by"
          className="w-full"
          value={method}
          onChange={setMethod}
          options={[
            { value: "cash", label: "Cash" },
            { value: "transfer", label: "Transfer" },
            { value: "pos", label: "POS" },
          ]}
        />
        <Field id="paidOn" label="Paid on">
          {(a11y) => (
            <Input
              {...a11y}
              type="date"
              value={paidOn}
              min={expense.date}
              max={today}
              onChange={(e) => setPaidOn(e.target.value)}
            />
          )}
        </Field>
      </div>
    </Sheet>
  );
}
