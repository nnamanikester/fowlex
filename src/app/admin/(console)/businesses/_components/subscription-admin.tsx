"use client";

import * as React from "react";

import { Field, FormAlert } from "@/components/auth";
import { Panel } from "@/components/kit";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { asProblem, authRequest } from "@/lib/auth/client";
import { formatNaira, nairaToKobo } from "@/lib/money";

export type AdminPayment = {
  id: string;
  reference: string;
  kind: string;
  status: string;
  amountKobo: number;
  refundedKobo: number;
  paidAt: string | null;
  createdAt: string | null;
};

export type ManagedSubscription = {
  status: string;
  interval: "monthly" | "yearly";
  farmsPaidFor: number;
  trialEndsAt: string | null;
  nextChargeAt: string | null;
  pausedAt?: string | null;
};

type Action = "plan" | "dates" | "free_months" | "pause" | "resume" | "cancel";

const when = (iso: string) =>
  new Intl.DateTimeFormat("en-NG", { dateStyle: "medium", timeZone: "Africa/Lagos" }).format(new Date(iso));
const money = (kobo: number) => formatNaira(kobo).replace(/\.00$/, "");
const TITLES: Record<Action, string> = {
  plan: "Change plan, interval or farms",
  dates: "Move a date",
  free_months: "Give free months",
  pause: "Pause renewals",
  resume: "Resume renewals",
  cancel: "Cancel the subscription",
};
const ABOUT: Record<Action, string> = {
  plan: "Set as you say, with nothing charged now; the next renewal charges the new price.",
  dates: "A trial's end, or when it's next charged (its period ends then).",
  free_months: "Its period runs this many months longer, with nothing charged.",
  pause: "No renewal is charged while paused, and the business keeps full use. The time paused is free.",
  resume: "Renewals start again. Past its period's end, a new period starts today and is charged tomorrow morning.",
  cancel: "Now: it reads only at once. At its period's end: it keeps working until then.",
};

/**
 * Staff's changes to one business's subscription (subscription.change), and refunds of what it paid
 * (refund.issue): each in a small form that asks why, and each audited. A refund goes through
 * Paystack once (its key), part or all of a payment.
 */
