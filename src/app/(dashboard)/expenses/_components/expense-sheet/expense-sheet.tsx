"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { CircleCheck, FileText, Send, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { Field, FormAlert } from "@/components/auth";
import { ConfirmDialog } from "@/components/kit";
import { NeedsSignal } from "@/components/offline/needs-signal";
import { ServerPager } from "@/components/tables/server-pager";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/input";
import { ActionFeedback } from "@/components/ui/action-feedback";
import { Sheet } from "@/components/ui/sheet";
import { type AuthError, apiRequest, asProblem } from "@/lib/auth/client";
import { useAction } from "@/lib/use-action";
import { expenseStep, stepOnPhone } from "@/lib/expenses/offline";
import { PAY_METHOD_LABELS, PAYMENT_STATUS_LABELS } from "@/lib/expenses/rules";
import { type CategoryView, categoryName } from "@/lib/expenses/categories";
import type { ExpenseView } from "@/lib/expenses/service";
import type { ItemView } from "@/lib/inventory/items";
import { formatNaira } from "@/lib/money";
import type { Paged } from "@/lib/paging";
import type { PayoutView } from "@/lib/payouts/service";
import type { SupplierView } from "@/lib/suppliers/service";
import { useFarms, useFeature } from "@/lib/workspace";
import { SubscriptionFiling } from "../subscription-filing";

import { ExpenseLines } from "./expense-lines";
import { Fact } from "./fact";
import { PAYMENT_TONE, day, payoutsAt } from "./helpers";
import { MarkPaidSheet } from "./mark-paid-sheet";
import { PayStep } from "./pay-step";
import { RejectSheet } from "./reject-sheet";
import { TransferStatus } from "./transfer-status";

/**
 * One expense: what it was, who it's for, how it's paid, and its Paystack transfers. Owners pay
 * from here: a preview of who gets the money and the balance, then one confirmed tap. `startPay`
 * opens straight on that step (right after recording an expense to pay now).
 */
