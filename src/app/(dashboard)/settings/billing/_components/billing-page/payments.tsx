"use client";

import { Panel } from "@/components/kit";
import { Badge } from "@/components/ui/badge";

import { day, money } from "./helpers";
import { type BillingPageData } from "./types";

const PAYMENT_STATUS: Record<string, { label: string; tone: "success" | "info" | "warning" | "neutral" }> = {
  success: { label: "Paid", tone: "success" },
  pending: { label: "Waiting", tone: "info" },
  failed: { label: "Didn't go through", tone: "warning" },
  refunded: { label: "Refunded", tone: "neutral" },
};

export function Payments({
  payments,
  invoices,
}: {
  payments: BillingPageData["payments"];
  invoices: NonNullable<BillingPageData["invoices"]>;
}) {
  const invoiceOf = new Map(invoices.map((i) => [i.paymentId, i]));
  return (
    <Panel label="Payments" title="Payments" flush>
      <table className="w-full text-sm">
        <caption className="sr-only">Payments to Fowlex</caption>
        <thead>
          <tr className="text-left text-xs text-fg-subtle">
            <th className="px-5 py-2 font-medium">Date</th>
            <th className="px-5 py-2 font-medium">For</th>
            <th className="px-5 py-2 font-medium">Status</th>
            <th className="px-5 py-2 text-right font-medium">Amount</th>
            <th className="px-5 py-2 text-right font-medium">Invoice</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {payments.map((p) => {
            const status = PAYMENT_STATUS[p.status] ?? PAYMENT_STATUS.pending;
            const when = p.paidAt ?? p.createdAt;
            return (
              <tr key={p.id}>
                <td className="px-5 py-2 text-fg">{when ? day(when) : "—"}</td>
                <td className="px-5 py-2 text-fg-muted">
                  {p.interval === "yearly" ? "A year" : "A month"}, {p.farms} farm{p.farms === 1 ? "" : "s"}
                </td>
                <td className="px-5 py-2">
                  <Badge tone={status.tone}>{status.label}</Badge>
                </td>
                <td className="num px-5 py-2 text-right text-fg">
                  {money(p.amountKobo)}
                  {(p.refundedKobo ?? 0) > 0 && (
                    <span className="block text-xs text-fg-muted">{money(p.refundedKobo!)} refunded</span>
                  )}
                </td>
                <td className="px-5 py-2 text-right">
                  {invoiceOf.get(p.id) ? (
                    <a
                      href={`/api/billing/invoices/${invoiceOf.get(p.id)!.id}/pdf`}
                      className="focus-ring rounded font-medium text-brand-fg underline underline-offset-2"
                      download
                    >
                      {invoiceOf.get(p.id)!.number}
                    </a>
                  ) : (
                    <span className="text-fg-subtle">—</span>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </Panel>
  );
}
