"use client";

import * as React from "react";
import Link from "next/link";
import { ExternalLink } from "lucide-react";

import { FormAlert } from "@/components/auth";
import { DetailSkeleton } from "@/components/kit/skeletons";
import { Timeline } from "@/components/kit/timeline";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { buttonClasses } from "@/components/ui/button-classes";
import { Sheet } from "@/components/ui/sheet";
import {
  type AdminPayment,
  type ManagedSubscription,
  SubscriptionAdmin,
} from "../../businesses/_components/subscription-admin";
import { type AuthError, authRequest } from "@/lib/auth/client";
import { formatNaira } from "@/lib/money";
import { counted } from "@/lib/words";

type Panel = {
  business: string | null;
  subscription:
    | (ManagedSubscription & {
        currentPeriodEnd: string | null;
        cancelAtPeriodEnd: boolean;
        card: { last4: string; brand: string } | null;
      })
    | null;
  plan: { name: string; version: number } | null;
  plans: { key: string; name: string }[];
  payments: AdminPayment[];
  deal: { kind: string; value: number; endsAt: string | null } | null;
  monthlyKobo: number;
  upcoming: {
    at: string;
    plan: string;
    interval: string;
    farms: number;
    totalKobo: number;
    lines: { label: string; amount: number }[];
  } | null;
  invoices: { id: string; number: string; totalKobo: number; issuedAt: string }[];
  history: { id: string; at: string; title: string; reason: string; actor: string }[];
};
const STATUS: Record<string, { label: string; tone: BadgeTone }> = {
  active: { label: "Active", tone: "success" },
  trialing: { label: "Trialing", tone: "info" },
  past_due: { label: "Past due", tone: "warning" },
  grace: { label: "Grace", tone: "warning" },
  read_only: { label: "Read-only", tone: "danger" },
  cancelled: { label: "Cancelled", tone: "neutral" },
};
const PAY: Record<string, BadgeTone> = { success: "success", failed: "danger", refunded: "neutral", pending: "info" };
const naira = (kobo: number) => formatNaira(kobo).replace(/\.00$/, "");
const day = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleDateString("en-GB", {
        day: "numeric",
        month: "short",
        year: "numeric",
        timeZone: "Africa/Lagos",
      })
    : "–";

/**
 * One subscription beside the desk (the subscriptions redo): its status, its next charge priced as
 * it'll be charged (with its parts), the facts, every change staff may make (plan, dates, free
 * months, pause, cancel, refunds), its payments and invoices, and its history.
 */
