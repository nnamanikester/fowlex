"use client";

import * as React from "react";
import { Search, X } from "lucide-react";

import { APPLIES, fromInputDay, naira, terms as dealWords } from "./words";
import { Field, FormAlert } from "@/components/auth";
import { ConfirmSheet } from "@/components/kit/confirm-sheet";
import { done } from "@/components/kit/notify";
import { Input } from "@/components/ui/input";
import { MoneyInput } from "@/components/ui/money-input";
import { Segmented } from "@/components/ui/segmented";
import { useBusinessSearch } from "../../../_components/use-business-search";
import { type AuthError, authRequest } from "@/lib/auth/client";
import { type PriceDeal, type PricePlan, priceOf } from "@/lib/billing/price";
import { cn } from "@/lib/utils";

export type DealTerms = {
  business: { id: string; name: string };
  plan: (PricePlan & { version: number }) | null;
  interval: "monthly" | "yearly";
  farms: number;
  status: string | null;
  current: PriceDeal | null;
  vat: { vatOn: boolean; vatRate: number };
};

type Kind = "percent" | "fixed";
type Applies = "both" | "monthly" | "yearly";

/**
 * Agreeing a deal with one business: find it, choose a percentage off or a fixed price, which
 * payments it's for and how long, and see what it pays before and after, priced as its charges
 * will be (priceOf, VAT included), before confirming with a reason. It replaces any deal it has.
 */
