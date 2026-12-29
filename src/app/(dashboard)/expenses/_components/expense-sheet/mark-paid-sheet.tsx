"use client";

import * as React from "react";

import { Field, FormAlert } from "@/components/auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Segmented } from "@/components/ui/segmented";
import { Sheet } from "@/components/ui/sheet";
import { type AuthError } from "@/lib/auth/client";
import { expenseStep } from "@/lib/expenses/offline";
import type { ExpenseView } from "@/lib/expenses/service";
import { formatNaira } from "@/lib/money";

export function MarkPaidSheet({
  expense,
  onClose,
  onSaved,
}: {
  expense: ExpenseView;
  onClose: () => void;
  /** The expense as saved, or null when it was kept on the phone to send later. */
  onSaved: (expense: ExpenseView | null) => void;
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
              // With no signal it's kept on the phone and handed back as nothing to show yet.
              const sent = await expenseStep(expense, "paid", { method, paidOn });
              onSaved(sent.queued ? null : sent.result);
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
