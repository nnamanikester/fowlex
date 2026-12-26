"use client";

import { type Price } from "@/lib/billing/price";

import { money } from "./helpers";

export function PriceTable({ price, caption }: { price: Price; caption: string }) {
  return (
    <table className="w-full border-t border-line text-sm">
      <caption className="sr-only">{caption}</caption>
      <tbody className="divide-y divide-line">
        {price.lines.map((line) => (
          <tr key={line.kind}>
            <th scope="row" className="px-5 py-2 text-left font-normal text-fg-muted">
              {line.label}
            </th>
            <td className="num px-5 py-2 text-right text-fg">{money(line.amount)}</td>
          </tr>
        ))}
        <tr>
          <th scope="row" className="px-5 py-2 text-left font-semibold text-fg">
            Total, {price.interval}
          </th>
          <td className="num px-5 py-2 text-right font-bold text-fg-heading">{money(price.total)}</td>
        </tr>
      </tbody>
    </table>
  );
}
