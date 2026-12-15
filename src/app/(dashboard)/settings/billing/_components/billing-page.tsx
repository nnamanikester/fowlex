"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { CreditCard } from "lucide-react";

import { limitNudge, Plans, UsageMeters } from "./plans";

import { FormAlert } from "@/components/auth";
import { Panel } from "@/components/kit";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { asProblem, authRequest } from "@/lib/auth/client";
import { dealText, type Price, type PriceDeal } from "@/lib/billing/price";
import type { Usage } from "@/lib/billing/recommend";
import { type Interval, STATUS_LABELS, type SubscriptionStatus } from "@/lib/billing/status";
import { formatNaira } from "@/lib/money";
import type { MoneyRegion, PaymentFeeSchedule } from "@/lib/money/countries";
import { FEATURES, type FeatureKey, type Limits } from "@/lib/plans/features";
import { cn } from "@/lib/utils";

export type PlanChoiceData = {
  id: string;
  key: string;
  name: string;
  description: string;
  monthlyKobo: number;
  yearlyKobo: number;
  farmsIncluded: number | null;
  extraFarmKobo: number | null;
  features: FeatureKey[];
  limits: Limits;
  current: boolean;
};

export type BillingPageData = {
  subscription: {
    status: SubscriptionStatus;
    interval: Interval;
    farmsPaidFor: number;
    currentPeriodEnd: string | null;
    trialEndsAt: string | null;
    trialAwaitingCard?: boolean;
    nextChargeAt: string | null;
    /** A refused charge: the next retry, or the end of the grace days. */
    nextRetryAt?: string | null;
    graceEndsAt?: string | null;
    cancelAtPeriodEnd: boolean;
    card: { last4: string; brand: string; expMonth: string; expYear: string } | null;
  } | null;
  readOnly: boolean;
  plan: { key: string; name: string } | null;
  price: Price | null;
  deal: (PriceDeal & { endsAt: string | null }) | null;
  settings: { vatOn: boolean; vatRate: number };
  plans: PlanChoiceData[];
  payments: {
    id: string;
    status: string;
    interval: Interval;
    farms: number;
    amountKobo: number;
    paidAt: string | null;
    createdAt: string | null;
    channel: string | null;
    /** Given back by Fowlex. */
    refundedKobo?: number;
  }[];
  activeFarms: number;
  /** A change waiting for the renewal: the plan it moves to, monthly or yearly, the farms, and when. */
  pending?: { plan: string; interval: Interval; farms: number; at: string | null } | null;
  /** Fowlex's invoices and receipts, by the payment each is for. */
  invoices?: { id: string; number: string; paymentId: string; issuedAt: string; totalKobo: number }[];
  /** How much of each limit the business uses now. */
  usage?: Usage[];
  /** On that plan (a subscription, or chosen for it), not just shown the default. */
  onPlan?: boolean;
  /** What it may use now, and what Fowlex added for it on top of its plan. */
  features?: FeatureKey[];
  extras?: FeatureKey[];
  /**
   * Paystack's fee on a payment, when Fowlex's Paystack passes it on to the payer (the fee
   * schedule's `feePaidBy`): its checkout adds it to what's due. Null when it doesn't.
   */
  paystackFee?: { region: MoneyRegion; schedule: PaymentFeeSchedule } | null;
};

/** What a change would do (src/lib/billing/changes.ts previewChange), as the page shows it before it's confirmed. */
export type ChangePreviewData = {
  kind: "trial" | "now" | "yearly_now" | "at_renewal";
  plan: { key: string; name: string };
  interval: Interval;
  farms: number;
  charge: Price | null;
  price: Price;
  effectiveAt: string;
  daysLeft: number;
  daysInPeriod: number;
  lose: {
    features: { key: string; label: string }[];
    limits: { key: string; from: number | null; to: number | null }[];
  };
  allowedFarms: number | null;
  openFarms: { id: string; name: string }[];
  mustClose: number;
};