export function SubscriptionPanel({
  businessId,
  onClose,
  canChange,
  canRefund,
  canCheck,
  onChanged,
}: {
  businessId: string | null;
  onClose: () => void;
  canChange: boolean;
  canRefund: boolean;
  canCheck: boolean;
  onChanged: () => void;
}) {
  const [data, setData] = React.useState<{ id: string; panel: Panel } | null>(null);
  const [failure, setFailure] = React.useState<AuthError | null>(null);
  const [turn, setTurn] = React.useState(0);
  React.useEffect(() => {
    if (!businessId) return;
    let live = true;
    authRequest<Panel>(`/api/subscriptions/${businessId}`, "GET")
      .then((panel) => {
        if (!live) return;
        setData({ id: businessId, panel });
        setFailure(null);
      })
      .catch((e) => live && setFailure(e as AuthError));
    return () => {
      live = false;
    };
  }, [businessId, turn]);

  const p = data?.id === businessId ? data.panel : null;
  const sub = p?.subscription;
  return (
    <Sheet
      open={!!businessId}
      onClose={onClose}
      title={p?.business ?? "Subscription"}
      subtitle={
        sub && (
          <span className="flex flex-wrap items-center gap-1.5">
            <Badge tone={STATUS[sub.status]?.tone ?? "neutral"}>{STATUS[sub.status]?.label ?? sub.status}</Badge>
            {sub.pausedAt && <Badge>Paused</Badge>}
            {p?.plan && (
              <span>
                {p.plan.name} v{p.plan.version} · {sub.interval} · {counted(sub.farmsPaidFor, "farm")}
              </span>
            )}
          </span>
        )
      }
    >
      {failure ? (
        <FormAlert title={failure.message} />
      ) : !p ? (
        <DetailSkeleton />
      ) : (
        <div className="space-y-6">
          <Link href={`/businesses/${businessId}`} className={buttonClasses({ variant: "secondary", size: "sm" })}>
            <ExternalLink aria-hidden /> Open the business
          </Link>
          {!sub ? (
            <p className="text-sm text-fg-muted">No subscription yet: it hasn&apos;t started one.</p>
          ) : (
            <>
              <section aria-label="Next charge" className="rounded-xl border border-line bg-surface-subtle p-4">
                {p.upcoming ? (
                  <>
                    <p className="text-xs font-semibold text-fg-muted">Next charge, {day(p.upcoming.at)}</p>
                    <p className="num text-2xl font-extrabold tracking-tight text-fg-heading">
                      {naira(p.upcoming.totalKobo)}
                    </p>
                    <p className="text-xs text-fg-muted">
                      {p.upcoming.plan}, {p.upcoming.interval}, {counted(p.upcoming.farms, "farm")}
                      {sub.card ? ` · card ending ${sub.card.last4}` : " · no card on file: it goes to the retries"}
                    </p>
                    <ul className="mt-3 space-y-1 border-t border-line pt-3 text-sm">
                      {p.upcoming.lines.map((l) => (
                        <li key={`${l.label}-${l.amount}`} className="flex justify-between gap-3">
                          <span className="text-fg-muted">{l.label}</span>
                          <span className="num text-fg">{l.amount < 0 ? `−${naira(-l.amount)}` : naira(l.amount)}</span>
                        </li>
                      ))}
                    </ul>
                  </>
                ) : (
                  <p className="text-sm text-fg-muted">
                    Nothing is due to be charged
                    {sub.pausedAt ? ": renewals are paused" : sub.cancelAtPeriodEnd ? ": it ends with its period" : ""}.
                  </p>
                )}
              </section>
              <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
                {(
                  [
                    ["A month", naira(p.monthlyKobo)],
                    ["Period ends", day(sub.currentPeriodEnd)],
                    ["Trial ends", day(sub.trialEndsAt)],
                    ["Card", sub.card ? `${sub.card.brand} ending ${sub.card.last4}` : "None"],
                    [
                      "Deal",
                      p.deal
                        ? `${p.deal.kind === "percent" ? `${p.deal.value}% off` : `${naira(p.deal.value)} fixed`}${p.deal.endsAt ? `, to ${day(p.deal.endsAt)}` : ""}`
                        : "None",
                    ],
                    ["Cancelling", sub.cancelAtPeriodEnd ? "At its period's end" : "No"],
                  ] as const
                ).map(([k, v]) => (
                  <div key={k}>
                    <dt className="text-xs text-fg-subtle">{k}</dt>
                    <dd className="text-fg">{v}</dd>
                  </div>
                ))}
              </dl>
            </>
          )}
          <SubscriptionAdmin
            path={`/api/businesses/${businessId}`}
            subscription={sub ?? null}
            plans={p.plans}
            payments={p.payments}
            canChange={canChange}
            canRefund={canRefund}
            canCheck={canCheck}
            onChange={async () => {
              setTurn((t) => t + 1);
              onChanged();
            }}
          />
          {/* With refunds allowed, Manage subscription lists the payments already. */}
          {!(canRefund && sub) && (
            <section aria-label="Payments" className="space-y-2">
              <h3 className="text-sm font-bold text-fg-heading">Payments</h3>
              {p.payments.length ? (
                <ul className="divide-y divide-line rounded-xl border border-line text-sm">
                  {p.payments.map((x) => (
                    <li key={x.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                      <span className="min-w-0">
                        <span className="block text-fg">{day(x.paidAt ?? x.createdAt)}</span>
                        <span className="block font-mono text-xs text-fg-subtle">{x.reference}</span>
                      </span>
                      <span className="flex items-center gap-2">
                        <span className="num">{naira(x.amountKobo)}</span>
                        <Badge tone={PAY[x.status] ?? "neutral"}>{x.status}</Badge>
                        {x.refundedKobo > 0 && <Badge>Refunded {naira(x.refundedKobo)}</Badge>}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-fg-muted">No payments yet.</p>
              )}
            </section>
          )}
          <section aria-label="Invoices" className="space-y-2">
            <h3 className="text-sm font-bold text-fg-heading">Invoices</h3>
            {p.invoices.length ? (
              <ul className="divide-y divide-line rounded-xl border border-line text-sm">
                {p.invoices.map((i) => (
                  <li key={i.id} className="flex justify-between gap-2 px-3 py-2">
                    <span>
                      <span className="font-mono text-xs">{i.number}</span> · {day(i.issuedAt)}
                    </span>
                    <span className="num">{naira(i.totalKobo)}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-fg-muted">No invoices yet.</p>
            )}
          </section>
          <section aria-label="History" className="space-y-2">
            <h3 className="text-sm font-bold text-fg-heading">History</h3>
            <Timeline
              events={p.history.map((h) => ({ id: h.id, at: h.at, title: h.title, detail: h.reason, actor: h.actor }))}
              empty="No changes made in the console yet."
            />
          </section>
        </div>
      )}
    </Sheet>
  );
}