export function ExpenseSheet({
  expense,
  categories,
  suppliers,
  items,
  batches,
  canWrite,
  canPay,
  startPay = false,
  canApprove = false,
  onClose,
}: {
  canApprove?: boolean;
  expense: ExpenseView;
  categories: CategoryView[];
  suppliers: SupplierView[];
  items: ItemView[];
  batches: { id: string; code: string }[];
  canWrite: boolean;
  canPay: boolean;
  startPay?: boolean;
  onClose: () => void;
}) {
  const router = useRouter();
  const [current, setCurrent] = React.useState(expense);
  // The expense's transfers, a page at a time (newest first); the latest is page one's first.
  const [payouts, setPayouts] = React.useState<Paged<PayoutView> | null>(null);
  const [latest, setLatest] = React.useState<PayoutView | undefined>(undefined);
  const [payoutPage, setPayoutPage] = React.useState(1);
  const [paying, setPaying] = React.useState(startPay);
  const [marking, setMarking] = React.useState(false);
  const [deleting, setDeleting] = React.useState(false);
  const [rejecting, setRejecting] = React.useState(false);
  const [notes, setNotes] = React.useState(expense.notes);
  const farms = useFarms();
  const [historyProblem, setHistoryProblem] = React.useState<string | null>(null);
  const action = useAction();
  const supplier = suppliers.find((s) => s.id === current.supplierId);
  const byId = new Map(items.map((i) => [i.id, i]));
  const batch = batches.find((b) => b.id === current.batchId);

  // After a payment: the latest transfers and the expense as it now stands. If that can't load, the
  // payment still happened: say the screen may be behind rather than hiding it.
  const refresh = React.useCallback(async () => {
    try {
      const [list, fresh] = await Promise.all([
        apiRequest<Paged<PayoutView>>(payoutsAt(expense.id, 1), "GET"),
        apiRequest<ExpenseView>(`/api/expenses/${expense.id}`, "GET"),
      ]);
      setPayouts(list);
      setLatest(list.rows[0]);
      setPayoutPage(1);
      setHistoryProblem(null);
      setCurrent(fresh);
    } catch (e) {
      setHistoryProblem(asProblem(e).message);
    }
    router.refresh();
  }, [expense.id, router]);

  const [historyAttempt, setHistoryAttempt] = React.useState(0);
  React.useEffect(() => {
    let live = true;
    apiRequest<Paged<PayoutView>>(payoutsAt(expense.id, payoutPage), "GET").then(
      (list) => {
        if (!live) return;
        setPayouts(list);
        if (list.page === 1) setLatest(list.rows[0]);
        setHistoryProblem(null);
      },
      (e: AuthError) => live && setHistoryProblem(e.message),
    );
    return () => {
      live = false;
    };
  }, [expense.id, historyAttempt, payoutPage]);

  // Sending money through Paystack is online payments.
  const online = useFeature("online_payments");
  // Waiting for approval: it can be approved, rejected or paid in cash, but not sent through Paystack.
  const approved = current.approval === "approved";
  const owed =
    current.approval !== "rejected" && (current.paymentStatus === "unpaid" || current.paymentStatus === "failed");
  const decide = (path: "approve" | "reject", body?: Record<string, unknown>) =>
    action.run(() => expenseStep(current, path, body), {
      key: path,
      success: (sent) =>
        sent.queued
          ? stepOnPhone(current, path)
          : path === "approve"
            ? `${current.number} approved.`
            : `${current.number} rejected.`,
      onSuccess: (sent) => {
        setRejecting(false);
        // Kept on the phone: it shows as decided once it's sent.
        if (sent.queued) return onClose();
        setCurrent(sent.result);
        router.refresh();
      },
    });
  const earlier = (payouts?.rows ?? []).filter((p) => p.id !== latest?.id);

  return (
    <>
      <Sheet
        open
        onClose={onClose}
        title={current.description || categoryName(categories, current.category)}
        subtitle={`${current.number} · ${day(current.date)}`}
        footer={
          paying && canPay && owed ? undefined : (
            <div className="space-y-2">
              <ActionFeedback action={action} />
              {canApprove && current.approval === "pending" && (
                <div className="grid grid-cols-2 gap-2">
                  <Button
                    size="lg"
                    loading={action.isPending("approve")}
                    disabled={action.busy}
                    onClick={() => void decide("approve")}
                  >
                    <CircleCheck /> Approve
                  </Button>
                  <Button
                    changes
                    size="lg"
                    variant="secondary"
                    disabled={action.busy}
                    onClick={() => setRejecting(true)}
                  >
                    Reject
                  </Button>
                </div>
              )}
              {online && canPay && owed && approved && (supplier?.bank || current.payeeBank) && (
                // Real money can't wait on a phone: it stays owed, paid once back online.
                <NeedsSignal reason="It stays owed: pay it once you're back online, or mark it paid if you paid another way.">
                  {(disabled) => (
                    <Button size="lg" fullWidth disabled={disabled} onClick={() => setPaying(true)}>
                      <Send /> Pay {formatNaira(current.amountKobo)} with Paystack
                    </Button>
                  )}
                </NeedsSignal>
              )}
              {canWrite && owed && (
                <Button
                  variant={
                    (canPay && approved && (supplier?.bank || current.payeeBank)) || (canApprove && !approved)
                      ? "secondary"
                      : "primary"
                  }
                  size="lg"
                  fullWidth
                  onClick={() => setMarking(true)}
                >
                  <CircleCheck /> Paid outside Fowlex
                </Button>
              )}
              {canWrite && !current.automatic && notes !== current.notes && (
                <Button
                  changes
                  variant="secondary"
                  fullWidth
                  loading={action.isPending("notes")}
                  disabled={action.busy}
                  onClick={() =>
                    void action.run(
                      () =>
                        apiRequest<ExpenseView>(`/api/expenses/${current.id}`, "PATCH", {
                          notes,
                          version: current.version,
                        }),
                      {
                        key: "notes",
                        success: "Notes saved.",
                        onSuccess: (saved) => {
                          setCurrent(saved);
                          router.refresh();
                        },
                      },
                    )
                  }
                >
                  Save notes
                </Button>
              )}
              {canWrite && !current.automatic && !current.fromSubscription && current.method !== "paystack" && (
                <Button changes variant="ghost" className="text-danger-fg" fullWidth onClick={() => setDeleting(true)}>
                  <Trash2 /> Delete
                </Button>
              )}
            </div>
          )
        }
      >
        <div className="space-y-5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="num text-3xl font-bold text-fg-heading">{formatNaira(current.amountKobo)}</span>
            <Badge tone={PAYMENT_TONE[current.paymentStatus]} dot>
              {PAYMENT_STATUS_LABELS[current.paymentStatus]}
            </Badge>
          </div>

          {paying && canPay && owed ? (
            <PayStep
              expense={current}
              onCancel={() => setPaying(false)}
              onDone={async () => {
                setPaying(false);
                await refresh();
              }}
            />
          ) : (
            <>
              {current.approval === "pending" && (
                <p className="rounded-xl border border-info-line bg-info-subtle px-3 py-2.5 text-sm text-fg">
                  Above the approval limit: it doesn&apos;t count until an owner approves it
                  {canPay ? ", and can't be sent through Paystack before then." : "."}
                </p>
              )}
              {current.approval === "rejected" && (
                <p className="rounded-xl border border-danger-line bg-danger-subtle px-3 py-2.5 text-sm text-fg">
                  <strong>Rejected:</strong> {current.approvalNote} It doesn&apos;t count and isn&apos;t owed; record it
                  again to put it right.
                </p>
              )}
              {historyProblem && (
                <FormAlert title="The transfers for this expense didn't load.">
                  <p>
                    {historyProblem}{" "}
                    <button
                      type="button"
                      className="focus-ring rounded font-bold text-fg underline"
                      onClick={() => setHistoryAttempt((a) => a + 1)}
                    >
                      Try again
                    </button>
                  </p>
                </FormAlert>
              )}
              {latest && <TransferStatus payout={latest} canPay={canPay} onChange={refresh} />}

              <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
                <Fact label="For" value={categoryName(categories, current.category)} />
                <Fact label="Paid to" value={supplier?.name ?? (current.payeeName || "–")} />
                <Fact
                  label="Paid by"
                  value={current.paymentStatus === "paid" ? PAY_METHOD_LABELS[current.method] : "Not yet"}
                />
                <Fact label="Paid on" value={current.paidOn ? day(current.paidOn) : "–"} />
                <Fact label="Batch" value={batch?.code ?? (current.hatchery ? "The hatchery" : "The whole farm")} />
                <Fact label="Recorded" value={day(current.createdAt.slice(0, 10))} />
              </dl>

              {current.lines.length > 0 && <ExpenseLines expense={current} byId={byId} />}

              {current.receipt ? (
                <a
                  href={current.receipt.url}
                  target="_blank"
                  rel="noreferrer"
                  className="focus-ring inline-flex items-center gap-2 rounded-lg text-sm font-semibold text-brand-fg"
                >
                  <FileText className="size-4" aria-hidden /> View receipt
                </a>
              ) : (
                <p className="text-sm text-fg-subtle">No receipt</p>
              )}

              {canWrite && current.fromSubscription && (
                <SubscriptionFiling
                  expense={current}
                  categories={categories}
                  farms={farms}
                  onSaved={(saved) => {
                    setCurrent(saved);
                    router.refresh();
                  }}
                />
              )}

              {canWrite && !current.automatic ? (
                <Field id="expense-notes" label="Notes">
                  {(a11y) => (
                    <Textarea
                      {...a11y}
                      rows={2}
                      maxLength={500}
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                    />
                  )}
                </Field>
              ) : (
                current.notes && <p className="text-sm text-fg-muted">{current.notes}</p>
              )}

              {payouts && payouts.total > 1 && (
                <details className="text-sm">
                  <summary className="cursor-pointer font-semibold text-fg">Earlier transfers</summary>
                  <ul className="mt-2 space-y-1 text-fg-muted">
                    {earlier.map((p) => (
                      <li key={p.id}>
                        {day(p.createdAt.slice(0, 10))}: {p.status} {p.failure && `(${p.failure})`}
                      </li>
                    ))}
                  </ul>
                  <div className="mt-2">
                    <ServerPager page={payouts.page} size={payouts.size} total={payouts.total} onPage={setPayoutPage} />
                  </div>
                </details>
              )}
            </>
          )}
        </div>
      </Sheet>

      {marking && (
        <MarkPaidSheet
          expense={current}
          onClose={() => setMarking(false)}
          onSaved={(saved) => {
            setMarking(false);
            if (!saved) {
              toast.success(stepOnPhone(current, "paid"));
              return onClose();
            }
            setCurrent(saved);
            toast.success(`${saved.number} marked paid.`);
            router.refresh();
          }}
        />
      )}
      {rejecting && (
        <RejectSheet
          expense={current}
          onClose={() => setRejecting(false)}
          action={action}
          onReject={(reason) => decide("reject", { reason })}
        />
      )}
      <ConfirmDialog
        open={deleting}
        onOpenChange={setDeleting}
        title={`Delete ${current.number}?`}
        description={
          current.lines.length
            ? "The stock it brought in comes off again. It stays in the audit log."
            : "It stays in the audit log."
        }
        confirmLabel="Delete expense"
        onConfirm={async () => {
          await apiRequest(`/api/expenses/${current.id}`, "DELETE");
          toast.success(`${current.number} deleted.`);
          router.refresh();
          onClose();
        }}
      />
    </>
  );
}
