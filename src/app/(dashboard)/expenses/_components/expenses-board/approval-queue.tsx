"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { Panel } from "@/components/kit";
import { Button } from "@/components/ui/button";
import { type CategoryView, categoryName } from "@/lib/expenses/categories";
import type { ExpenseView } from "@/lib/expenses/service";
import { formatNaira } from "@/lib/money";
import { type AuthError } from "@/lib/auth/client";
import { expenseStep, stepOnPhone } from "@/lib/expenses/offline";
import { refreshWhenOnline } from "@/lib/offline/outbox";

/** Owners: what managers spent above the approval limit, approved in a tap or opened to reject. */
export function ApprovalQueue({
  expenses,
  categories,
  onReview,
}: {
  expenses: ExpenseView[];
  categories: CategoryView[];
  onReview: (e: ExpenseView) => void;
}) {
  const router = useRouter();
  const [busy, setBusy] = React.useState<string | null>(null);
  const approve = async (e: ExpenseView) => {
    setBusy(e.id);
    try {
      const sent = await expenseStep(e, "approve");
      toast.success(sent.queued ? stepOnPhone(e, "approve") : `${e.number} approved.`);
      refreshWhenOnline(router);
    } catch (error) {
      toast.error((error as AuthError).message);
    } finally {
      setBusy(null);
    }
  };
  return (
    <Panel
      title={`Waiting for your approval (${expenses.length})`}
      description="Above your approval limit: they don't count until you approve them."
      flush
    >
      <ul className="divide-y divide-line">
        {expenses.map((e) => (
          <li key={e.id} className="flex items-center gap-3 px-5 py-3">
            <button
              type="button"
              onClick={() => onReview(e)}
              className="focus-ring min-w-0 flex-1 rounded-md text-left"
            >
              <span className="block truncate font-semibold text-fg">
                {e.description || categoryName(categories, e.category)}
              </span>
              <span className="num block text-xs text-fg-muted">
                {e.number} · {formatNaira(e.amountKobo)}
              </span>
            </button>
            <Button
              size="sm"
              loading={busy === e.id}
              onClick={() => void approve(e)}
              aria-label={`Approve ${e.number}`}
            >
              Approve
            </Button>
          </li>
        ))}
      </ul>
    </Panel>
  );
}
