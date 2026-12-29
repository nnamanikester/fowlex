"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { HandCoins, Landmark, Phone, Plus, Users } from "lucide-react";
import { toast } from "sonner";

import { EmptyState, Fab, Panel } from "@/components/kit";
import { ListPager } from "@/components/tables/list-params";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { AddPersonFlow } from "./add-person-flow";
import { AdvanceFlow } from "../[id]/_components/advance-flow";
import { useFeature } from "@/lib/workspace";
import { payLine } from "./employee-sheet";
import { formatNaira } from "@/lib/money";
import { PAY_TYPE_LABELS } from "@/lib/people/rules";
import type { Paged } from "@/lib/paging";
import type { EmployeeView, PeopleSummary } from "@/lib/people/service";
import { formatPhone, maskAccount } from "@/lib/suppliers/rules";
import { useLater } from "@/lib/use-later";

const NONE_OWING: Record<string, number> = {};

/**
 * Everyone who works on the farm, as cards a page at a time (those who left too with `?left=1`);
 * each opens the person's page.
 */
export function PeopleBoard({
  employees,
  summary,
  showLeft = false,
  owing: owingLater = {},
  batches,
  today,
  canWrite,
  canPay = false,
}: {
  employees: Paged<EmployeeView>;
  /** How many work here and left, and the monthly salaries: for the whole farm, not the page. */
  summary: PeopleSummary;
  showLeft?: boolean;
  /** Advances each person on the page still has to pay back: on its way (17.9), drawn as it lands. */
  owing?: Promise<Record<string, number>> | Record<string, number>;
  batches: { id: string; code: string }[];
  today: string;
  canWrite: boolean;
  /** May send money from the wallet (an advance through Paystack). */
  canPay?: boolean;
}) {
  const router = useRouter();
  const [adding, setAdding] = React.useState(false);
  const [advancing, setAdvancing] = React.useState(false);
  const online = useFeature("online_payments");
  const owing = new Map(Object.entries(useLater(owingLater, NONE_OWING)));
  const anyone = summary.working + summary.left > 0;
  const monthly = summary.monthlyKobo;

  return (
    <div className="space-y-4">
      {anyone && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm text-fg-muted">
            <span className="num font-semibold text-fg">{summary.working}</span> working here
            {monthly > 0 && (
              <>
                {" · "}
                <span className="num font-semibold text-fg">{formatNaira(monthly)}</span> in monthly salaries
              </>
            )}
          </p>
          {canWrite && (
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="secondary" onClick={() => setAdvancing(true)}>
                <HandCoins /> Give an advance
              </Button>
              <Button size="sm" className="hidden lg:inline-flex" onClick={() => setAdding(true)}>
                <Plus /> Add someone
              </Button>
            </div>
          )}
        </div>
      )}
      {!anyone ? (
        <Panel>
          <EmptyState
            icon={<Users />}
            title="No one added yet"
            description="Add the people who work on the farm, how they're paid and their bank account, so payroll can pay them from here."
            action={
              canWrite ? (
                <Button size="sm" onClick={() => setAdding(true)}>
                  <Plus /> Add someone
                </Button>
              ) : undefined
            }
          />
        </Panel>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {employees.rows.map((e) => (
            <li key={e.id} className="relative">
              <Link
                href={`/people/${e.id}`}
                className="focus-ring flex h-full w-full flex-col gap-2 rounded-xl border border-line bg-surface p-4 pb-14 text-left shadow-card hover:border-line-strong"
              >
                <span className="flex items-start justify-between gap-2">
                  <span className="min-w-0 space-y-0.5">
                    <span className="block truncate text-lg font-bold text-fg-heading">{e.name}</span>
                    <span className="block text-sm text-fg-muted">{e.job || PAY_TYPE_LABELS[e.payType]}</span>
                  </span>
                  {e.status === "left" ? <Badge>Left</Badge> : e.hasLogin && <Badge tone="info">Uses Fowlex</Badge>}
                </span>
                <span className="num text-sm font-semibold text-fg">{payLine(e)}</span>
                {(owing.get(e.id) ?? 0) > 0 && (
                  <span className="num text-xs text-fg-muted">
                    Advance: {formatNaira(owing.get(e.id)!)} to pay back
                  </span>
                )}
                {e.bank ? (
                  <span className="flex items-center gap-1.5 text-xs text-fg-muted">
                    <Landmark className="size-3.5" aria-hidden /> {e.bank.bankName} {maskAccount(e.bank.accountNumber)}
                  </span>
                ) : (
                  <span className="text-xs text-warning-fg">No bank account: add one to pay them from here</span>
                )}
              </Link>
              {e.phone && (
                <a
                  href={`tel:${e.phone}`}
                  className="focus-ring absolute bottom-3 left-4 inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-sm font-medium text-brand-fg hover:bg-brand-subtle"
                >
                  <Phone className="size-4" aria-hidden /> {formatPhone(e.phone)}
                </a>
              )}
            </li>
          ))}
        </ul>
      )}
      <ListPager page={employees.page} size={employees.size} total={employees.total} />
      {summary.left > 0 && (
        <Link
          href={showLeft ? "/people" : "/people?left=1"}
          scroll={false}
          className="focus-ring inline-block rounded-md text-sm font-medium text-brand-fg"
        >
          {showLeft ? "Hide people who left" : "Show people who left"}
        </Link>
      )}
      {canWrite && <Fab label="Add someone" icon={<Plus />} onClick={() => setAdding(true)} />}
      {advancing && (
        <AdvanceFlow
          people={employees.rows}
          today={today}
          canSend={canPay && online}
          onClose={() => setAdvancing(false)}
          onSaved={(advance) => {
            setAdvancing(false);
            if (advance.expense?.method === "paystack")
              return router.push(`/expenses?open=${advance.expense.id}&pay=1`);
            if (advance.queued)
              return toast.success(
                `${formatNaira(advance.amountKobo)} advance saved on this phone. It's sent when the signal is back.`,
              );
            toast.success(`${formatNaira(advance.amountKobo)} advance recorded.`);
            router.push(`/people/${advance.employeeId}`);
          }}
        />
      )}
      {adding && (
        <AddPersonFlow
          batches={batches}
          today={today}
          onClose={() => setAdding(false)}
          onSaved={(message, id) => {
            setAdding(false);
            toast.success(message);
            if (id) router.push(`/people/${id}`);
          }}
        />
      )}
    </div>
  );
}