const day = (iso: string) =>
  new Intl.DateTimeFormat("en-NG", { dateStyle: "medium", timeZone: "Africa/Lagos" }).format(new Date(iso));
const money = (kobo: number) => formatNaira(kobo).replace(/\.00$/, "");
const TONES: Record<SubscriptionStatus, "success" | "info" | "warning" | "danger" | "neutral"> = {
  trialing: "info",
  active: "success",
  past_due: "warning",
  grace: "warning",
  read_only: "danger",
  cancelled: "neutral",
};
const PAID_NOTES = {
  success: { tone: "success", text: "Paid, thank you. Your subscription is active." },
  pending: {
    tone: "info",
    text: "Waiting for Paystack to confirm the payment. A transfer can take a few minutes; this page shows it once it lands.",
  },
  failed: {
    tone: "warning",
    text: "The payment didn't go through, and nothing was taken. Try again when you're ready.",
  },
} as const;

/**
 * The owner's billing page: where the business's subscription stands (plan, status, next charge,
 * card on file, deal and when it ends) and how much of its plan it uses; then the plans side by
 * side, the one that fits it best recommended, each with what it adds and one clear action, and a
 * confirm step with the price (priceOf, the same function checkout charges with) and what's due
 * today. Their payments are listed last.
 */
export function BillingPage({ data, feature = null }: { data: BillingPageData; feature?: FeatureKey | null }) {
  const router = useRouter();
  const [returned, setReturned] = React.useState<keyof typeof PAID_NOTES | null>(null);

  // Back from Paystack with a reference: checked with Paystack, once.
  React.useEffect(() => {
    const reference = new URLSearchParams(window.location.search).get("reference");
    if (!reference) return;
    let live = true;
    authRequest<{ status: string }>("/api/billing/verify", "POST", { reference })
      .then(({ status }) => {
        if (!live) return;
        setReturned(status === "success" || status === "failed" ? status : "pending");
        window.history.replaceState(null, "", window.location.pathname);
        if (status === "success") router.refresh();
      })
      .catch(() => live && setReturned("pending"));
    return () => {
      live = false;
    };
  }, [router]);

  const sub = data.subscription;
  return (
    <div className="space-y-6">
      {returned && (
        <p
          role="status"
          className={cn(
            "rounded-lg border px-4 py-3 text-sm",
            PAID_NOTES[returned].tone === "success" && "border-success-line bg-success-subtle text-success-fg",
            PAID_NOTES[returned].tone === "info" && "border-info-line bg-info-subtle text-info-fg",
            PAID_NOTES[returned].tone === "warning" && "border-warning-line bg-warning-subtle text-warning-fg",
          )}
        >
          {PAID_NOTES[returned].text}
        </p>
      )}
      {data.readOnly && (
        <FormAlert title="Fowlex is read-only for your business until the subscription is paid. Everything you recorded is here, and comes back as soon as it's paid." />
      )}
      {sub && (sub.status === "past_due" || sub.status === "grace") && <PaymentDue sub={sub} />}
      <Panel
        label="Your subscription"
        title={data.plan && (sub || data.onPlan) ? `Your plan: ${data.plan.name}` : "Your plan"}
        description={sub ? undefined : "No subscription yet: everything is open to you."}
        flush
      >
        {sub && (
          <dl className="grid gap-4 px-5 py-4 sm:grid-cols-4">
            <Item label="Status">
              <Badge tone={TONES[sub.status]}>{STATUS_LABELS[sub.status]}</Badge>
            </Item>
            <Item label={sub.status === "trialing" ? "Trial ends" : sub.cancelAtPeriodEnd ? "Ends" : "Renews"}>
              {sub.status === "trialing"
                ? sub.trialEndsAt
                  ? day(sub.trialEndsAt)
                  : "Starts when a card is added"
                : sub.currentPeriodEnd
                  ? day(sub.currentPeriodEnd)
                  : "—"}
            </Item>
            <Item label="Next charge">
              {sub.nextChargeAt && data.price
                ? `${money(data.price.total)} on ${day(sub.nextChargeAt)}`
                : sub.nextChargeAt
                  ? day(sub.nextChargeAt)
                  : "None"}
            </Item>
            <Item label="Card on file">
              {sub.card ? (
                <span className="inline-flex items-center gap-1.5">
                  <CreditCard className="size-4 text-fg-subtle" aria-hidden />
                  {sub.card.brand} ending {sub.card.last4}
                </span>
              ) : (
                "None"
              )}
            </Item>
          </dl>
        )}
        {sub && !sub.card && <AddCard waiting={!!sub.trialAwaitingCard} />}
        {data.deal && (
          <p className="border-t border-line px-5 py-3 text-sm text-fg">
            <span className="font-semibold">Your deal: {dealText(data.deal)}</span>
            <span className="text-fg-muted">
              {data.deal.endsAt ? `, until ${day(data.deal.endsAt)}.` : ", until changed."}
            </span>
          </p>
        )}
        {data.price && <PriceTable price={data.price} caption="What you pay now" />}
        {data.pending && <Pending pending={data.pending} />}
        <Includes data={data} />
        <UsageMeters
          usage={data.usage ?? []}
          nudge={limitNudge(data, feature)}
          plan={data.plans.find((p) => p.key === data.plan?.key) ?? null}
        />
      </Panel>
      <Plans data={data} feature={feature} />
      {data.payments.length > 0 && <Payments payments={data.payments} invoices={data.invoices ?? []} />}
      {sub && (sub.status === "active" || sub.status === "trialing") && <Cancel sub={sub} />}
    </div>
  );
}

