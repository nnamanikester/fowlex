"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Check, Sparkles } from "lucide-react";

import type { BillingPageData, ChangePreviewData, PlanChoiceData } from "./billing-page";
import { FormAlert } from "@/components/auth";
import { Panel } from "@/components/kit";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Segmented } from "@/components/ui/segmented";
import { Stepper } from "@/components/ui/stepper";
import { asProblem, authRequest } from "@/lib/auth/client";
import { type Price, priceOf } from "@/lib/billing/price";
import { addsOver, planUnlocking, recommend, unitsOf, type Usage, usageLevel } from "@/lib/billing/recommend";
import type { Interval } from "@/lib/billing/status";
import { formatNaira } from "@/lib/money";
import { withFee } from "@/lib/paystack/fees";
import { FEATURES, type FeatureKey, LIMITS, type LimitKey } from "@/lib/plans/features";
import { cn } from "@/lib/utils";

const day = (iso: string) =>
  new Intl.DateTimeFormat("en-NG", { dateStyle: "medium", timeZone: "Africa/Lagos" }).format(new Date(iso));
export const money = (kobo: number) => formatNaira(kobo).replace(/\.00$/, "");

/** Whether a plan bills farms beyond those it includes (and so has a farms stepper). */
const sellsFarms = (p: Pick<PlanChoiceData, "extraFarmKobo" | "farmsIncluded">) =>
  p.extraFarmKobo != null && p.farmsIncluded != null;

// ——— Usage against the plan's limits ———

/** A limit in a few words: "unlimited", "15 people", "40". */
export const limitText = (key: LimitKey, n: number | null) =>
  n == null ? "unlimited" : key === "team" ? unitsOf("team", n) : n.toLocaleString("en-NG");

/**
 * How much of a limit is used: "3 of 5"; farms against those the plan includes when it sells
 * more ("1 of 5 included", the price of each one more beneath); "6 · unlimited" with no limit.
 */
export function usageText(u: Usage, plan: Pick<PlanChoiceData, "farmsIncluded" | "extraFarmKobo"> | null) {
  if (u.limit != null) return `${u.used} of ${u.limit}`;
  if (u.key === "farms" && plan?.farmsIncluded != null)
    return `${u.used} of ${plan.farmsIncluded} included${
      plan.extraFarmKobo != null ? ` · + ${money(plan.extraFarmKobo)} each more` : ""
    }`;
  return `${u.used} · unlimited`;
}

/**
 * How much of each limit the business uses, as meters, with a calm nudge when one is near or at its
 * limit (and which plan has room).
 */
