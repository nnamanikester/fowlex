"use client";

import * as React from "react";

import { Field } from "@/components/auth";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/input";
import { ActionFeedback } from "@/components/ui/action-feedback";
import { Sheet } from "@/components/ui/sheet";
import { type AuthError } from "@/lib/auth/client";
import type { ExpenseView } from "@/lib/expenses/service";
import { formatNaira } from "@/lib/money";

/** Rejecting needs a reason, so the person who spent it can put it right. */
export function RejectSheet({
  expense,
  onClose,
  onReject,
  action,
}: {
  expense: ExpenseView;
  onClose: () => void;
  onReject: (reason: string) => Promise<unknown>;
  action: { failure: AuthError | null; slow: boolean; busy: boolean };
}) {
  const [reason, setReason] = React.useState("");
  const busy = action.busy;
  const [tried, setTried] = React.useState(false);
  return (
    <Sheet
      open
      onClose={() => !busy && onClose()}
      title={`Reject ${expense.number}?`}
      subtitle={formatNaira(expense.amountKobo)}
      footer={
        <div className="space-y-2">
          <ActionFeedback action={action} />
          <Button
            size="lg"
            variant="danger"
            fullWidth
            loading={busy}
            onClick={() => {
              setTried(true);
              if (reason.trim()) void onReject(reason);
            }}
          >
            Reject
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        <p className="text-sm text-fg-muted">
          It won&apos;t count or be owed{expense.lines.length ? ", and the stock it brought in comes off" : ""}.
        </p>
        <Field
          id="reason"
          label="Why"
          error={tried && !reason.trim() ? "Say why, so they can put it right." : undefined}
        >
          {(a11y) => (
            <Textarea
              {...a11y}
              rows={3}
              maxLength={300}
              placeholder="The price was ₦17,000 a bag, not ₦19,000."
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          )}
        </Field>
      </div>
    </Sheet>
  );
}
