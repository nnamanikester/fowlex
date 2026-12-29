"use client";

import * as React from "react";
import { Banknote, CreditCard, HandCoins, Landmark, LoaderCircle, Trash2 } from "lucide-react";

import { Field } from "@/components/auth";
import {
  AmountStep,
  ChoiceStep,
  ConfirmSentence,
  FlowBar,
  FlowSheet,
  MoreDetail,
  nextAction,
  Question,
  useFlow,
} from "@/components/flow";
import { HelpLink } from "@/components/help/help-link";
import { ConfirmDialog } from "@/components/kit";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ServerPager } from "@/components/tables/server-pager";
import { apiRequest } from "@/lib/auth/client";
import { queuedOf, sendOrKeep, useRequestId } from "@/lib/offline/outbox";
import { formatRange } from "@/lib/dates";
import { dayWords, naira } from "@/lib/flows/words";
import type { InvoiceView } from "@/lib/invoices/service";
import { formatNaira } from "@/lib/money";
import type { Paged } from "@/lib/paging";
import { PAYMENT_METHOD_LABELS, type PaymentMethod } from "@/lib/payments/rules";
import type { PaymentView } from "@/lib/payments/service";
import { useAction } from "@/lib/use-action";

const day = (d: string) => formatRange({ from: d, to: d });
/** Payments a page: an invoice has a few, so the pager rarely shows. */
const PAYMENTS_PAGE = 50;