/**
 * A refused charge, said plainly: what happens next (the next try, or the day it turns read-only),
 * and that paying below ends it at once.
 */
function PaymentDue({ sub }: { sub: NonNullable<BillingPageData["subscription"]> }) {
  const next =
    sub.status === "grace"
      ? sub.graceEndsAt
        ? `Fowlex turns read-only on ${day(sub.graceEndsAt)} unless it's paid.`
        : "Fowlex turns read-only soon unless it's paid."
      : sub.nextRetryAt
        ? `We'll try your card again on ${day(sub.nextRetryAt)}.`
        : "We'll try your card again soon.";
  return (
    <p
      role="alert"
      className="rounded-lg border border-warning-line bg-warning-subtle px-4 py-3 text-sm text-warning-fg"
    >
      <span className="font-semibold">Your last payment didn&apos;t go through.</span> {next} Pay below, by card or
      transfer, and everything carries on at once.
    </p>
  );
}

/**
 * Puts a card on file: a ₦50 check on Paystack, refunded at once. A trial that needs a card
 * starts then; any other subscription is renewed with it, so nothing lapses.
 */
function AddCard({ waiting }: { waiting: boolean }) {
  const [busy, setBusy] = React.useState(false);
  const [problem, setProblem] = React.useState<string | null>(null);
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-line px-5 py-3">
      <p className="min-w-0 flex-1 text-sm text-fg-muted">
        {waiting
          ? "Your trial starts when you add a card. Paystack checks it with ₦50, given back at once."
          : "Add a card and renewals are paid with it, so nothing lapses. Paystack checks it with ₦50, given back at once."}
        {problem && <span className="mt-1 block text-danger-fg">{problem}</span>}
      </p>
      <Button
        size="sm"
        variant={waiting ? "primary" : "secondary"}
        loading={busy}
        onClick={async () => {
          setBusy(true);
          setProblem(null);
          try {
            const { url } = await authRequest<{ url: string }>("/api/billing/card", "POST", {});
            window.location.assign(url);
          } catch (error) {
            setProblem(asProblem(error).message);
            setBusy(false);
          }
        }}
      >
        Add a card
      </Button>
    </div>
  );
}