export function UsageMeters({
  usage,
  nudge,
  plan = null,
}: {
  usage: Usage[];
  nudge: string | null;
  /** The plan it's on: its farms are counted against those it includes, when it sells more. */
  plan?: Pick<PlanChoiceData, "farmsIncluded" | "extraFarmKobo"> | null;
}) {
  const shown = usage.filter((u) => u.limit != null || u.used > 0);
  if (!shown.length) return null;
  return (
    <div className="border-t border-line px-5 py-4">
      <ul aria-label="What you use" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {shown.map((u) => {
          const level = usageLevel(u);
          const share = u.limit ? Math.min(100, Math.round((u.used / u.limit) * 100)) : 0;
          return (
            <li key={u.key} className="space-y-1.5">
              <div className="flex items-baseline justify-between gap-2 text-sm">
                <span className="text-fg-muted">{LIMITS[u.key].label}</span>
                <span className={cn("num font-semibold", level === "ok" ? "text-fg" : "text-warning-fg")}>
                  {usageText(u, plan)}
                </span>
              </div>
              {u.limit != null && (
                <div
                  role="meter"
                  aria-label={LIMITS[u.key].label}
                  aria-valuemin={0}
                  aria-valuemax={u.limit}
                  aria-valuenow={Math.min(u.used, u.limit)}
                  className="h-1.5 overflow-hidden rounded-full bg-surface-muted"
                >
                  <div
                    className={cn("h-full rounded-full", level === "ok" ? "bg-brand" : "bg-warning")}
                    style={{ width: `${share}%` }}
                  />
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {nudge && (
        <p role="note" className="mt-3 text-sm text-warning-fg">
          {nudge}
        </p>
      )}
    </div>
  );
}

// ——— The plans, side by side ———

type Choice = { plan: PlanChoiceData; interval: Interval };

/**
 * The plans as cards, cheapest first, for monthly or yearly: the business's own marked "Your plan",
 * the one that fits it best "Recommended" (with why, from its own use), each with its price and
 * what it adds over the plan it's on, and one clear action. Choosing one opens the confirm step.
 */
export function Plans({ data, feature }: { data: BillingPageData; feature: FeatureKey | null }) {
  const sub = data.subscription;
  const currentKey = currentPlanKey(data);
  const current = data.plans.find((p) => p.key === currentKey) ?? null;
  const [interval, setPeriod] = React.useState<Interval>(sub?.interval ?? "monthly");
  const [chosen, setChosen] = React.useState<Choice | null>(null);
  const [done, setDone] = React.useState<string | null>(null);
  const confirmRef = React.useRef<HTMLDivElement>(null);

  const ladder = [...data.plans].sort((a, b) => a.monthlyKobo - b.monthlyKobo);
  const usage = data.usage ?? [];
  const has = data.features ?? [];
  const rec = recommend({ plans: ladder, current: currentKey, usage, feature, has });
  const unlocking = planUnlocking(ladder, currentKey, feature, has);
  const farmsFor = (p: PlanChoiceData) =>
    p.key === currentKey
      ? (sub?.farmsPaidFor ?? 1)
      : sellsFarms(p)
        ? Math.max(p.farmsIncluded!, data.activeFarms)
        : (p.farmsIncluded ?? 1);
  const priceFor = (p: PlanChoiceData, i: Interval, farms = farmsFor(p)) =>
    priceOf({ plan: p, interval: i, farms, deal: data.deal, settings: data.settings });
  const saving = Math.max(
    0,
    ...ladder.filter((p) => p.monthlyKobo > 0).map((p) => Math.round((1 - p.yearlyKobo / (p.monthlyKobo * 12)) * 100)),
  );

  const choose = (choice: Choice) => {
    setDone(null);
    setChosen(choice);
    requestAnimationFrame(() => confirmRef.current?.scrollIntoView?.({ behavior: "smooth", block: "start" }));
  };

  return (
    <Panel
      label="Plans"
      title="Plans"
      description="Pay monthly, or yearly for less. Pay by card or bank transfer, on Paystack."
      flush
    >
      <div className="px-4 pt-4 sm:px-5">
        <Segmented
          label="How often you pay"
          size="sm"
          value={interval}
          onChange={(v) => {
            setPeriod(v);
            setChosen(null);
          }}
          options={[
            { value: "monthly", label: "Monthly" },
            { value: "yearly", label: saving > 0 ? `Yearly, save ${saving}%` : "Yearly" },
          ]}
        />
      </div>
      {done && (
        <p
          role="status"
          className="mx-4 mt-4 rounded-lg border sm:mx-5 border-success-line bg-success-subtle px-4 py-3 text-sm text-success-fg"
        >
          {done}
        </p>
      )}
      <ul aria-label="Plans to choose from" className="grid gap-3 p-3 sm:gap-4 sm:p-5 md:grid-cols-2 xl:grid-cols-3">
        {ladder.map((plan) => (
          <PlanCard
            key={plan.key}
            plan={plan}
            data={data}
            interval={interval}
            current={current}
            price={priceFor(plan, interval)}
            monthly={priceFor(plan, "monthly")}
            recommended={rec?.key === plan.key ? rec.reason : null}
            unlocks={unlocking?.key === plan.key && rec?.key !== plan.key ? feature : null}
            onChoose={() => choose({ plan, interval })}
            onFarms={() => choose({ plan, interval })}
          />
        ))}
      </ul>
      <div ref={confirmRef}>
        {chosen && (
          <Confirm
            key={`${chosen.plan.key}-${chosen.interval}`}
            data={data}
            choice={chosen}
            current={current}
            startFarms={farmsFor(chosen.plan)}
            priceFor={priceFor}
            onBack={() => setChosen(null)}
            onDone={(note) => {
              setChosen(null);
              setDone(note);
            }}
          />
        )}
      </div>
    </Panel>
  );
}

function PlanCard({
  plan,
  data,
  interval,
  current,
  price,
  monthly,
  recommended,
  unlocks,
  onChoose,
  onFarms,
}: {
  plan: PlanChoiceData;
  data: BillingPageData;
  interval: Interval;
  current: PlanChoiceData | null;
  price: Price;
  monthly: Price;
  recommended: string | null;
  unlocks: FeatureKey | null;
  onChoose: () => void;
  onFarms: () => void;
}) {
  const sub = data.subscription;
  const isCurrent = !!current && plan.key === current.key;
  // A trial that's over, or waiting for its card, only reads: its own plan is there to pay for.
  const running = (sub?.status === "active" || sub?.status === "trialing") && !data.readOnly;
  const higher = !current || plan.monthlyKobo > current.monthlyKobo;
  const adds = addsOver(plan, current);
  const covered = price.afterDeal === 0 && price.base > 0;

  let action: { label: string; variant: "primary" | "secondary" | "link"; disabled?: boolean };
  if (isCurrent && sub && interval !== sub.interval) {
    const yearSaves = monthly.afterDeal * 12 - price.afterDeal;
    action =
      interval === "yearly"
        ? {
            label: yearSaves > 0 ? `Switch to yearly — save ${money(yearSaves)}` : "Switch to yearly",
            variant: "primary",
          }
        : { label: "Switch to monthly", variant: "secondary" };
  } else if (isCurrent && (running || !sub))
    action = { label: "Your current plan", variant: "secondary", disabled: true };
  else if (isCurrent) action = { label: `Pay for ${plan.name}`, variant: "primary" };
  else if (!current) action = { label: `Choose ${plan.name}`, variant: recommended ? "primary" : "secondary" };
  else if (higher) action = { label: `Upgrade to ${plan.name}`, variant: recommended ? "primary" : "secondary" };
  else action = { label: "Downgrade", variant: "link" };

  return (
    <li
      aria-label={plan.name}
      className={cn(
        "flex flex-col rounded-xl border bg-surface p-4",
        recommended ? "border-brand shadow-card ring-1 ring-brand" : isCurrent ? "border-line-strong" : "border-line",
      )}
    >
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-base font-bold text-fg-heading">{plan.name}</h3>
        {isCurrent && <Badge tone="neutral">Your plan</Badge>}
        {recommended && (
          <Badge tone="info">
            <Sparkles className="mr-1 inline size-3" aria-hidden />
            Recommended
          </Badge>
        )}
        {unlocks && <Badge tone="info">Unlocks {FEATURES[unlocks].label}</Badge>}
      </div>
      {recommended && <p className="mt-1 text-sm text-brand-fg">{recommended}</p>}
      <p className="mt-3">
        <span className="num text-2xl font-bold text-fg-heading">{money(price.base)}</span>
        <span className="text-sm text-fg-muted"> / {interval === "yearly" ? "year" : "month"}</span>
        {price.vatRate > 0 && <span className="block text-xs text-fg-subtle">+ VAT</span>}
      </p>
      {covered ? (
        <p className="mt-1 text-sm font-semibold text-success-fg">Covered by your deal — ₦0</p>
      ) : (
        price.discount !== 0 && (
          <p className="mt-1 text-sm font-semibold text-success-fg">{money(price.afterDeal)} with your deal</p>
        )
      )}
      <p className="mt-1 text-xs text-fg-subtle">
        {plan.farmsIncluded == null
          ? "Any number of farms"
          : `${unitsOf("farms", Math.max(plan.farmsIncluded, price.farms))} included${sellsFarms(plan) ? `, ${money(plan.extraFarmKobo!)} a month for each one more` : ""}`}
      </p>
      <div className="mt-3 flex-1 text-sm">
        {current && higher && !isCurrent ? (
          <>
            <p className="text-fg-muted">Everything in {current.name}, plus:</p>
            <ul className="mt-1.5 space-y-1">
              {adds.features.map((f) => (
                <li key={f} className="flex items-start gap-2 text-fg">
                  <Check className="mt-0.5 size-4 shrink-0 text-success-fg" aria-hidden /> {FEATURES[f].label}
                </li>
              ))}
              {adds.limits.map((l) => (
                <li key={l.key} className="flex items-start gap-2 text-fg">
                  <Check className="mt-0.5 size-4 shrink-0 text-success-fg" aria-hidden />
                  {l.to == null
                    ? `No limit on ${LIMITS[l.key as LimitKey].label.toLowerCase()}`
                    : `${LIMITS[l.key as LimitKey].label}: up to ${l.to}`}
                </li>
              ))}
            </ul>
          </>
        ) : (
          <p className="text-fg-muted">{plan.description}</p>
        )}
      </div>
      <div className="mt-4 flex flex-col gap-2">
        <Button
          variant={action.variant}
          size={action.variant === "link" ? "sm" : "md"}
          disabled={action.disabled}
          onClick={onChoose}
          fullWidth={action.variant !== "link"}
        >
          {action.label}
        </Button>
        {isCurrent && running && action.disabled && sellsFarms(plan) && (
          <Button variant="ghost" size="sm" onClick={onFarms}>
            Change farms
          </Button>
        )}
      </div>
    </li>
  );
}

// ——— Confirming a choice ———

/**
 * What a choice costs and changes, before it's made: the price each period (priceOf), what's due
 * today (the prorated difference for a running subscription, from the server's preview; the full
 * price at checkout otherwise; "Covered by your deal — ₦0" under a 100% deal), and what changes,
 * with what switches off on a downgrade and the farms to close. Farms are chosen here when the plan
 * sells extra ones.
 */
function Confirm({
  data,
  choice,
  current,
  startFarms,
  priceFor,
  onBack,
  onDone,
}: {
  data: BillingPageData;
  choice: Choice;
  current: PlanChoiceData | null;
  startFarms: number;
  priceFor: (p: PlanChoiceData, i: Interval, farms?: number) => Price;
  onBack: () => void;
  onDone: (note: string) => void;
}) {
  const router = useRouter();
  const { plan, interval } = choice;
  const sub = data.subscription;
  const changing = sub?.status === "active";
  const [farms, setFarms] = React.useState(Math.max(1, startFarms));
  const [answer, setAnswer] = React.useState<{
    key: string;
    preview: ChangePreviewData | null;
    error: string | null;
  } | null>(null);
  const [close, setClose] = React.useState<string[]>([]);
  const [busy, setBusy] = React.useState(false);
  const [failed, setFailed] = React.useState<string | null>(null);
  const price = priceFor(plan, interval, farms);
  const unchanged =
    !!current && !!sub && plan.key === current.key && interval === sub.interval && farms === (sub.farmsPaidFor ?? 1);
  const asked = `${plan.key}|${interval}|${farms}`;

  // A running subscription's change is worked out on the server (prorated, or at the renewal).
  React.useEffect(() => {
    if (!changing || unchanged) return;
    let live = true;
    authRequest<{ preview: ChangePreviewData }>("/api/billing/change", "POST", {
      plan: plan.key,
      interval,
      farms,
      preview: true,
    })
      .then((r) => live && setAnswer({ key: asked, preview: r.preview, error: null }))
      .catch((error) => live && setAnswer({ key: asked, preview: null, error: asProblem(error).message }));
    return () => {
      live = false;
    };
  }, [changing, unchanged, plan.key, interval, farms, asked]);
  const fresh = answer?.key === asked ? answer : null;
  const preview = fresh?.preview ?? null;
  const loading = changing && !unchanged && !fresh;
  const problem = failed ?? fresh?.error ?? null;

  const dueToday = changing ? (preview?.charge?.total ?? 0) : price.total;
  // Paystack's fee, added at its checkout when Fowlex's Paystack passes it on to the payer.
  const fee =
    data.paystackFee && dueToday > 0
      ? withFee(dueToday, data.paystackFee.region, data.paystackFee.schedule) - dueToday
      : 0;
  const covered = price.base > 0 && price.total === 0;
  const mustClose = preview?.mustClose ?? 0;
  const lost = preview && (preview.lose.features.length > 0 || preview.lose.limits.length > 0);
  const title =
    current && plan.key === current.key
      ? interval !== sub?.interval
        ? `Switch to ${interval}`
        : changing
          ? "Change your farms"
          : `Pay for ${plan.name}`
      : !current || plan.monthlyKobo > current.monthlyKobo
        ? `${current ? "Upgrade" : "Move"} to ${plan.name}`
        : `Downgrade to ${plan.name}`;

  const go = async () => {
    setBusy(true);
    setFailed(null);
    try {
      const result = changing
        ? await authRequest<{ url?: string; done?: string; effectiveAt?: string }>("/api/billing/change", "POST", {
            plan: plan.key,
            interval,
            farms,
            closeFarmIds: close,
          })
        : await authRequest<{ url?: string; paid?: boolean }>("/api/billing/checkout", "POST", {
            plan: plan.key,
            interval,
            farms,
          });
      if (result.url) {
        window.location.assign(result.url);
        return;
      }
      const at = (result as { effectiveAt?: string }).effectiveAt;
      onDone(
        (result as { done?: string }).done === "at_renewal" && at
          ? `Done. ${plan.name} starts on ${day(at)}; until then nothing changes.`
          : dueToday === 0 && covered
            ? `Done: you're on ${plan.name}, ${interval}. Covered by your deal — nothing to pay.`
            : `Done: you're on ${plan.name}, ${interval}.`,
      );
      router.refresh();
    } catch (error) {
      setFailed(asProblem(error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-label="Confirm the change" className="space-y-4 border-t border-line px-5 py-5">
      <h3 className="text-base font-bold text-fg-heading">{title}</h3>
      {problem && <FormAlert title={problem} />}
      {sellsFarms(plan) && (
        <div className="flex flex-wrap items-center gap-3">
          <label htmlFor="billing-farms" className="text-sm font-semibold text-fg">
            Farms
          </label>
          <Stepper id="billing-farms" label="Farms" value={farms} onChange={setFarms} min={1} max={500} />
          <span className="text-xs text-fg-subtle">
            {plan.farmsIncluded} included; {money(plan.extraFarmKobo!)} a month for each one more.
          </span>
        </div>
      )}
      <PriceLines price={price} caption={`${plan.name}, ${interval}`} />
      <div className="flex items-baseline justify-between rounded-lg bg-surface-subtle px-4 py-3">
        <span className="text-sm font-semibold text-fg">Due today</span>
        <span className="num text-lg font-bold text-fg-heading">
          {loading ? "…" : covered && dueToday === 0 ? "Covered by your deal — ₦0" : money(dueToday)}
        </span>
      </div>
      {fee > 0 && !loading && (
        <p className="text-sm text-fg-muted">
          {changing
            ? `Paid at Paystack's checkout, Paystack's fee of ${money(fee)} is added: ${money(dueToday + fee)} in all.`
            : `Paystack's fee of ${money(fee)} is added when you pay: ${money(dueToday + fee)} in all.`}
        </p>
      )}
      <WhatChanges data={data} plan={plan} interval={interval} preview={preview} changing={changing} />
      {preview?.charge && preview.charge.total > 0 && <PriceLines price={preview.charge} caption="Due today" />}
      {lost && (
        <div className="text-sm">
          <p className="font-semibold text-fg">What switches off on {day(preview!.effectiveAt)}</p>
          <ul aria-label="What switches off" className="mt-1 list-disc space-y-0.5 pl-5 text-fg-muted">
            {preview!.lose.features.map((f) => (
              <li key={f.key}>{f.label}</li>
            ))}
            {preview!.lose.limits.map((l) => (
              <li key={l.key}>
                {LIMITS[l.key as LimitKey]?.label ?? l.key}: {limitText(l.key as LimitKey, l.from)} →{" "}
                {limitText(l.key as LimitKey, l.to)}
              </li>
            ))}
          </ul>
        </div>
      )}
      {mustClose > 0 && (
        <fieldset className="text-sm">
          <legend className="font-semibold text-fg">
            {plan.name} allows {preview!.allowedFarms} open farm{preview!.allowedFarms === 1 ? "" : "s"}. Choose{" "}
            {mustClose} to close
          </legend>
          <p className="mt-1 text-fg-muted">A closed farm keeps its history, and can be opened again later.</p>
          <div className="mt-2 space-y-1.5">
            {preview!.openFarms.map((f) => (
              <label key={f.id} className="flex min-h-9 items-center gap-2 text-fg">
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
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button variant="ghost" onClick={onBack} disabled={busy}>
          Back
        </Button>
        <Button
          loading={busy}
          disabled={unchanged || loading || (changing && !preview) || close.length < mustClose}
          onClick={go}
        >
          {unchanged
            ? "Your current plan"
            : dueToday > 0
              ? `Pay ${money(dueToday)}`
              : covered
                ? "Confirm — covered by your deal"
                : "Confirm the change"}
        </Button>
      </div>
    </section>
  );
}

/** In plain words, what happens when it's confirmed. */
function WhatChanges({
  data,
  plan,
  interval,
  preview,
  changing,
}: {
  data: BillingPageData;
  plan: PlanChoiceData;
  interval: Interval;
  preview: ChangePreviewData | null;
  changing: boolean;
}) {
  let text: string;
  if (!changing) text = `You pay now, and ${plan.name} starts today, ${interval}.`;
  else if (!preview) return null;
  else if (preview.kind === "now")
    text = `${plan.name} starts now. You pay the difference for the ${preview.daysLeft} days left in this period, then the full price at each renewal.`;
  else if (preview.kind === "yearly_now")
    text = "A new year starts today, less the days of this month you've paid for and not used.";
  else if (preview.kind === "trial") text = `Your trial carries on with ${plan.name}. Nothing is charged now.`;
  else
    text = `${plan.name} starts on ${day(preview.effectiveAt)}. Until then everything stays as it is, and nothing is refunded.`;
  return (
    <p className="text-sm text-fg">
      {text}
      {data.deal && " Your deal counts in these prices."}
    </p>
  );
}

function PriceLines({ price, caption }: { price: Price; caption: string }) {
  return (
    <table className="w-full text-sm">
      <caption className="sr-only">{caption}</caption>
      <tbody className="divide-y divide-line">
        {price.lines.map((line) => (
          <tr key={line.kind}>
            <th scope="row" className="py-1.5 text-left font-normal text-fg-muted">
              {line.label}
            </th>
            <td className="num py-1.5 text-right text-fg">{money(line.amount)}</td>
          </tr>
        ))}
        <tr>
          <th scope="row" className="py-1.5 text-left font-semibold text-fg">
            Total
          </th>
          <td className="num py-1.5 text-right font-bold text-fg-heading">{money(price.total)}</td>
        </tr>
      </tbody>
    </table>
  );
}

/** The nudge under the meters: the recommendation's reason, when it's about a limit. */
export function limitNudge(data: BillingPageData, feature: FeatureKey | null) {
  const usage = data.usage ?? [];
  if (!usage.some((u) => usageLevel(u) !== "ok")) return null;
  const rec = recommend({ plans: data.plans, current: currentPlanKey(data), usage, feature, has: data.features ?? [] });
  return rec && !rec.unlocks && !rec.reason.startsWith("The next step") ? rec.reason : null;
}

/** The plan the business is on: its subscription's, or Business.planId's; null when it has none yet. */
export const currentPlanKey = (data: BillingPageData) =>
  data.plan && (data.subscription || data.onPlan) ? data.plan.key : null;
