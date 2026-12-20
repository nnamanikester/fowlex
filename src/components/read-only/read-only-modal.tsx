"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Eye, Sparkles } from "lucide-react";

import { FormAlert } from "@/components/auth/form-alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { Segmented } from "@/components/ui/segmented";
import { asProblem, authRequest } from "@/lib/auth/client";
import type { ReadOnlyOffer } from "@/lib/billing/offer";
import { priceOf } from "@/lib/billing/price";
import { recommend } from "@/lib/billing/recommend";
import { type Interval, READ_ONLY_REASONS } from "@/lib/billing/status";
import { formatNaira } from "@/lib/money";
import { CanChangeProvider } from "@/lib/read-only";
import { cn } from "@/lib/utils";

/** Where everything about the plan is, and where Paystack brings an owner back to. */
const BILLING_PAGE = "/settings/billing";

const money = (kobo: number) => formatNaira(kobo).replace(/\.00$/, "");

type Plan = ReadOnlyOffer["plans"][number];

/** The modal's own buttons work: paying is what a read-only business may still do. */
const OPEN = { canChange: true, blocked: () => undefined };

/**
 * What a read-only business sees on each page, and again when it taps something that would change
 * a record: what happened, in one line; that nothing is lost; and the plans as the billing page
 * shows them (the one recommend() picks marked), each with one button: pay for it (Paystack's
 * checkout), or add a card when the trial is only waiting for one. Staff who can't pay are asked
 * to tell the owner. It closes, and the app stays views only.
 */
export function ReadOnlyModal({
  offer,
  canPay,
  open,
  asked,
  onClose,
}: {
  offer: ReadOnlyOffer;
  canPay: boolean;
  open: boolean;
  /** Opened by a tap on something that changes a record. */
  asked: boolean;
  onClose: () => void;
}) {
  const router = useRouter();
  const [interval, setPeriod] = React.useState<Interval>(offer.interval);
  const [busy, setBusy] = React.useState<string | null>(null);
  const [problem, setProblem] = React.useState<string | null>(null);

  const ladder = [...offer.plans].sort((a, b) => a.monthlyKobo - b.monthlyKobo);
  // The billing page's pick; on the top plan there's nothing above it, so its own plan, to carry on.
  const rec =
    recommend({ plans: ladder, current: offer.current, usage: offer.usage, has: offer.features }) ??
    (offer.current ? { key: offer.current, reason: "Your plan: everything carries on just as it was." } : null);
  const farmsFor = (p: Plan) =>
    p.key === offer.current
      ? offer.farmsPaidFor
      : p.extraFarmKobo != null && p.farmsIncluded != null
        ? Math.max(p.farmsIncluded, offer.activeFarms)
        : (p.farmsIncluded ?? 1);
  const priceFor = (p: Plan) =>
    priceOf({ plan: p, interval, farms: farmsFor(p), deal: offer.deal, settings: offer.settings });
  const saving = Math.max(
    0,
    ...ladder.filter((p) => p.monthlyKobo > 0).map((p) => Math.round((1 - p.yearlyKobo / (p.monthlyKobo * 12)) * 100)),
  );
  // A trial waiting for its card starts when the card is added: no payment yet.
  const cardFor = (p: Plan) => offer.reason === "no_card" && p.key === offer.current;

  const pay = async (p: Plan) => {
    setBusy(p.key);
    setProblem(null);
    try {
      const result = cardFor(p)
        ? await authRequest<{ url: string }>("/api/billing/card", "POST", {})
        : await authRequest<{ url?: string; paid?: boolean }>("/api/billing/checkout", "POST", {
            plan: p.key,
            interval,
            farms: farmsFor(p),
          });
      if (result.url) return window.location.assign(result.url);
      // Nothing to pay (a deal): it's on at once.
      onClose();
      router.refresh();
    } catch (error) {
      setProblem(asProblem(error).message);
    }
    setBusy(null);
  };

  return (
    <Modal open={open} onClose={onClose} title="Fowlex is read-only for now">
      <CanChangeProvider value={OPEN}>
        <div className="space-y-4">
          {asked && (
            <p
              role="note"
              className="flex items-start gap-2 rounded-lg border border-info-line bg-info-subtle px-3 py-2 text-sm text-info-fg"
            >
              <Eye className="mt-0.5 size-4 shrink-0" aria-hidden />
              That would change your records, so it waits until the subscription is paid.
            </p>
          )}
          <div>
            <p className="text-base font-semibold text-fg-heading">{READ_ONLY_REASONS[offer.reason]}</p>
            <p className="mt-1 text-sm text-fg-muted">
              Everything you recorded is safe, and you can still look at it and export it.{" "}
              {canPay
                ? "Choose a plan and everything works again at once."
                : "When an owner pays, everything works again at once."}
            </p>
          </div>
          {problem && <FormAlert title={problem} />}
          <Segmented
            label="How often you pay"
            size="sm"
            value={interval}
            onChange={setPeriod}
            options={[
              { value: "monthly", label: "Monthly" },
              { value: "yearly", label: saving > 0 ? `Yearly, save ${saving}%` : "Yearly" },
            ]}
          />
          <ul aria-label="Plans" className="space-y-2.5">
            {ladder.map((p) => {
              const price = priceFor(p);
              const recommended = rec?.key === p.key;
              return (
                <li
                  key={p.key}
                  aria-label={p.name}
                  className={cn(
                    "rounded-xl border bg-surface p-3.5",
                    recommended ? "border-brand ring-1 ring-brand" : "border-line",
                  )}
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-[15px] font-bold text-fg-heading">{p.name}</h3>
                    {p.key === offer.current && <Badge tone="neutral">Your plan</Badge>}
                    {recommended && (
                      <Badge tone="info">
                        <Sparkles className="mr-1 inline size-3" aria-hidden />
                        Recommended
                      </Badge>
                    )}
                    <span className="ml-auto text-right">
                      <span className="num text-lg font-bold text-fg-heading">{money(price.afterDeal)}</span>
                      <span className="text-xs text-fg-muted"> / {interval === "yearly" ? "year" : "month"}</span>
                    </span>
                  </div>
                  <p className="mt-1 text-sm text-fg-muted">{recommended ? rec.reason : p.description}</p>
                  <div className="mt-3">
                    {canPay ? (
                      <Button
                        size="sm"
                        fullWidth
                        variant={recommended || cardFor(p) ? "primary" : "secondary"}
                        loading={busy === p.key}
                        disabled={!!busy && busy !== p.key}
                        onClick={() => void pay(p)}
                      >
                        {cardFor(p)
                          ? "Add a card"
                          : price.total === 0
                            ? `Start ${p.name}, covered by your deal`
                            : `Pay ${money(price.total)} for ${p.name}`}
                      </Button>
                    ) : (
                      <p className="rounded-lg bg-surface-subtle px-3 py-2 text-center text-sm font-medium text-fg-muted">
                        Ask the owner to upgrade
                      </p>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-between">
            <Button variant="ghost" onClick={onClose}>
              Keep looking around
            </Button>
            {canPay && (
              <Link
                href={BILLING_PAGE}
                onClick={onClose}
                className="focus-ring rounded text-center text-sm font-semibold text-brand-fg underline-offset-4 hover:underline"
              >
                Compare the plans in full
              </Link>
            )}
          </div>
          {offer.settings.vatOn && offer.settings.vatRate > 0 && (
            <p className="text-xs text-fg-subtle">
              Prices are before VAT{canPay ? "; each button shows what you pay, VAT included." : "."}
            </p>
          )}
        </div>
      </CanChangeProvider>
    </Modal>
  );
}
