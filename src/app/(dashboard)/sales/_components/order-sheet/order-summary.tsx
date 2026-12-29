"use client";

import * as React from "react";
import Link from "next/link";
import { ReceiptText } from "lucide-react";
import { LinkButton } from "@/components/ui/button";
import { PER_UNIT } from "@/lib/contracts/rules";
import { formatNaira } from "@/lib/money";
import { kg, lineAmount } from "@/lib/sales/rules";
import type { OrderView } from "@/lib/sales/service";
/** A delivered, invoiced or cancelled order, as it went. */
export function OrderSummary({ order }: { order: OrderView }) {
  return (
    <div className="space-y-5">
      {order.contract && (
        <p className="text-sm text-fg-muted">
          Priced by contract <strong className="text-fg">{order.contract.number}</strong>
        </p>
      )}
      <div className="rounded-xl border border-line">
        <ul className="divide-y divide-line text-sm">
          {order.lines.map((l, i) => (
            <li key={i} className="num flex justify-between gap-3 px-4 py-2.5">
              <span className="text-fg">
                {l.birds.toLocaleString("en-NG")} birds from {order.batchCodes[l.batchId]}
                <span className="block text-xs text-fg-muted">
                  {l.weightGrams ? `${kg(l.weightGrams)} · ` : ""}
                  {formatNaira(l.priceKobo)} {PER_UNIT[l.pricing]}
                </span>
              </span>
              <span className="font-semibold text-fg">{formatNaira(lineAmount(l))}</span>
            </li>
          ))}
          {(order.eggLines ?? []).map((l, i) => (
            <li key={`e${i}`} className="num flex justify-between gap-3 px-4 py-2.5">
              <span className="text-fg">
                {l.trays.toLocaleString("en-NG")} tray{l.trays === 1 ? "" : "s"} of eggs
                <span className="block text-xs text-fg-muted">{formatNaira(l.priceKobo)} a tray</span>
              </span>
              <span className="font-semibold text-fg">{formatNaira(l.trays * l.priceKobo)}</span>
            </li>
          ))}
          {(order.chickLines ?? []).map((l, i) => (
            <li key={`c${i}`} className="num flex justify-between gap-3 px-4 py-2.5">
              <span className="text-fg">
                {l.chicks.toLocaleString("en-NG")} day-old chick{l.chicks === 1 ? "" : "s"}
                <span className="block text-xs text-fg-muted">{formatNaira(l.priceKobo)} a chick</span>
              </span>
              <span className="font-semibold text-fg">{formatNaira(l.chicks * l.priceKobo)}</span>
            </li>
          ))}
          {order.deliveryKobo > 0 && (
            <li className="num flex justify-between px-4 py-2.5">
              <span className="text-fg-muted">Delivery</span>
              <span className="text-fg">{formatNaira(order.deliveryKobo)}</span>
            </li>
          )}
          <li className="num flex justify-between px-4 py-2.5 font-semibold">
            <span className="text-fg">Total</span>
            <span className="text-fg">{formatNaira(order.totalKobo)}</span>
          </li>
        </ul>
      </div>
      {order.notes && <p className="text-sm text-fg-muted">{order.notes}</p>}
      {order.status === "delivered" && !order.invoiceId && (
        <LinkButton href={`/invoices?new=${order.customerId}&orders=${order.id}`} fullWidth>
          <ReceiptText /> Make an invoice
        </LinkButton>
      )}
      {order.invoiceId && (
        <p className="text-sm text-fg-muted">
          {order.locked && order.status === "pending"
            ? "Paid in advance: it stays as booked until it's delivered. "
            : order.locked && order.status !== "invoiced"
              ? "Money is paid on its invoice, so it stays as it is. "
              : order.status === "invoiced"
                ? "It's on an invoice with other orders. "
                : ""}
          <Link href={`/invoices?open=${order.invoiceId}`} className="focus-ring rounded font-semibold text-brand-fg">
            See its invoice
          </Link>
        </p>
      )}
    </div>
  );
}

/** Who ordered on the order page, to call and confirm. */
