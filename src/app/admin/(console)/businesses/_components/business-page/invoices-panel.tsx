"use client";

import { Receipt } from "lucide-react";

import { EmptyState } from "@/components/kit/empty-state";
import { Panel } from "@/components/kit/panel";
import type { BusinessProfile } from "@/lib/admin/business-profile";
import { formatNaira } from "@/lib/money";

import { day } from "./helpers";

export function InvoicesPanel({ invoices }: { invoices: BusinessProfile["invoices"] }) {
  return (
    <Panel label="Invoices" title="Invoices" description="Fowlex's invoices to this business." flush>
      {invoices.length ? (
        <ul className="divide-y divide-line">
          {invoices.map((i) => (
            <li key={i.id} className="flex items-center justify-between gap-3 px-5 py-3 text-sm">
              <span className="min-w-0">
                <span className="block font-mono text-xs text-fg">{i.number}</span>
                <span className="block text-xs text-fg-subtle">
                  {i.planName} · {day(i.issuedAt)}
                </span>
              </span>
              <span className="num font-semibold text-fg">{formatNaira(i.totalKobo)}</span>
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState
          icon={<Receipt />}
          title="No invoices yet"
          description="One is issued for each payment to Fowlex."
        />
      )}
    </Panel>
  );
}
