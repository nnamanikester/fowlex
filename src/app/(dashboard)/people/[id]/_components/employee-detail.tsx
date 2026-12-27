"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronLeft, FileDown, HandCoins, Landmark, Mail, Pencil, Phone, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { AdvanceFlow } from "./advance-flow";
import { EmployeeSheet, payLine } from "../../_components/employee-sheet";
import { EmptyState, Panel } from "@/components/kit";
import { ListPager } from "@/components/tables/list-params";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { type AuthError, apiRequest } from "@/lib/auth/client";
import { formatRange } from "@/lib/dates";
import { formatNaira } from "@/lib/money";
import { instalment, monthName } from "@/lib/people/advance-rules";
import type { Paged } from "@/lib/paging";
import type { AdvanceView } from "@/lib/people/advances";
import type { Payslip } from "@/lib/payroll/payslips";
import { PAY_TYPE_LABELS } from "@/lib/people/rules";
import type { EmployeeView } from "@/lib/people/service";
import { formatPhone, maskAccount } from "@/lib/suppliers/rules";
import { useFeature } from "@/lib/workspace";
import { refreshWhenOnline } from "@/lib/offline/outbox";

const formatDate = (d: string) => formatRange({ from: d, to: d });

/** One person: their pay and bank account, and the advances they're paying back. */
export function EmployeeDetail({
  employee: e,
  advances: page,
  owing,
  payslips = [],
  batches,
  today,
  canWrite,
  canInvite,
  canPay = false,
}: {
  employee: EmployeeView;
  /** A page of their advances, newest first. */
  advances: Paged<AdvanceView>;
  /** What they still have to pay back, across every advance. */
  owing: number;
  payslips?: Payslip[];
  batches: { id: string; code: string }[];
  today: string;
  canWrite: boolean;
  canInvite: boolean;
  /** May send money through Paystack (an advance from the wallet). */
  canPay?: boolean;
}) {
  const router = useRouter();
  const online = useFeature("online_payments");
  const [open, setOpen] = React.useState<"edit" | "advance" | null>(null);
  const [removing, setRemoving] = React.useState<string | null>(null);
  const [sending, setSending] = React.useState<string | null>(null);
  const advances = page.rows;
  const resend = async (p: Payslip) => {
    setSending(p.lineId);
    try {
      const { to } = await apiRequest<{ to: string }>(`/api/payroll/${p.runId}/payslips/email`, "POST", {
        lineId: p.lineId,
      });
      toast.success(`${monthName(p.period)} payslip sent to ${to}.`);
      router.refresh();
    } catch (error) {
      toast.error((error as AuthError).message);
    } finally {
      setSending(null);
    }
  };
  const done = (message: string) => {
    setOpen(null);
    toast.success(message);
    refreshWhenOnline(router);
  };
  const remove = async (a: AdvanceView) => {
    setRemoving(a.id);
    try {
      await apiRequest(`/api/advances/${a.id}`, "DELETE");
      done(`The ${formatNaira(a.amountKobo)} advance is removed.`);
    } catch (error) {
      toast.error((error as AuthError).message);
    } finally {
      setRemoving(null);
    }
  };

  return (
    <div className="space-y-5">
      <Link
        href="/people"
        className="focus-ring inline-flex items-center gap-1 rounded-md text-sm font-medium text-fg-muted hover:text-fg"
      >
        <ChevronLeft className="size-4" aria-hidden /> People
      </Link>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="flex flex-wrap items-center gap-2 text-2xl font-bold text-fg-heading">
            <span className="min-w-0 [overflow-wrap:anywhere]">{e.name}</span>
            {e.status === "left" && <Badge>Left on {formatDate(e.leftOn!)}</Badge>}
            {e.hasLogin && <Badge tone="info">Uses Fowlex</Badge>}
          </h1>
          <p className="text-sm text-fg-muted">
            {e.job || PAY_TYPE_LABELS[e.payType]} · since {formatDate(e.startDate)}
          </p>
        </div>
        {canWrite && (
          <div className="flex w-full gap-2 sm:w-auto">
            <Button changes variant="secondary" className="flex-1 sm:flex-none" onClick={() => setOpen("edit")}>
              <Pencil /> Edit details
            </Button>
            {e.status === "active" && (
              <Button className="flex-1 sm:flex-none" onClick={() => setOpen("advance")}>
                <HandCoins /> Give an advance
              </Button>
            )}
          </div>
        )}
      </div>

      <Panel>
        <dl className="grid gap-4 sm:grid-cols-3">
          <div>
            <dt className="text-xs text-fg-muted">Pay</dt>
            <dd className="num font-semibold text-fg">{payLine(e)}</dd>
          </div>
          <div className="min-w-0">
            <dt className="text-xs text-fg-muted">Bank account</dt>
            <dd className="flex items-center gap-1.5 text-fg">
              {e.bank ? (
                <>
                  <Landmark className="size-4 shrink-0 text-fg-muted" aria-hidden />
                  <span className="truncate">
                    {e.bank.bankName} {maskAccount(e.bank.accountNumber)} · {e.bank.accountName}
                  </span>
                </>
              ) : (
                <span className="text-warning-fg">None yet: add one to pay them from here</span>
              )}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-fg-muted">Phone</dt>
            <dd>
              {e.phone ? (
                <a
                  href={`tel:${e.phone}`}
                  className="focus-ring inline-flex items-center gap-1.5 rounded font-medium text-brand-fg"
                >
                  <Phone className="size-4" aria-hidden /> {formatPhone(e.phone)}
                </a>
              ) : (
                <span className="text-fg-muted">Not added</span>
              )}
            </dd>
          </div>
        </dl>
      </Panel>

      <Panel
        title="Advances"
        description={
          owing > 0
            ? `${formatNaira(owing)} still to come out of their pay.`
            : "Money given ahead of pay comes out of their next pay."
        }
        flush
      >
        {advances.length === 0 ? (
          <EmptyState
            icon={<HandCoins />}
            title="No advances"
            description="Give one here: it's recorded as a labour expense, and payroll takes it back from their pay."
          />
        ) : (
          <ul className="divide-y divide-line">
            {advances.map((a) => {
              const each = Math.min(instalment(a.amountKobo, a.months), a.balanceKobo);
              return (
                <li key={a.id} className="flex items-start gap-3 px-5 py-3.5">
                  <div className="min-w-0 flex-1">
                    <p className="num font-semibold text-fg">
                      {formatNaira(a.amountKobo)}{" "}
                      <span className="font-normal text-fg-muted">on {formatDate(a.date)}</span>
                    </p>
                    <p className="text-xs text-fg-muted">
                      {a.balanceKobo === 0
                        ? "Paid back"
                        : `${formatNaira(a.balanceKobo)} left · ${formatNaira(each)} a month from ${monthName(a.firstPeriod)}'s pay`}
                      {a.reason && ` · ${a.reason}`}
                    </p>
                  </div>
                  {a.expense?.paymentStatus !== "paid" && a.expense && (
                    <Link href={`/expenses?open=${a.expense.id}${a.expense.method === "paystack" ? "&pay=1" : ""}`}>
                      <Badge tone="warning">{a.expense.method === "paystack" ? "Not sent yet" : "Not paid"}</Badge>
                    </Link>
                  )}
                  {canWrite && a.repaidKobo === 0 && (
                    <Button
                      changes
                      variant="ghost"
                      size="sm"
                      aria-label={`Remove the ${formatNaira(a.amountKobo)} advance`}
                      loading={removing === a.id}
                      onClick={() => void remove(a)}
                    >
                      <Trash2 />
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        {page.total > page.size && (
          <div className="border-t border-line px-5 py-3">
            <ListPager page={page.page} size={page.size} total={page.total} />
          </div>
        )}
      </Panel>

      {payslips.length > 0 && (
        <Panel
          title="Payslips"
          description={e.email ? `Emailed to ${e.email} when paid.` : "Add an email to send them their payslips."}
          flush
        >
          <ul className="divide-y divide-line">
            {payslips.map((p) => (
              <li key={p.lineId} className="flex items-center gap-2 px-5 py-3">
                <span className="min-w-0 flex-1 space-y-1">
                  <span className="block font-semibold text-fg">{monthName(p.period)}</span>
                  <span className="block text-xs text-fg-muted">
                    {p.paidOn ? `Paid on ${formatDate(p.paidOn)}` : "Not paid yet"}
                    {p.emailedAt && " · emailed"}
                  </span>
                </span>
                <span className="num shrink-0 font-semibold text-fg">{formatNaira(p.netKobo)}</span>
                {canWrite && e.email && (
                  <Button
                    changes
                    variant="ghost"
                    size="sm"
                    aria-label={`Email the ${monthName(p.period)} payslip`}
                    loading={sending === p.lineId}
                    onClick={() => void resend(p)}
                  >
                    <Mail />
                  </Button>
                )}
                <a
                  href={`/api/payroll/${p.runId}/payslips?line=${p.lineId}`}
                  download
                  aria-label={`Download the ${monthName(p.period)} payslip`}
                  className="focus-ring inline-flex size-9 items-center justify-center rounded-lg text-fg-muted hover:bg-surface-subtle hover:text-fg"
                >
                  <FileDown className="size-5" aria-hidden />
                </a>
              </li>
            ))}
          </ul>
        </Panel>
      )}

      {open === "edit" && (
        <EmployeeSheet
          employee={e}
          batches={batches}
          today={today}
          canInvite={canInvite}
          onClose={() => setOpen(null)}
          onSaved={done}
        />
      )}
      {open === "advance" && (
        <AdvanceFlow
          employee={e}
          today={today}
          canSend={canPay && online}
          onClose={() => setOpen(null)}
          onSaved={(advance) => {
            if (advance.expense?.method === "paystack") {
              setOpen(null);
              router.push(`/expenses?open=${advance.expense.id}&pay=1`);
            } else
              done(
                advance.queued
                  ? `${formatNaira(advance.amountKobo)} advance to ${e.name} saved on this phone. It's sent when the signal is back.`
                  : `${formatNaira(advance.amountKobo)} advance to ${e.name} recorded.`,
              );
          }}
        />
      )}
    </div>
  );
}
