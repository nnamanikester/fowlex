"use client";

import * as React from "react";
import Link from "next/link";
import { CircleCheck } from "lucide-react";

import { FormAlert } from "@/components/auth";
import { Panel } from "@/components/kit/panel";
import { TableSkeleton } from "@/components/kit/skeletons";
import { Badge } from "@/components/ui/badge";
import type { FeeRate, LedgerRow } from "@/lib/wallets/explorer";
import { ServerPager } from "@/components/tables/server-pager";
import { pageIn, useAddress, useLoaded } from "@/components/tables/use-paged";
import { formatNaira } from "@/lib/money";
import type { Paged } from "@/lib/paging";
import { cn } from "@/lib/utils";

type Fees = { from: string; to: string; rates: FeeRate[]; failed: Paged<LedgerRow> };
const SIZE = 25;
const word = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const day = (iso: string) =>
  new Date(`${iso.slice(0, 10)}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short" });

/**
 * What Paystack really kept, by kind, over the last 30 days, as a rate to set the fee schedules
 * against (they're edited in Settings); and the transfers Paystack didn't send, with why
 * (plan step 7.6).
 */
export function FeesPanel() {
  const { params, go } = useAddress();
  const page = pageIn(params, "failedPage");
  const { data, stale, failure } = useLoaded<Fees>(
    `/api/treasury/fees?${new URLSearchParams({ page: String(page), size: String(SIZE) })}`,
  );

  if (failure) return <FormAlert title={failure.message} />;
  if (!data) return <TableSkeleton rows={4} columns={5} />;
  return (
    <div className="space-y-6">
      <Panel
        label="Paystack's real fees"
        title="Paystack's real fees"
        description={`What Paystack kept from ${day(data.from)} to ${day(data.to)}, by kind. The schedules Fowlex charges by are in Settings.`}
        actions={
          <Link href="/settings" className="text-sm font-semibold text-brand-fg hover:underline">
            Fee schedules
          </Link>
        }
        flush
      >
        {data.rates.length ? (
          <>
            {/* Phones: one card per kind, every figure in view. */}
            <ul className="divide-y divide-line sm:hidden">
              {data.rates.map((r) => (
                <li key={r.category} className="space-y-1 px-5 py-3 text-sm">
                  <p className="flex items-baseline justify-between gap-3">
                    <span className="font-semibold text-fg">{word(r.category)}</span>
                    <span className="num font-bold text-fg-heading">{r.ratePercent}%</span>
                  </p>
                  <p className="num text-fg-muted">
                    {formatNaira(r.feeKobo)} kept of {formatNaira(r.amountKobo)} · {r.count.toLocaleString("en-NG")}{" "}
                    moved
                  </p>
                </li>
              ))}
            </ul>
            <div className="hidden overflow-x-auto sm:block">
              <table className="w-full text-sm">
                <thead className="bg-surface-subtle text-xs text-fg-muted">
                  <tr>
                    <th scope="col" className="px-5 py-2.5 text-left font-semibold">
                      Kind
                    </th>
                    <th scope="col" className="px-5 py-2.5 text-right font-semibold">
                      Movements
                    </th>
                    <th scope="col" className="px-5 py-2.5 text-right font-semibold">
                      Money moved
                    </th>
                    <th scope="col" className="px-5 py-2.5 text-right font-semibold">
                      Paystack kept
                    </th>
                    <th scope="col" className="px-5 py-2.5 text-right font-semibold">
                      Real rate
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {data.rates.map((r) => (
                    <tr key={r.category} className="border-t border-line">
                      <td className="px-5 py-3 font-semibold text-fg">{word(r.category)}</td>
                      <td className="num px-5 py-3 text-right">{r.count.toLocaleString("en-NG")}</td>
                      <td className="num px-5 py-3 text-right">{formatNaira(r.amountKobo)}</td>
                      <td className="num px-5 py-3 text-right">{formatNaira(r.feeKobo)}</td>
                      <td className="num px-5 py-3 text-right font-bold text-fg-heading">{r.ratePercent}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        ) : (
          <p className="px-5 py-6 text-sm text-fg-muted">No money moved through Paystack in these days.</p>
        )}
      </Panel>

      <Panel
        label="Transfers that failed"
        title="Transfers that failed"
        description="Payouts and withdrawals Paystack didn't send. The money went back to the business's wallet."
        actions={
          <Link href="/withdrawals" className="text-sm font-semibold text-brand-fg hover:underline">
            Withdrawals and freezes
          </Link>
        }
        footer={
          data.failed.total > data.failed.size && (
            <ServerPager
              page={data.failed.page}
              size={data.failed.size}
              total={data.failed.total}
              onPage={(p) => go({ failedPage: p })}
            />
          )
        }
        flush
      >
        {data.failed.rows.length ? (
          <ul className={cn("divide-y divide-line", stale && "opacity-60 transition-opacity")} aria-busy={stale}>
            {data.failed.rows.map((f) => (
              <li key={f.id} className="flex items-start justify-between gap-3 px-5 py-3 text-sm">
                <span className="min-w-0">
                  <span className="block font-semibold text-fg">
                    {f.ownerName} · {word(f.category)} of {formatNaira(f.amountKobo)}
                  </span>
                  <span className="block text-fg-muted">{f.failure || "Paystack gave no reason."}</span>
                </span>
                <Badge tone="danger">Failed</Badge>
              </li>
            ))}
          </ul>
        ) : (
          <p className="flex items-center gap-2 px-5 py-6 text-sm text-fg-muted">
            <CircleCheck className="size-4 text-success" aria-hidden />
            No failed transfers in a while: every payout and withdrawal went through.
          </p>
        )}
      </Panel>
    </div>
  );
}
