"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Check, CreditCard } from "lucide-react";

import { Field, FormAlert } from "@/components/auth";
import { Panel } from "@/components/kit";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Segmented } from "@/components/ui/segmented";
import { asProblem, authRequest } from "@/lib/auth/client";
import { dealText, type Price, type PriceDeal, priceOf } from "@/lib/billing/price";
import { type Interval, STATUS_LABELS, type SubscriptionStatus } from "@/lib/billing/status";
import { formatNaira } from "@/lib/money";
import { FEATURES, type FeatureKey, LIMITS, type LimitKey } from "@/lib/plans/features";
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
  }[];
  activeFarms: number;
  /** A change waiting for the renewal: the plan it moves to, monthly or yearly, the farms, and when. */
  pending?: { plan: string; interval: Interval; farms: number; at: string | null } | null;
  /** Fowlex's invoices and receipts, by the payment each is for. */
  invoices?: { id: string; number: string; paymentId: string; issuedAt: string; totalKobo: number }[];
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
 * card on file, deal and when it ends), then choosing a plan, monthly or yearly, and the farms, with
 * the price worked out as they choose (priceOf, the same function checkout charges with), what the
 * plan includes, and paying by card or transfer on Paystack. Their payments are listed last.
 */
export function BillingPage({ data }: { data: BillingPageData }) {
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
        title={data.plan ? `Your subscription: ${data.plan.name}` : "Your subscription"}
        description={sub ? undefined : "No subscription yet: everything is open to you."}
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
      </Panel>
      <Choose data={data} />
      {data.payments.length > 0 && <Payments payments={data.payments} invoices={data.invoices ?? []} />}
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

const limitText = (n: number | null) => (n == null ? "any number" : n.toLocaleString("en-NG"));

/**
 * What a change does, before the owner confirms it: the charge now (prorated, or a new year), or
 * the day it switches and exactly what switches off then; and, when the new choice allows fewer
 * farms than are open, which to close.
 */
function Review({
  preview,
  busy,
  onConfirm,
  onBack,
}: {
  preview: ChangePreviewData;
  busy: boolean;
  onConfirm: (closeFarmIds: string[]) => void;
  onBack: () => void;
}) {
  const [close, setClose] = React.useState<string[]>([]);
  const short = preview.mustClose - close.length;
  const what = `${preview.plan.name}, ${preview.interval}, ${preview.farms} farm${preview.farms === 1 ? "" : "s"}`;
  const lost = preview.lose.features.length > 0 || preview.lose.limits.length > 0;
  return (
    <section
      aria-label="Review the change"
      className="space-y-4 rounded-lg border border-line bg-surface-subtle px-4 py-4"
    >
      <p className="text-sm text-fg">
        {preview.kind === "trial" && <>Your trial carries on with {what}. Nothing is charged now.</>}
        {preview.kind === "now" && (
          <>
            {what} starts now. You pay the difference for the {preview.daysLeft} days left in this period, then{" "}
            {money(preview.price.total)} at each renewal.
          </>
        )}
        {preview.kind === "yearly_now" && (
          <>A new year of {what} starts today, less the days of this month you&apos;ve paid for and not used.</>
        )}
        {preview.kind === "at_renewal" && (
          <>
            {what} starts on {day(preview.effectiveAt)}, at {money(preview.price.total)}. Until then everything stays as
            it is, and nothing is refunded.
          </>
        )}
      </p>
      {preview.charge && (
        <div className="-mx-4">
          <PriceTable price={preview.charge} caption="What you pay now" />
        </div>
      )}
      {lost && (
        <div className="text-sm">
          <p className="font-semibold text-fg">
            {preview.kind === "at_renewal" ? `What switches off on ${day(preview.effectiveAt)}` : "What switches off"}
          </p>
          <ul aria-label="What switches off" className="mt-1 list-disc space-y-0.5 pl-5 text-fg-muted">
            {preview.lose.features.map((f) => (
              <li key={f.key}>{f.label}</li>
            ))}
            {preview.lose.limits.map((l) => (
              <li key={l.key}>
                {LIMITS[l.key as LimitKey]?.label ?? l.key}: {limitText(l.from)} down to {limitText(l.to)}
              </li>
            ))}
          </ul>
        </div>
      )}
      {preview.mustClose > 0 && (
        <fieldset className="text-sm">
          <legend className="font-semibold text-fg">
            {preview.plan.name} allows {preview.allowedFarms} open farm{preview.allowedFarms === 1 ? "" : "s"}. Choose{" "}
            {preview.mustClose} to close
          </legend>
          <p className="mt-1 text-fg-muted">A closed farm keeps its history, and can be opened again later.</p>
          <div className="mt-2 space-y-1.5">
            {preview.openFarms.map((f) => (
              <label key={f.id} className="flex items-center gap-2 text-fg">
                <input
                  type="checkbox"
                  checked={close.includes(f.id)}
                  onChange={(e) => setClose((c) => (e.target.checked ? [...c, f.id] : c.filter((x) => x !== f.id)))}
                />
                Close {f.name}
              </label>
            ))}
          </div>
        </fieldset>
      )}
      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" variant="secondary" onClick={onBack} disabled={busy}>
          Back
        </Button>
        <Button type="button" loading={busy} disabled={short > 0} onClick={() => onConfirm(close)}>
          {preview.charge && preview.charge.total > 0
            ? `Pay ${money(preview.charge.total)} and change`
            : "Confirm the change"}
        </Button>
      </div>
    </section>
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

function Choose({ data }: { data: BillingPageData }) {
  const sub = data.subscription;
  const [key, setKey] = React.useState(data.plan?.key ?? data.plans[0]?.key ?? "");
  const [interval, setPeriod] = React.useState<Interval>(sub?.interval ?? "monthly");
  const [farmsText, setFarmsText] = React.useState(String(Math.max(1, sub?.farmsPaidFor ?? data.activeFarms)));
  const [busy, setBusy] = React.useState(false);
  const [problem, setProblem] = React.useState<{ message: string; field?: string } | null>(null);
  const router = useRouter();
  const plan = data.plans.find((p) => p.key === key) ?? null;
  const canAdd = !!plan && plan.extraFarmKobo != null && plan.farmsIncluded != null;
  const farms = canAdd ? Math.max(1, Math.floor(Number(farmsText)) || 1) : (plan?.farmsIncluded ?? 1);
  const price = plan && priceOf({ plan, interval, farms, deal: data.deal, settings: data.settings });
  const extras = plan ? plan.features.filter((f) => !FEATURES[f].core) : [];
  // A paid-up subscription changes (prorated, or at the renewal); anything else (a trial too) pays at checkout.
  const changing = !!sub && !!data.plan && sub.status === "active";
  const same = changing && key === data.plan!.key && interval === sub!.interval && farms === (sub!.farmsPaidFor ?? 1);
  const [preview, setPreview] = React.useState<ChangePreviewData | null>(null);
  const choice = { plan: key, interval, farms };

  const confirm = async (closeFarmIds: string[]) => {
    setBusy(true);
    setProblem(null);
    try {
      const result = await authRequest<{ url?: string }>("/api/billing/change", "POST", { ...choice, closeFarmIds });
      if (result.url) window.location.assign(result.url);
      else {
        setPreview(null);
        setBusy(false);
        router.refresh();
      }
    } catch (error) {
      setProblem(asProblem(error));
      setBusy(false);
    }
  };

  return (
    <Panel
      label="Choose and pay"
      title="Choose and pay"
      description="Pay by card or bank transfer, on Paystack. A card is kept for renewals, so nothing lapses."
    >
      <form
        noValidate
        className="space-y-5 px-5 py-4"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!plan) return;
          setBusy(true);
          setProblem(null);
          if (changing) {
            try {
              const result = await authRequest<{ preview: ChangePreviewData }>("/api/billing/change", "POST", {
                ...choice,
                preview: true,
              });
              setPreview(result.preview);
            } catch (error) {
              setProblem(asProblem(error));
            }
            setBusy(false);
            return;
          }
          try {
            const result = await authRequest<{ paid: boolean; url?: string }>("/api/billing/checkout", "POST", {
              plan: plan.key,
              interval,
              farms,
            });
            if (result.url) window.location.assign(result.url);
            else router.refresh();
          } catch (error) {
            setProblem(asProblem(error));
            setBusy(false);
          }
        }}
      >
        {problem && <FormAlert title={problem.message} />}
        <fieldset className="space-y-2">
          <legend className="mb-2 text-sm font-semibold text-fg">Plan</legend>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {data.plans.map((p) => (
              <label
                key={p.key}
                className={cn(
                  "flex cursor-pointer flex-col gap-1 rounded-lg border px-4 py-3",
                  p.key === key ? "border-brand bg-brand-subtle" : "border-line hover:border-line-strong",
                )}
              >
                <span className="flex items-center gap-2">
                  <input
                    type="radio"
                    name="plan"
                    value={p.key}
                    checked={p.key === key}
                    onChange={() => {
                      setKey(p.key);
                      setPreview(null);
                    }}
                    className="accent-[rgb(var(--brand))]"
                  />
                  <span className="text-sm font-semibold text-fg">{p.name}</span>
                  {p.current && <Badge tone="info">Yours</Badge>}
                </span>
                <span className="text-xs text-fg-muted">
                  {money(p.monthlyKobo)} a month, or {money(p.yearlyKobo)} a year
                </span>
              </label>
            ))}
          </div>
        </fieldset>
        <div className="flex flex-wrap items-end gap-4">
          <Segmented
            label="Pay"
            value={interval}
            onChange={(v) => {
              setPeriod(v);
              setPreview(null);
            }}
            options={[
              { value: "monthly", label: "Monthly" },
              { value: "yearly", label: "Yearly" },
            ]}
          />
          {canAdd ? (
            <Field
              id="billing-farms"
              label="Farms"
              hint={`${plan!.farmsIncluded} included; ${money(plan!.extraFarmKobo!)} a month for each one more.`}
            >
              {(a11y) => (
                <Input
                  {...a11y}
                  inputMode="numeric"
                  className="w-24"
                  value={farmsText}
                  onChange={(e) => {
                    setFarmsText(e.target.value);
                    setPreview(null);
                  }}
                />
              )}
            </Field>
          ) : (
            plan && (
              <p className="text-sm text-fg-muted">
                {plan.farmsIncluded == null
                  ? "Any number of farms."
                  : `${plan.farmsIncluded} farm${plan.farmsIncluded === 1 ? "" : "s"}.`}
              </p>
            )
          )}
        </div>
        {plan && extras.length > 0 && (
          <ul aria-label={`What ${plan.name} includes`} className="grid gap-x-6 gap-y-1.5 text-sm sm:grid-cols-2">
            <li className="flex items-center gap-2 text-fg">
              <Check className="size-4 text-success-fg" aria-hidden /> Batches, stock, expenses, sales, invoices and
              reports
            </li>
            {extras.map((f) => (
              <li key={f} className="flex items-center gap-2 text-fg">
                <Check className="size-4 text-success-fg" aria-hidden /> {FEATURES[f].label}
              </li>
            ))}
          </ul>
        )}
        {price && (
          <div className="-mx-5">
            <PriceTable price={price} caption="Price" />
          </div>
        )}
        {preview ? (
          <Review preview={preview} busy={busy} onConfirm={confirm} onBack={() => setPreview(null)} />
        ) : (
          <div className="flex justify-end">
            {changing ? (
              <Button type="submit" loading={busy} disabled={!price || same}>
                {same ? "That's your plan now" : "Review the change"}
              </Button>
            ) : (
              <Button type="submit" loading={busy} disabled={!price}>
                {price && price.total > 0 ? `Pay ${money(price.total)}` : "Confirm"}
              </Button>
            )}
          </div>
        )}
      </form>
    </Panel>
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
                <td className="num px-5 py-2 text-right text-fg">{money(p.amountKobo)}</td>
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
