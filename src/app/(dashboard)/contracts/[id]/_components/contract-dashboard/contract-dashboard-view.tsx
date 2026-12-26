"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ChevronLeft, Pencil, Phone } from "lucide-react";

import { ContractSheet, STATUS_TONE } from "../../../_components/contract-sheet";
import { DeliveryChart } from "@/components/charts";
import { Panel } from "@/components/kit";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { ContractDashboard } from "@/lib/contracts/dashboard";
import { STATUS_LABELS } from "@/lib/contracts/rules";
import { ORDER_STATUS_LABELS, type OrderStatus } from "@/lib/sales/rules";

import { Agreement } from "./agreement";
import { Figure } from "./figure";
import { birds, day, month, naira } from "./helpers";
import { History_ } from "./history";
import { Kpi } from "./kpi";
import { PendingChange } from "./pending-change";
import { PeriodTable } from "./period-table";
import { SideCard } from "./side-card";

/**
 * A contract's own page: who is keeping to it (the farm and the customer, each in a sentence),
 * the numbers behind that (delivered against promised, what's left, where it's heading, what's
 * owed), the deliveries week by week, the agreement laid out as signed, and every change to it.
 */
export function ContractDashboardView({
  data,
  today,
  canWrite,
  canApprove,
  seesSales,
  seesInvoices,
}: {
  data: ContractDashboard;
  today: string;
  canWrite: boolean;
  canApprove: boolean;
  seesSales: boolean;
  seesInvoices: boolean;
}) {
  const router = useRouter();
  const [editing, setEditing] = React.useState(false);
  const { contract: c, fulfilment: f, customer } = data;
  const editable = canWrite && (c.status === "active" || c.status === "draft");
  const unit = c.minPer === "month" ? "month" : "week";
  const periodLabel = (start: string, i: number) => (c.minPer === "month" ? month(start) : `Wk ${i + 1}`);
  const chart = f.periods.map((p, i) => ({
    label: periodLabel(p.start, i),
    ordered: p.ordered,
    delivered: p.delivered,
  }));
  const progress = f.daysTotal ? Math.round((f.daysIn / f.daysTotal) * 100) : 0;

  return (
    <div className="space-y-6">
      <Link
        href="/contracts"
        className="focus-ring inline-flex items-center gap-1 rounded text-sm font-semibold text-brand-fg hover:underline"
      >
        <ChevronLeft className="size-4" aria-hidden /> Contracts
      </Link>

      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0 space-y-2">
          <h1 className="text-2xl font-extrabold tracking-tight text-fg-heading [overflow-wrap:anywhere]">
            {customer.name}
          </h1>
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm text-fg-muted">
            <Badge tone={STATUS_TONE[c.status]}>{STATUS_LABELS[c.status]}</Badge>
            <span className="font-mono">{c.number}</span>
            <span className="num">
              {day(c.startDate)} to {day(c.terminatedOn ?? c.endDate)}
            </span>
          </p>
        </div>
        {editable && (
          <Button changes variant="secondary" onClick={() => setEditing(true)}>
            <Pencil /> {c.status === "draft" ? "Edit draft" : "Change terms"}
          </Button>
        )}
      </header>

      {c.pendingChange && (
        <PendingChange change={c.pendingChange} contract={c} canApprove={canApprove} onDone={() => router.refresh()} />
      )}

      {/* The answer first: is each side keeping to it? */}
      <section aria-label="Who is keeping to it" className="grid items-start gap-4 md:grid-cols-2">
        <SideCard who="Our side" note={`What ${data.farm.name || "the farm"} delivers`} side={f.farm} />
        <SideCard who="Their side" note={`What ${customer.name} orders and pays`} side={f.customer} />
      </section>

      <section aria-label="The numbers" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi
          label="Delivered so far"
          value={birds(f.deliveredToDate)}
          detail={
            f.promisedToDate !== null
              ? `of ${birds(f.promisedToDate)} promised in the ${unit}s that are over`
              : `of ${birds(f.orderedToDate)} ordered`
          }
          bar={f.rate}
          tone={f.rate === null ? "neutral" : f.rate >= 95 ? "good" : f.rate >= 80 ? "watch" : "bad"}
        />
        <Kpi
          label="Still to deliver"
          value={f.promisedLeft !== null ? birds(f.promisedLeft) : birds(f.bookedAhead)}
          detail={
            f.promisedLeft !== null
              ? `${birds(f.bookedAhead)} already ordered ahead`
              : "on orders still to deliver; no minimum agreed"
          }
        />
        <Kpi
          label="Heading for"
          value={birds(f.projectedTotal)}
          detail={
            f.promisedTotal !== null
              ? `by the end, at the recent pace, against ${birds(f.promisedTotal)} promised`
              : "by the end, at the recent pace"
          }
          tone={f.promisedTotal === null ? "neutral" : f.projectedTotal >= f.promisedTotal ? "good" : "watch"}
        />
        <Kpi
          label="Owed now"
          value={naira(f.outstandingKobo)}
          detail={f.overdueKobo ? `${naira(f.overdueKobo)} of it past due` : "Nothing past due"}
          tone={f.overdueKobo ? "bad" : "good"}
        />
      </section>

      <Panel
        title={`Deliveries, ${unit} by ${unit}`}
        description={`${f.phase === "upcoming" ? "Starts" : f.phase === "ended" ? "Ran" : "Running"} ${f.daysIn} of ${f.daysTotal} days (${progress}%). ${
          c.minBirds ? `The agreed minimum is ${birds(c.minBirds)} a ${unit}.` : "No minimum was agreed."
        }`}
      >
        <DeliveryChart title={`Birds ordered and delivered each ${unit}`} data={chart} minimum={c.minBirds} />
        <PeriodTable periods={f.periods} label={periodLabel} unit={unit} />
      </Panel>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
        <Agreement data={data} />
        <div className="space-y-6">
          <Panel title="Money" description={`What this contract has billed, and how ${customer.name} pays.`}>
            <dl className="grid grid-cols-2 gap-x-4 gap-y-5">
              <Figure label="Delivered worth" value={naira(f.valueDeliveredKobo)} />
              <Figure label="Billed" value={naira(f.billedKobo)} />
              <Figure label="Paid" value={naira(f.paidKobo)} />
              <Figure label="Owed" value={naira(f.outstandingKobo)} warn={f.overdueKobo > 0} />
              <Figure
                label="Pays in"
                value={f.avgDaysToPay === null ? "Not yet known" : `${f.avgDaysToPay} days on average`}
                warn={f.avgDaysToPay !== null && f.avgDaysToPay > c.termsDays}
              />
              <Figure label="Agreed" value={`${c.termsDays} days`} />
            </dl>
            {f.overdueInvoices.length > 0 && (
              <div className="mt-5 space-y-2 border-t border-line pt-4">
                <p className="text-sm font-semibold text-danger-fg">Past due</p>
                <ul className="space-y-2">
                  {f.overdueInvoices.map((i) => (
                    <li key={i.number} className="flex items-baseline justify-between gap-3 text-sm">
                      <span className="min-w-0">
                        <span className="font-mono">{i.number}</span>{" "}
                        <span className="text-fg-muted">
                          {i.daysLate} day{i.daysLate === 1 ? "" : "s"} late
                        </span>
                      </span>
                      <span className="num shrink-0 font-semibold text-fg">{naira(i.owedKobo)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {customer.phone && (
              <a
                href={`tel:${customer.phone}`}
                className="focus-ring mt-5 inline-flex items-center gap-2 rounded-lg text-sm font-semibold text-brand-fg hover:underline"
              >
                <Phone className="size-4" aria-hidden /> Call {customer.contactName || customer.name}
              </a>
            )}
          </Panel>
          <History_ changes={data.changes} contract={c} />
        </div>
      </div>

      {seesSales && (
        <Panel title="Orders on this contract" description="Every order priced by it, oldest first." flush>
          {data.orders.length ? (
            <ul className="divide-y divide-line">
              {data.orders.map((o) => (
                <li key={o.id}>
                  <Link
                    href={`/sales?open=${o.id}`}
                    className="focus-ring flex items-center gap-3 px-5 py-3.5 hover:bg-surface-subtle"
                  >
                    <span className="min-w-0 flex-1 space-y-1">
                      <span className="block font-semibold text-fg">{birds(o.birds)}</span>
                      <span className="num block text-xs text-fg-muted">
                        {o.number} · {day(o.deliveryDate)}
                      </span>
                    </span>
                    <span className="flex shrink-0 flex-col items-end gap-1.5">
                      <span className="num font-semibold text-fg">{naira(o.totalKobo)}</span>
                      <Badge
                        tone={o.status === "pending" ? "warning" : o.status === "cancelled" ? "neutral" : "success"}
                      >
                        {ORDER_STATUS_LABELS[o.status as OrderStatus]}
                      </Badge>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="px-5 py-6 text-sm text-fg-muted">
              No orders on it yet. Orders for {customer.name} on its days use its price.
            </p>
          )}
        </Panel>
      )}
      {seesInvoices && data.invoices.length > 0 && (
        <Panel title="Invoices" description="The bills for its orders." flush>
          <ul className="divide-y divide-line">
            {data.invoices.map((i) => {
              const paid = i.paidKobo >= i.totalKobo;
              const late = !paid && i.dueDate < today;
              return (
                <li key={i.id} className="flex items-center gap-3 px-5 py-3.5">
                  <span className="min-w-0 flex-1 space-y-1">
                    <span className="block font-mono font-semibold text-fg">{i.number}</span>
                    <span className="num block text-xs text-fg-muted">
                      Issued {day(i.issueDate)} · due {day(i.dueDate)}
                      {i.paidOn ? ` · paid ${day(i.paidOn)}` : ""}
                    </span>
                  </span>
                  <span className="flex shrink-0 flex-col items-end gap-1.5">
                    <span className="num font-semibold text-fg">
                      {naira(paid ? i.totalKobo : i.totalKobo - i.paidKobo)}
                    </span>
                    <Badge tone={paid ? "success" : late ? "danger" : "info"}>
                      {paid ? "Paid" : late ? "Past due" : "To pay"}
                    </Badge>
                  </span>
                </li>
              );
            })}
          </ul>
        </Panel>
      )}

      {editing && (
        <ContractSheet
          contract={c}
          today={today}
          canWrite={canWrite}
          canApprove={canApprove}
          onClose={() => setEditing(false)}
          onSaved={(message) => {
            setEditing(false);
            toast.success(message);
            router.refresh();
          }}
        />
      )}
    </div>
  );
}