export function AgreeDeal({
  open,
  onClose,
  onDone,
  businessId: preset,
}: {
  open: boolean;
  onClose: () => void;
  onDone: () => void;
  businessId?: string | null;
}) {
  const [q, setQ] = React.useState("");
  const [chosen, setChosen] = React.useState<string | null>(preset ?? null);
  const [loaded, setLoaded] = React.useState<{ id: string; terms: DealTerms } | null>(null);
  const [failure, setFailure] = React.useState<AuthError | null>(null);
  const [kind, setKind] = React.useState<Kind>("percent");
  const [percent, setPercent] = React.useState("");
  const [price, setPrice] = React.useState<number | null>(null);
  const [applies, setApplies] = React.useState<Applies>("both");
  const [starts, setStarts] = React.useState("");
  const [lasts, setLasts] = React.useState<"changed" | "date">("changed");
  const [ends, setEnds] = React.useState("");
  const found = useBusinessSearch(q, { on: open && !chosen });

  React.useEffect(() => {
    if (!chosen) return;
    let live = true;
    authRequest<DealTerms>(`/api/deals/terms?businessId=${chosen}`, "GET")
      .then((t) => {
        if (!live) return;
        setLoaded({ id: chosen, terms: t });
        setFailure(null);
      })
      .catch((e) => live && setFailure(e as AuthError));
    return () => {
      live = false;
    };
  }, [chosen]);

  const t = loaded?.id === chosen ? loaded.terms : null;
  const value = kind === "percent" ? Number(percent) : price;
  const valid =
    kind === "percent"
      ? Number.isInteger(value) && (value as number) >= 1 && (value as number) <= 100
      : typeof value === "number" && value >= 0;
  const deal: PriceDeal | null = valid ? { kind, value: value as number, applies } : null;
  const notReady = !chosen
    ? "Choose the business first."
    : !t
      ? "Loading what it pays…"
      : !valid
        ? kind === "percent"
          ? "Enter a percentage from 1 to 100."
          : "Enter the price for the period."
        : lasts === "date" && !ends
          ? "Choose the day it ends, or until changed."
          : undefined;

  const consequences: React.ReactNode[] = [];
  if (t && deal && t.plan) {
    const now = priceOf({ plan: t.plan, interval: t.interval, farms: t.farms, deal: t.current, settings: t.vat });
    const after = priceOf({ plan: t.plan, interval: t.interval, farms: t.farms, deal, settings: t.vat });
    const per = t.interval === "yearly" ? "a year" : "a month";
    consequences.push(
      after.total === now.total
        ? `${t.business.name} keeps paying ${naira(now.total)} ${per}: this deal isn't for their ${t.interval} payments.`
        : `${t.business.name} pays ${naira(after.total)} ${per} from their next charge, instead of ${naira(now.total)}.`,
    );
  }
  if (t?.current) consequences.push(`It replaces their deal now (${dealWords(t.current)}), which ends at once.`);
  consequences.push("Their owners see it on their billing page; they're told 7 days before it ends.");

  return (
    <ConfirmSheet
      open={open}
      onClose={onClose}
      title="Agree a deal"
      subtitle="A percentage off or a fixed price, for one business."
      consequences={consequences}
      confirmLabel="Agree the deal"
      ready={!notReady}
      notReadyReason={notReady}
      onConfirm={async (reason) => {
        const made = await authRequest<{ id: string }>(`/api/businesses/${chosen}/deal`, "POST", {
          kind,
          value,
          applies,
          ...(starts && { startsAt: fromInputDay(starts) }),
          endsAt: lasts === "date" ? fromInputDay(ends) : null,
          reason,
        });
        done(`Deal agreed with ${t?.business.name ?? "the business"}`);
        void made;
        onDone();
      }}
    >
      <div className="space-y-5">
        {chosen && t ? (
          <div className="flex items-center justify-between gap-3 rounded-xl border border-line bg-surface-subtle px-3 py-2.5">
            <div className="min-w-0">
              <p className="truncate font-semibold text-fg-heading">{t.business.name}</p>
              <p className="text-xs text-fg-muted">
                {t.plan ? `${t.plan.name} v${t.plan.version}` : "No plan"} · {t.interval} · {t.farms}{" "}
                {t.farms === 1 ? "farm" : "farms"}
                {t.current && ` · now ${dealWords(t.current)}`}
              </p>
            </div>
            {!preset && (
              <button
                type="button"
                className="focus-ring rounded-md p-1 text-fg-muted hover:text-fg"
                aria-label="Choose another business"
                onClick={() => {
                  setChosen(null);
                  setQ("");
                }}
              >
                <X className="size-4" aria-hidden />
              </button>
            )}
          </div>
        ) : !chosen ? (
          <Field id="deal-business" label="Business">
            {(a11y) => (
              <div>
                <div className="relative">
                  <Search
                    className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-fg-subtle"
                    aria-hidden
                  />
                  <Input
                    {...a11y}
                    className="pl-9"
                    placeholder="Search by name, owner or email"
                    value={q}
                    onChange={(e) => setQ(e.target.value)}
                  />
                </div>
                {found.length > 0 && (
                  <ul aria-label="Businesses found" className="mt-2 divide-y divide-line rounded-xl border border-line">
                    {found.map((b) => (
                      <li key={b.id}>
                        <button
                          type="button"
                          className="focus-ring w-full px-3 py-2 text-left text-sm font-medium hover:bg-surface-subtle"
                          onClick={() => setChosen(b.id)}
                        >
                          {b.name}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </Field>
        ) : (
          !failure && <div className="h-14 animate-pulse rounded-xl bg-surface-muted" aria-hidden />
        )}
        {failure && <FormAlert title={failure.message} />}

        <Segmented
          label="Kind"
          value={kind}
          onChange={setKind}
          options={[
            { value: "percent", label: "Percentage off" },
            { value: "fixed", label: "Fixed price" },
          ]}
        />
        {kind === "percent" ? (
          <Field id="deal-percent" label="Percent off" hint="From 1 to 100. 100 is free.">
            {(a11y) => (
              <Input
                {...a11y}
                inputMode="numeric"
                value={percent}
                onChange={(e) => setPercent(e.target.value.replace(/\D/g, "").slice(0, 3))}
              />
            )}
          </Field>
        ) : (
          <Field id="deal-price" label="Price for each period" hint="Replaces the plan's price, before VAT.">
            {(a11y) => <MoneyInput {...a11y} group value={price} onChange={setPrice} />}
          </Field>
        )}
        <Segmented
          label="For"
          value={applies}
          onChange={setApplies}
          options={[
            { value: "both", label: "Monthly and yearly" },
            { value: "monthly", label: "Monthly" },
            { value: "yearly", label: "Yearly" },
          ]}
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="deal-starts" label="Starts" hint="Empty: today.">
            {(a11y) => <Input {...a11y} type="date" value={starts} onChange={(e) => setStarts(e.target.value)} />}
          </Field>
          <div className="space-y-2">
            <Segmented
              label="How long"
              value={lasts}
              onChange={setLasts}
              options={[
                { value: "changed", label: "Until changed" },
                { value: "date", label: "Until a date" },
              ]}
            />
            {lasts === "date" && (
              <Field id="deal-ends" label="Ends on">
                {(a11y) => <Input {...a11y} type="date" value={ends} onChange={(e) => setEnds(e.target.value)} />}
              </Field>
            )}
          </div>
        </div>

        {t?.plan && <BeforeAfter terms={t} deal={deal} />}
      </div>
    </ConfirmSheet>
  );
}

/** Each interval's price: the plan's, now (with any deal), and with this one, VAT included. */
export function BeforeAfter({ terms: t, deal }: { terms: DealTerms; deal: PriceDeal | null }) {
  const plan = t.plan as PricePlan;
  const rows = (["monthly", "yearly"] as const).map((interval) => {
    const at = (d: PriceDeal | null) => priceOf({ plan, interval, farms: t.farms, deal: d, settings: t.vat }).total;
    return { interval, base: at(null), now: at(t.current), after: deal ? at(deal) : null };
  });
  return (
    <section aria-label="Before and after" className="overflow-hidden rounded-xl border border-line">
      <table className="w-full text-sm">
        <caption className="bg-surface-subtle px-3 py-2 text-left text-xs font-semibold text-fg-muted">
          What they pay, VAT included{t.vat.vatOn ? ` (${t.vat.vatRate}%)` : ""}
        </caption>
        <thead>
          <tr className="border-y border-line text-xs text-fg-muted">
            <th scope="col" className="px-3 py-2 text-left font-medium">
              Paying
            </th>
            <th scope="col" className="px-3 py-2 text-right font-medium">
              No deal
            </th>
            <th scope="col" className="px-3 py-2 text-right font-medium">
              Now
            </th>
            <th scope="col" className="px-3 py-2 text-right font-semibold text-fg">
              With this deal
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {rows.map((r) => (
            <tr key={r.interval} className={cn(r.interval === t.interval && "bg-brand-subtle/40")}>
              <th scope="row" className="px-3 py-2 text-left font-medium text-fg">
                {r.interval === "monthly" ? "Monthly" : "Yearly"}
                {r.interval === t.interval && (
                  <span className="block text-xs font-normal text-fg-muted">How they pay</span>
                )}
              </th>
              <td className="num px-3 py-2 text-right text-fg-muted">{naira(r.base)}</td>
              <td className="num px-3 py-2 text-right">{naira(r.now)}</td>
              <td className="num px-3 py-2 text-right font-semibold text-fg-heading">
                {r.after === null ? "–" : naira(r.after)}
                {r.after !== null && r.after !== r.now && (
                  <span
                    className={cn("block text-xs font-normal", r.after < r.now ? "text-success-fg" : "text-warning-fg")}
                  >
                    {r.after < r.now ? `${naira(r.now - r.after)} less` : `${naira(r.after - r.now)} more`}
                  </span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {deal && deal.applies !== "both" && (
        <p className="border-t border-line px-3 py-2 text-xs text-fg-muted">{APPLIES[deal.applies]} only.</p>
      )}
    </section>
  );
}