/** A change waiting for the renewal, with the way to keep things as they are. */
function Pending({ pending }: { pending: NonNullable<BillingPageData["pending"]> }) {
  const router = useRouter();
  const [busy, setBusy] = React.useState(false);
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-line px-5 py-3">
      <p className="min-w-0 flex-1 text-sm text-fg">
        <span className="font-semibold">
          Changing to {pending.plan}, {pending.interval}, {pending.farms} farm{pending.farms === 1 ? "" : "s"}
        </span>
        <span className="text-fg-muted">{pending.at ? ` on ${day(pending.at)}.` : " at the renewal."}</span>
      </p>
      <Button
        size="sm"
        variant="secondary"
        loading={busy}
        onClick={async () => {
          setBusy(true);
          try {
            await authRequest("/api/billing/change", "DELETE", {});
            router.refresh();
          } finally {
            setBusy(false);
          }
        }}
      >
        Keep my plan
      </Button>
    </div>
  );
}

/**
 * Stopping the subscription, kept quiet at the foot of the page: it runs to the end of the period
 * (or trial) paid for, then Fowlex reads only, every record kept and exportable. A cancellation
 * waiting for its day can be taken back.
 */
function Cancel({ sub }: { sub: NonNullable<BillingPageData["subscription"]> }) {
  const router = useRouter();
  const [asking, setAsking] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [problem, setProblem] = React.useState<string | null>(null);
  const end = sub.status === "trialing" ? sub.trialEndsAt : sub.currentPeriodEnd;
  const when = end ? day(end) : "the end of the period";
  const send = async (method: "POST" | "DELETE") => {
    setBusy(true);
    setProblem(null);
    try {
      await authRequest("/api/billing/cancel", method, {});
      setAsking(false);
      router.refresh();
    } catch (error) {
      setProblem(asProblem(error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <section aria-label="Cancel your subscription" className="px-1 text-sm">
      {problem && <FormAlert title={problem} />}
      {sub.cancelAtPeriodEnd ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-surface px-5 py-4">
          <p className="text-fg">
            <span className="font-semibold">Your subscription ends on {when}.</span>{" "}
            <span className="text-fg-muted">
              Everything works until then. After, Fowlex reads only: every record kept, and you can export all of it.
            </span>
          </p>
          <Button size="sm" variant="secondary" loading={busy} onClick={() => send("DELETE")}>
            Keep my subscription
          </Button>
        </div>
      ) : asking ? (
        <div className="space-y-3 rounded-xl border border-line bg-surface px-5 py-4">
          <p className="text-fg">
            Everything keeps working until <span className="font-semibold">{when}</span>, and you won&apos;t be charged
            again. After that Fowlex reads only: every record is kept, and you can open and export all of it, for a
            year. Pay again at any time and everything comes back.
          </p>
          <div className="flex flex-wrap justify-end gap-2">
            <Button size="sm" variant="ghost" onClick={() => setAsking(false)} disabled={busy}>
              Keep it
            </Button>
            <Button size="sm" variant="secondary" loading={busy} onClick={() => send("POST")}>
              Cancel on {when}
            </Button>
          </div>
        </div>
      ) : (
        <Button variant="link" size="sm" onClick={() => setAsking(true)}>
          Cancel your subscription
        </Button>
      )}
    </section>
  );
}

/** What the plan includes beyond the core, and what Fowlex added for the business on top. */
function Includes({ data }: { data: BillingPageData }) {
  const own = data.plans.find((p) => p.key === data.plan?.key);
  const extras = (data.extras ?? []).filter((f) => FEATURES[f]);
  const included = (own?.features ?? []).filter((f) => FEATURES[f] && !FEATURES[f].core && !extras.includes(f));
  if (!(data.subscription || data.onPlan) || (!included.length && !extras.length)) return null;
  return (
    <div className="border-t border-line px-5 py-3 text-sm">
      <p className="text-xs text-fg-subtle">Included</p>
      <ul aria-label="What your plan includes" className="mt-1.5 flex flex-wrap gap-1.5">
        {included.map((f) => (
          <li key={f} className="rounded-full bg-surface-subtle px-2.5 py-0.5 text-fg">
            {FEATURES[f].label}
          </li>
        ))}
        {extras.map((f) => (
          <li key={f} className="flex items-center gap-1.5 rounded-full bg-info-subtle px-2.5 py-0.5 text-info-fg">
            {FEATURES[f].label} <span className="text-xs">· included by Fowlex</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Item({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-fg-subtle">{label}</dt>
      <dd className="mt-1 text-sm font-semibold text-fg">{children}</dd>
    </div>
  );
}

function PriceTable({ price, caption }: { price: Price; caption: string }) {
  return (
    <table className="w-full border-t border-line text-sm">
      <caption className="sr-only">{caption}</caption>
      <tbody className="divide-y divide-line">
        {price.lines.map((line) => (
          <tr key={line.kind}>
            <th scope="row" className="px-5 py-2 text-left font-normal text-fg-muted">
              {line.label}
            </th>
            <td className="num px-5 py-2 text-right text-fg">{money(line.amount)}</td>
          </tr>
        ))}
        <tr>
          <th scope="row" className="px-5 py-2 text-left font-semibold text-fg">
            Total, {price.interval}
          </th>
          <td className="num px-5 py-2 text-right font-bold text-fg-heading">{money(price.total)}</td>
        </tr>
      </tbody>
    </table>
  );
}

const PAYMENT_STATUS: Record<string, { label: string; tone: "success" | "info" | "warning" | "neutral" }> = {
  success: { label: "Paid", tone: "success" },
  pending: { label: "Waiting", tone: "info" },
  failed: { label: "Didn't go through", tone: "warning" },
  refunded: { label: "Refunded", tone: "neutral" },
};

function Payments({
  payments,
  invoices,
}: {
  payments: BillingPageData["payments"];
  invoices: NonNullable<BillingPageData["invoices"]>;
}) {
  const invoiceOf = new Map(invoices.map((i) => [i.paymentId, i]));
  return (
    <Panel label="Payments" title="Payments" flush>
      <table className="w-full text-sm">
        <caption className="sr-only">Payments to Fowlex</caption>
        <thead>
          <tr className="text-left text-xs text-fg-subtle">
            <th className="px-5 py-2 font-medium">Date</th>
            <th className="px-5 py-2 font-medium">For</th>
            <th className="px-5 py-2 font-medium">Status</th>
            <th className="px-5 py-2 text-right font-medium">Amount</th>
            <th className="px-5 py-2 text-right font-medium">Invoice</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {payments.map((p) => {
            const status = PAYMENT_STATUS[p.status] ?? PAYMENT_STATUS.pending;
            const when = p.paidAt ?? p.createdAt;
            return (
              <tr key={p.id}>
                <td className="px-5 py-2 text-fg">{when ? day(when) : "—"}</td>
                <td className="px-5 py-2 text-fg-muted">
                  {p.interval === "yearly" ? "A year" : "A month"}, {p.farms} farm{p.farms === 1 ? "" : "s"}
                </td>
                <td className="px-5 py-2">
                  <Badge tone={status.tone}>{status.label}</Badge>
                </td>
                <td className="num px-5 py-2 text-right text-fg">
                  {money(p.amountKobo)}
                  {(p.refundedKobo ?? 0) > 0 && (
                    <span className="block text-xs text-fg-muted">{money(p.refundedKobo!)} refunded</span>
                  )}
                </td>
                <td className="px-5 py-2 text-right">
                  {invoiceOf.get(p.id) ? (
                    <a
                      href={`/api/billing/invoices/${invoiceOf.get(p.id)!.id}/pdf`}
                      className="focus-ring rounded font-medium text-brand-fg underline underline-offset-2"
                      download
                    >
                      {invoiceOf.get(p.id)!.number}
                    </a>
                  ) : (
                    <span className="text-fg-subtle">—</span>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </Panel>
  );
}