/** The payments on an invoice, each removable if recorded by mistake. */
export function PaymentsList({
  invoice,
  canPay,
  onChanged,
}: {
  invoice: InvoiceView;
  canPay: boolean;
  onChanged: (message: string) => void;
}) {
  const [page, setPage] = React.useState(1);
  const [state, setState] = React.useState<{ list: Paged<PaymentView> | null; error?: string; attempt: number }>({
    list: null,
    attempt: 0,
  });
  const [removing, setRemoving] = React.useState<PaymentView | null>(null);
  React.useEffect(() => {
    let live = true;
    apiRequest<Paged<PaymentView>>(
      `/api/invoices/${invoice.id}/payments?page=${page}&size=${PAYMENTS_PAGE}`,
      "GET",
    ).then(
      (list) => live && setState((s) => ({ ...s, list, error: undefined })),
      (e: { message: string }) =>
        live && setState((s) => ({ ...s, list: { rows: [], total: 0, page, size: PAYMENTS_PAGE }, error: e.message })),
    );
    return () => {
      live = false;
    };
  }, [invoice.id, invoice.paidKobo, state.attempt, page]);

  if (invoice.paidKobo === 0 && !state.error) return null;
  return (
    <section className="space-y-2">
      <h3 className="text-sm font-semibold text-fg">Payments</h3>
      {state.error ? (
        <p role="alert" className="flex flex-wrap items-center gap-2 text-sm text-danger-fg">
          {state.error}
          <button
            type="button"
            className="focus-ring rounded font-semibold text-brand-fg"
            onClick={() => setState((s) => ({ ...s, attempt: s.attempt + 1 }))}
          >
            Try again
          </button>
        </p>
      ) : !state.list ? (
        <p role="status" className="flex items-center gap-2 text-sm text-fg-muted">
          <LoaderCircle className="size-4 animate-spin" aria-hidden /> Loading payments…
        </p>
      ) : (
        <ul className="divide-y divide-line rounded-xl border border-line">
          {state.list.rows.map((p) => (
            <li key={p.id} className="flex items-center gap-3 px-4 py-2.5 text-sm">
              <span className="min-w-0 flex-1 space-y-1">
                <span className="num block font-semibold text-fg">{formatNaira(p.amountKobo)}</span>
                <span className="block text-xs text-fg-muted">
                  {PAYMENT_METHOD_LABELS[p.method]} · {day(p.date)}
                  {p.reference && ` · ${p.reference}`}
                </span>
              </span>
              {canPay && (
                <Button
                  changes
                  variant="ghost"
                  size="sm"
                  aria-label={`Remove the ${formatNaira(p.amountKobo)} payment`}
                  onClick={() => setRemoving(p)}
                >
                  <Trash2 />
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {state.list && !state.error && (
        <ServerPager page={state.list.page} size={state.list.size} total={state.list.total} onPage={setPage} />
      )}
      <ConfirmDialog
        open={!!removing}
        onOpenChange={(open) => !open && setRemoving(null)}
        title={`Remove the ${removing ? formatNaira(removing.amountKobo) : ""} payment?`}
        description={`Only for one recorded by mistake: ${invoice.number} owes it again. It stays in the audit log.`}
        confirmLabel="Remove payment"
        onConfirm={async () => {
          const sent = await sendOrKeep(
            `/api/payments/${removing!.id}`,
            {},
            {
              requestId: crypto.randomUUID(),
              label: `Remove a ${formatNaira(removing!.amountKobo)} payment`,
              method: "DELETE",
            },
          );
          onChanged(
            sent.queued
              ? `Removing the ${formatNaira(removing!.amountKobo)} payment is saved on this phone. It sends when you're online.`
              : `The ${formatNaira(removing!.amountKobo)} payment is removed: ${invoice.number} owes it again.`,
          );
        }}
      />
    </section>
  );
}

type How = Extract<PaymentMethod, "bank-transfer" | "cash" | "pos">;
type Step = "how" | "amount" | "confirm";
/** How they paid last, kept on this phone to choose it next time. */
const HOW = "fowlex.payment.method";
const HOW_WORDS: Record<How, string> = { "bank-transfer": "by transfer", cash: "in cash", pos: "by POS" };

/**
 * Records money the customer paid, one question a screen (docs/flows.md, "Selling"): what's owed
 * is the amount already chosen, so a payment of it all is two taps (how it came, then Save); "They
 * paid part of it" asks how much. The day it came (today) and the bank's reference are "More
 * detail". Paystack payments land by themselves, so it's never offered here.
 */
export function PaymentFlow({
  invoice,
  today,
  onClose,
  onSaved,
}: {
  invoice: InvoiceView;
  today: string;
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const owed = invoice.balanceKobo;
  const [part, setPart] = React.useState(false);
  const [amount, setAmount] = React.useState<number | null>(owed);
  const [usualHow] = React.useState<How | null>(() => {
    try {
      const last = window.localStorage.getItem(HOW);
      return last === "bank-transfer" || last === "cash" || last === "pos" ? last : null;
    } catch {
      return null;
    }
  });
  const [method, setMethod] = React.useState<How | null>(usualHow);
  const [date, setDate] = React.useState(today);
  const [reference, setReference] = React.useState("");
  const [tried, setTried] = React.useState(false);
  const order: Step[] = part ? ["how", "amount", "confirm"] : ["how", "confirm"];
  const flow = useFlow(order);
  const action = useAction();
  const [requestId] = useRequestId();

  const paid = part ? (amount ?? 0) : owed;
  const after = owed - paid;
  const blocker = !paid ? "Type how much they paid." : paid > owed ? `Only ${naira(owed)} is left to pay.` : undefined;
  const go = (step: Step) => {
    setTried(false);
    action.clear();
    flow.go(step);
  };
  const back = flow.back
    ? () => {
        setTried(false);
        action.clear();
        flow.back!();
      }
    : null;

  const sentence = `${invoice.number}: ${naira(paid)} paid ${method ? HOW_WORDS[method] : ""}${
    date === today ? " today" : ` on ${dayWords(date, today)}`
  }. ${after > 0 ? `${naira(after)} will be left to pay.` : "It's paid in full."}`;

  const save = () =>
    void action.run(
      () =>
        sendOrKeep<PaymentView>(
          `/api/invoices/${invoice.id}/payments`,
          { amountKobo: paid, method, date, reference: reference.trim() },
          {
            requestId,
            label: `${naira(paid)} paid on ${invoice.number}`,
            // An invoice made on this phone goes first; the payment waits behind it.
            after: [queuedOf(invoice) && { requestId: queuedOf(invoice)!, field: "invoiceId" }],
          },
        ),
      {
        onSuccess: (sent) => {
          try {
            window.localStorage.setItem(HOW, method!);
          } catch {
            // Not kept: chosen again next time.
          }
          // The receipt is emailed once it lands, never from the phone.
          onSaved(
            sent.queued
              ? `${naira(paid)} paid on ${invoice.number}: saved on this phone. It sends by itself when you're online.`
              : after === 0
                ? `${naira(sent.result.amountKobo)} recorded: ${invoice.number} is paid in full.`
                : `${naira(sent.result.amountKobo)} recorded: ${naira(after)} left on ${invoice.number}.`,
          );
        },
      },
    );

  const problem = action.failure?.message ?? (tried && flow.at === "amount" ? blocker : undefined);
  const primary =
    flow.at === "confirm"
      ? { label: `Save ${naira(paid)}`, onClick: save, loading: action.busy, icon: <HandCoins /> }
      : flow.at === "amount"
        ? nextAction(() => {
            setTried(true);
            if (!blocker) go("confirm");
          })
        : null;

  return (
    <FlowSheet
      title="Record a payment"
      help={<HelpLink screen="sheet:payment" />}
      onClose={() => !action.busy && onClose()}
      index={flow.index}
      count={order.length}
      step={flow.at}
      order={order}
      bar={<FlowBar onBack={back} primary={primary} problem={problem} busy={action.busy} />}
    >
      {flow.at === "how" && (
        <Question
          title={part ? "How did they pay?" : `How did the ${naira(owed)} come?`}
          hint={part ? undefined : `All that's left to pay on ${invoice.number}.`}
        >
          <div className="space-y-4">
            <ChoiceStep<How>
              value={method}
              usual={usualHow}
              onChoose={(m) => {
                setMethod(m);
                go(part ? "amount" : "confirm");
              }}
              options={[
                { value: "bank-transfer", title: "Bank transfer", icon: <Landmark aria-hidden /> },
                { value: "cash", title: "Cash", icon: <Banknote aria-hidden /> },
                { value: "pos", title: "POS", icon: <CreditCard aria-hidden /> },
              ]}
            />
            <Button
              variant="ghost"
              fullWidth
              onClick={() => {
                setPart(!part);
                setAmount(part ? owed : null);
              }}
            >
              {part ? `They paid all ${naira(owed)}` : "They paid only part of it"}
            </Button>
          </div>
        </Question>
      )}

      {flow.at === "amount" && (
        <Question title="How much did they pay?" hint={`${naira(owed)} is left to pay.`}>
          <AmountStep
            id="amountKobo"
            label="Amount paid"
            value={amount}
            onChange={setAmount}
            invalid={tried && !!blocker}
          />
        </Question>
      )}

      {flow.at === "confirm" && (
        <Question title="Is this right?">
          <div className="space-y-4">
            <ConfirmSentence>{sentence}</ConfirmSentence>
            <MoreDetail>
              <Field id="date" label="Paid on" error={action.fieldError("date")}>
                {(a11y) => (
                  <Input
                    {...a11y}
                    type="date"
                    value={date}
                    max={today}
                    onChange={(e) => e.target.value && setDate(e.target.value)}
                  />
                )}
              </Field>
              <Field id="reference" label="Reference" hint="Optional: the bank's">
                {(a11y) => (
                  <Input {...a11y} maxLength={100} value={reference} onChange={(e) => setReference(e.target.value)} />
                )}
              </Field>
            </MoreDetail>
          </div>
        </Question>
      )}
    </FlowSheet>
  );
}