export function SubscriptionAdmin({
  path,
  subscription,
  plans,
  payments,
  canChange,
  canRefund,
  canCheck = false,
  onChange,
}: {
  path: string;
  subscription: ManagedSubscription | null;
  plans: { key: string; name: string }[];
  payments: AdminPayment[];
  canChange: boolean;
  canRefund: boolean;
  /** payments.check: ask Paystack about waiting payments, one or all. */
  canCheck?: boolean;
  onChange: () => Promise<void>;
}) {
  const [action, setAction] = React.useState<Action | null>(null);
  const [refunding, setRefunding] = React.useState<AdminPayment | null>(null);
  const paid = payments.filter((p) => p.kind === "subscription" && (p.status === "success" || p.status === "refunded"));
  const waiting = payments.filter((p) => p.status === "pending");
  if (!(canChange && subscription) && !(canRefund && paid.length) && !(canCheck && waiting.length)) return null;
  const paused = !!subscription?.pausedAt;
  const actions: Action[] = subscription ? ["plan", "dates", "free_months", paused ? "resume" : "pause", "cancel"] : [];
  return (
    <Panel label="Manage subscription" title="Manage subscription" flush>
      {canChange && subscription && (
        <div className="flex flex-wrap gap-2 px-5 py-4">
          {paused && <Badge tone="neutral">Paused since {when(subscription.pausedAt!)}</Badge>}
          {actions.map((a) => (
            <Button key={a} size="sm" variant="secondary" onClick={() => setAction(a)}>
              {TITLES[a]}
            </Button>
          ))}
        </div>
      )}
      {canCheck && waiting.length > 0 && <Waiting path={path} payments={waiting} onChange={onChange} />}
      {canRefund && paid.length > 0 && (
        <ul aria-label="Payments" className="divide-y divide-line border-t border-line">
          {paid.map((p) => {
            const left = p.amountKobo - p.refundedKobo;
            return (
              <li key={p.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-2.5 text-sm">
                <span className="min-w-0 flex-1 text-fg">
                  {when(p.paidAt ?? p.createdAt!)} · <span className="font-mono text-xs">{p.reference}</span>
                </span>
                <span className="num text-fg">{money(p.amountKobo)}</span>
                {p.refundedKobo > 0 && <Badge tone="neutral">Refunded {money(p.refundedKobo)}</Badge>}
                {left > 0 && (
                  <Button size="sm" variant="ghost" onClick={() => setRefunding(p)}>
                    Refund
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {action && subscription && (
        <ChangeForm
          action={action}
          subscription={subscription}
          plans={plans}
          onClose={() => setAction(null)}
          onSend={async (body) => {
            await authRequest(`${path}/subscription`, "POST", { action, ...body });
            await onChange();
          }}
        />
      )}
      {refunding && (
        <RefundForm
          payment={refunding}
          onClose={() => setRefunding(null)}
          onSend={async (body) => {
            await authRequest(`${path}/payments/${refunding.id}/refund`, "POST", body);
            await onChange();
          }}
        />
      )}
    </Panel>
  );
}

function FormShell({
  title,
  about,
  onClose,
  onSubmit,
  confirm,
  children,
}: {
  title: string;
  about: string;
  onClose: () => void;
  onSubmit: (reason: string) => Promise<void>;
  confirm: string;
  children?: React.ReactNode;
}) {
  const [reason, setReason] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [problem, setProblem] = React.useState<string | null>(null);
  return (
    <Modal open onClose={onClose} title={title}>
      <form
        noValidate
        className="space-y-5 p-5"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setProblem(null);
          try {
            await onSubmit(reason);
            onClose();
          } catch (error) {
            setProblem(asProblem(error).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        {problem && <FormAlert title={problem} />}
        <p className="text-[15px] leading-6 text-fg-muted">{about}</p>
        {children}
        <Field id="manage-reason" label="Why" hint="At least 10 characters. It's kept in the audit log.">
          {(a11y) => <Textarea {...a11y} value={reason} onChange={(e) => setReason(e.target.value)} rows={3} />}
        </Field>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" loading={busy}>
            {confirm}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

const selectClass =
  "min-h-11 w-full rounded-lg border border-line-strong bg-surface px-3 py-2 text-[16px] text-fg sm:text-sm";

function ChangeForm({
  action,
  subscription,
  plans,
  onClose,
  onSend,
}: {
  action: Action;
  subscription: ManagedSubscription;
  plans: { key: string; name: string }[];
  onClose: () => void;
  onSend: (body: Record<string, unknown>) => Promise<void>;
}) {
  const [plan, setPlan] = React.useState(plans[0]?.key ?? "");
  const [interval, setInterval] = React.useState(subscription.interval);
  const [farms, setFarms] = React.useState(String(subscription.farmsPaidFor));
  const [date, setDate] = React.useState("");
  const [months, setMonths] = React.useState("1");
  const [cancelWhen, setCancelWhen] = React.useState<"period_end" | "now">("period_end");
  const trial = subscription.status === "trialing";
  const body = (): Record<string, unknown> => {
    switch (action) {
      case "plan":
        return { plan, interval, farms: Number(farms) };
      case "dates":
        return trial ? { trialEndsAt: date } : { nextChargeAt: date };
      case "free_months":
        return { months: Number(months) };
      case "cancel":
        return { when: cancelWhen };
      default:
        return {};
    }
  };
  return (
    <FormShell
      title={TITLES[action]}
      about={ABOUT[action]}
      confirm="Save"
      onClose={onClose}
      onSubmit={(reason) => onSend({ ...body(), reason })}
    >
      {action === "plan" && (
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="text-sm font-semibold text-fg">
            Plan
            <select className={selectClass} value={plan} onChange={(e) => setPlan(e.target.value)}>
              {plans.map((p) => (
                <option key={p.key} value={p.key}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
          <label className="text-sm font-semibold text-fg">
            Interval
            <select
              className={selectClass}
              value={interval}
              onChange={(e) => setInterval(e.target.value as "monthly" | "yearly")}
            >
              <option value="monthly">Monthly</option>
              <option value="yearly">Yearly</option>
            </select>
          </label>
          <Field id="manage-farms" label="Farms">
            {(a11y) => <Input {...a11y} inputMode="numeric" value={farms} onChange={(e) => setFarms(e.target.value)} />}
          </Field>
        </div>
      )}
      {action === "dates" && (
        <Field id="manage-date" label={trial ? "Trial ends" : "Next charge"}>
          {(a11y) => <Input {...a11y} type="date" value={date} onChange={(e) => setDate(e.target.value)} />}
        </Field>
      )}
      {action === "free_months" && (
        <Field id="manage-months" label="Months">
          {(a11y) => <Input {...a11y} inputMode="numeric" value={months} onChange={(e) => setMonths(e.target.value)} />}
        </Field>
      )}
      {action === "cancel" && (
        <label className="block text-sm font-semibold text-fg">
          When
          <select
            className={selectClass}
            value={cancelWhen}
            onChange={(e) => setCancelWhen(e.target.value as "period_end" | "now")}
          >
            <option value="period_end">At its period&apos;s end</option>
            <option value="now">Now</option>
          </select>
        </label>
      )}
    </FormShell>
  );
}

function RefundForm({
  payment,
  onClose,
  onSend,
}: {
  payment: AdminPayment;
  onClose: () => void;
  onSend: (body: Record<string, unknown>) => Promise<void>;
}) {
  const left = payment.amountKobo - payment.refundedKobo;
  const [amount, setAmount] = React.useState(String(left / 100));
  // One key for this refund: sent again (a double click, a retry), Paystack is asked once.
  const [key] = React.useState(() => `k-${Math.random().toString(36).slice(2, 12)}`);
  return (
    <FormShell
      title={`Refund ${payment.reference}`}
      about={`Through Paystack, to how they paid. Up to ${money(left)} is left to give back.`}
      confirm="Refund"
      onClose={onClose}
      onSubmit={(reason) => {
        const kobo = nairaToKobo(amount);
        return onSend({ key, reason, amountKobo: kobo === left ? undefined : kobo });
      }}
    >
      <Field id="refund-amount" label="Amount (₦)">
        {(a11y) => <Input {...a11y} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />}
      </Field>
    </FormShell>
  );
}

const CHECKED: Record<string, string> = {
  success: "paid",
  failed: "didn't go through",
  refunded: "refunded",
  pending: "still waiting",
  error: "Paystack didn't answer",
};

/**
 * Payments to Fowlex still waiting for Paystack's word (a lost webhook, a transfer not yet landed):
 * each with Check, and Check all. Each is asked of Paystack and settled as the webhook would have.
 */
function Waiting({
  path,
  payments,
  onChange,
}: {
  path: string;
  payments: AdminPayment[];
  onChange: () => Promise<void>;
}) {
  const [busy, setBusy] = React.useState<string | null>(null);
  const [note, setNote] = React.useState<string | null>(null);
  const [problem, setProblem] = React.useState<string | null>(null);

  async function check(paymentId?: string) {
    setBusy(paymentId ?? "all");
    setNote(null);
    setProblem(null);
    try {
      const { checked } = await authRequest<{ checked: { reference: string; status: string }[] }>(
        `${path}/payments/check`,
        "POST",
        paymentId ? { paymentId } : {},
      );
      setNote(
        checked.length
          ? checked.map((c) => `${c.reference}: ${CHECKED[c.status] ?? c.status}`).join(" · ")
          : "Nothing was waiting.",
      );
      await onChange();
    } catch (error) {
      setProblem(asProblem(error).message);
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="border-t border-line">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3">
        <p className="min-w-0 flex-1 text-sm text-fg">
          <span className="font-semibold">Waiting for Paystack</span>
          <span className="text-fg-muted"> · {payments.length}</span>
        </p>
        <Button size="sm" variant="secondary" loading={busy === "all"} disabled={!!busy} onClick={() => check()}>
          Check all
        </Button>
      </div>
      {(note || problem) && (
        <p role="status" className={`px-5 pb-3 text-sm ${problem ? "text-danger-fg" : "text-fg-muted"}`}>
          {problem ?? note}
        </p>
      )}
      <ul aria-label="Waiting payments" className="divide-y divide-line border-t border-line">
        {payments.map((p) => (
          <li key={p.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-2.5 text-sm">
            <span className="min-w-0 flex-1 text-fg">
              {p.createdAt ? when(p.createdAt) : "—"} · <span className="font-mono text-xs">{p.reference}</span>
            </span>
            <span className="num text-fg">{money(p.amountKobo)}</span>
            <Badge tone="info">Waiting</Badge>
            <Button
              size="sm"
              variant="ghost"
              loading={busy === p.id}
              disabled={!!busy}
              aria-label={`Check ${p.reference}`}
              onClick={() => check(p.id)}
            >
              Check
            </Button>
          </li>
        ))}
      </ul>
    </div>
  );
}
