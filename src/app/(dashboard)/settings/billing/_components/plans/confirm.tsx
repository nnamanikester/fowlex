"use client";

import * as React from "react";
import { useRouter } from "next/navigation";

import type { BillingPageData, ChangePreviewData, PlanChoiceData } from "../billing-page";
import { FormAlert } from "@/components/auth";
import { Button } from "@/components/ui/button";
import { Stepper } from "@/components/ui/stepper";
import { asProblem, authRequest } from "@/lib/auth/client";
import { type Price } from "@/lib/billing/price";
import type { Interval } from "@/lib/billing/status";
import { withFee } from "@/lib/paystack/fees";
import { LIMITS, type LimitKey } from "@/lib/plans/features";

import { day, limitText, money, sellsFarms } from "./helpers";
import { type Choice } from "./plans";
import { PriceLines } from "./price-lines";
import { WhatChanges } from "./what-changes";
import { WHY } from "@/lib/offline/online-only";

// ——— Confirming a choice ———

/**
 * What a choice costs and changes, before it's made: the price each period (priceOf), what's due
 * today (the prorated difference for a running subscription, from the server's preview; the full
 * price at checkout otherwise; "Covered by your deal — ₦0" under a 100% deal), and what changes,
 * with what switches off on a downgrade and the farms to close. Farms are chosen here when the plan
 * sells extra ones.
 */
export function Confirm({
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
          needsSignal={WHY.money}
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
